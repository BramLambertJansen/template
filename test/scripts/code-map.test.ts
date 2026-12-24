import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { GIT_ENV } from '../support/git-env.ts';

// The code map (docs/template/specs/code-map.md): the standalone script in a temporary git repo.
const SCRIPTS = path.join(import.meta.dirname, '../../scripts/kit');
const SCRIPT = path.join(SCRIPTS, 'code-map.mjs');
const ENV = { ...process.env, ...GIT_ENV };

type Name = { name: string; line: number };
type Hit = { path: string; line: number; names: Name[]; moreNames: number; usedBy?: number; users?: string[] };
type Group = { name: string; total: number; files: Hit[] };
type Area = { name: string; size: number };
type Where = {
  words: string[];
  step: number | null;
  read: number;
  parsed: number;
  groups: Group[];
  areas: { app: Area[]; core: Area[] };
};

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function temp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'code-map-'));
  dirs.push(dir);
  return dir;
}

function write(dir: string, files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  }
}

// Fixture sources are built from a specifier, so that the manifest test reads no import of this file in them.
const importOf = (spec: string, clause = '') => `import ${clause}${clause === '' ? '' : ' from '}'${spec}';\n`;
const exportOf = (clause: string, spec: string) => `export ${clause} from '${spec}';`;

const dynamicOf = (spec: string) => `const load = () => import('${spec}');\n`;

const git = (dir: string, ...args: string[]) => execFileSync('git', args, { cwd: dir, env: ENV, encoding: 'utf8' });

function repo(files: Record<string, string>): string {
  const dir = temp();
  git(dir, 'init', '-q');
  write(dir, files);
  return dir;
}

function run(dir: string, ...args: string[]) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: dir,
    env: ENV,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
}

function where(dir: string, ...args: string[]): Where {
  const result = run(dir, ...args, '--json');
  return unsafeCast<{ where: Where }>(JSON.parse(result.stdout), 'the --json answer of the map').where;
}

const hits = (answer: Where) => answer.groups.flatMap((group) => group.files);
const paths = (dir: string, ...args: string[]) => hits(where(dir, ...args)).map((hit) => hit.path);

describe('code map: files', () => {
  test('code-map/AC-1: exactly the files that exist and are not ignored, and nothing is written', () => {
    const dir = repo({
      '.gitignore': 'src/ignored-widget.ts\n',
      'src/a-widget.ts': '',
      'src/gone-widget.ts': '',
    });
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'files');
    rmSync(path.join(dir, 'src/gone-widget.ts'));
    write(dir, { 'src/b-widget.ts': '', 'src/ignored-widget.ts': '' });
    const status = () => git(dir, 'status', '--porcelain', '--ignored');
    const before = status();
    expect(paths(dir, 'widget').sort()).toStrictEqual(['src/a-widget.ts', 'src/b-widget.ts']);
    expect(status()).toBe(before);
    renameSync(path.join(dir, 'src/b-widget.ts'), path.join(dir, 'src/c-widget.ts'));
    const renamed = status();
    expect(paths(dir, 'widget').sort()).toStrictEqual(['src/a-widget.ts', 'src/c-widget.ts']);
    expect(status()).toBe(renamed);
  });

  test('code-map/AC-1: outside a git repo and with an unknown option it stops', () => {
    const outside = run(temp(), 'widget');
    expect(outside.status).toBe(1);
    expect(outside.stderr).toBe('✗ not a git repository\n');
    const option = run(repo({}), 'widget', '--nope');
    expect(option.status).toBe(2);
    expect(option.stderr).toContain('Usage: node scripts/kit/code-map.mjs');
  });
});

describe('code map: words', () => {
  const pairs = [
    ['companies', 'company'],
    ['boxes', 'box'],
    ['ids', 'id'],
    ['caches', 'cache'],
    ['address', 'addresses'],
    ['status', 'statuses'],
    ['menu', 'menus'],
  ] as const;
  const forms = pairs.flatMap(([a, b]) => [
    [a, b],
    [b, a],
  ]);
  let dir = '';
  beforeAll(() => {
    const files: Record<string, string> = {
      'src/shared/camel.ts': 'export const maxUploadSize = 1;\n',
      'src/shared/screaming.ts': 'export const MIN_RETRY_DELAY = 1;\n',
      'src/shared/kebab-page-title.ts': '',
      'src/web/dark-mode/x.ts': '',
      'src/shared/ledger.ts': 'export const accounts = 1;\n',
      'src/shared/caps.ts': 'export const userIDs = 1;\n',
    };
    for (const [index, [declared]] of forms.entries()) {
      files[`src/shared/form${String(index)}.ts`] = `export const ${String(declared)}Zz = 1;\n`;
    }
    dir = repo(files);
  });

  // Concurrent: each case is its own process.
  test.concurrent.for(forms.map(([declared = '', typed = ''], index) => ({ declared, typed, index })))(
    'code-map/AC-2: $typed finds $declared',
    async ({ typed, index }, context) => {
      const { stdout } = await promisify(execFile)(process.execPath, [SCRIPT, typed, '--all'], { cwd: dir, env: ENV });
      context.expect(stdout).toContain(`src/shared/form${String(index)}.ts`);
    },
  );

  test.each([
    ['Max_Upload_Size', 'src/shared/camel.ts'],
    ['minRetryDelay', 'src/shared/screaming.ts'],
    ['PageTitle', 'src/shared/kebab-page-title.ts'],
    ['DARK_MODE', 'src/web/dark-mode/x.ts'],
    ['user id', 'src/shared/caps.ts'],
  ])('code-map/AC-2: %s finds %s', (typed, file) => {
    expect(paths(dir, typed)).toContain(file);
  });

  test('code-map/AC-2: count does not find accounts', () => {
    expect(run(dir, 'count').status).toBe(1);
  });
});

describe('code map: names', () => {
  const source = [
    importOf('./dep.ts', '{ imported }').trimEnd(),
    'export const alpha = 1,',
    '  { beta, gamma: [delta] } = imported,',
    '  [epsilon] = imported;',
    'export function zeta() {}',
    'export class Eta {}',
    'export interface Theta {}',
    'export type Iota = string;',
    'export enum Kappa {}',
    'export namespace Lambda {}',
    'const local = 1;',
    'export { local as mu };',
    exportOf('{ nu, xi as omicron }', './dep.ts'),
    exportOf('* as sigma', './dep.ts'),
    exportOf('*', './star.ts'),
    'export default function rho() {}',
    '// export const commented = 1;',
    "const text = 'export const stringed = 1';",
    'const unexported = 1;',
  ].join('\n');
  const declarations = [
    'export const route = defineContract({',
    "  method: 'POST',",
    "  path: '/gizmos',",
    "  permission: 'gizmos:write',",
    '});',
    'export const table = definePermissions(roles, {',
    "  'gadgets:read': { roles: [] },",
    '});',
    "export const errors = defineErrorCodes(['GADGET_LOCKED']);",
    "export const coreErrorCodes = ['BASE_BROKEN'] as const;",
  ].join('\n');
  const snapshot = [
    'SET standard_conforming_strings = on;',
    'CREATE TABLE public.orders (id int);',
    'CREATE VIEW app.order_view AS SELECT 1;',
    'CREATE FUNCTION app.do_thing() RETURNS void LANGUAGE sql AS $$',
    '  CREATE TABLE public.ghost (x int);',
    '$$;',
    'CREATE TABLE public."Quoted Rows" (id int);',
  ].join('\n');
  let dir = '';
  let found: Hit[] = [];
  beforeAll(() => {
    dir = repo({
      'src/shared/forms.ts': source,
      'src/shared/calls.ts': declarations,
      'db/schema.snapshot.sql': snapshot,
      'docs/a.md': '\nintro\n# Flux guide\n# Second\n',
    });
    // One search for every name below: each file that matches a word comes with all its matching names.
    const words = 'alpha beta delta epsilon zeta eta theta iota kappa lambda mu nu omicron sigma rho gizmos gadgets';
    found = hits(where(dir, `${words} gadget locked base broken orders order view thing quoted rows flux`, '--all'));
  });

  const expected = (file: string, list: [string, number][]) => list.map(([name, line]) => ({ file, name, line }));
  test.each([
    ...expected('src/shared/forms.ts', [
      ['alpha', 2],
      ['beta', 3],
      ['delta', 3],
      ['epsilon', 4],
      ['zeta', 5],
      ['Eta', 6],
      ['Theta', 7],
      ['Iota', 8],
      ['Kappa', 9],
      ['Lambda', 10],
      ['mu', 12],
      ['nu', 13],
      ['omicron', 13],
      ['sigma', 14],
      ['rho', 16],
    ]),
    ...expected('src/shared/calls.ts', [
      ['POST /gizmos', 3],
      ['gizmos:write', 4],
      ['gadgets:read', 7],
      ['GADGET_LOCKED', 9],
      ['BASE_BROKEN', 10],
    ]),
    ...expected('db/schema.snapshot.sql', [
      ['public.orders', 2],
      ['app.order_view', 3],
      ['app.do_thing', 4],
      ['public.Quoted Rows', 7],
    ]),
    ...expected('docs/a.md', [['Flux guide', 3]]),
  ])('code-map/AC-3: $name is a name of $file on line $line', ({ file, name, line }) => {
    const hit = found.find((entry) => entry.path === file);
    expect(hit?.names).toContainEqual({ name, line });
  });

  test('code-map/AC-3: a comment, a string, what is not exported and a function body give no name', () => {
    const result = run(dir, 'commented', 'stringed', 'unexported', 'ghost', 'xi', 'gamma', 'second');
    expect(result.status, result.stdout).toBe(1);
  });
});

describe('code map: search', () => {
  let dir = '';
  beforeAll(() => {
    dir = repo({
      'src/web/both.tsx': 'export const uploadDialog = 1;\n',
      'src/web/only-upload.ts': '',
      'src/web/only-dialog.ts': '',
      'src/web/zebra.ts': '',
      'src/web/hidden.ts': '// quux\nconst quux = 1;\n',
    });
  });

  test.each([[['upload', 'dialog']], [['upload dialog']], [['upload-dialog']]])(
    'code-map/AC-4: %j shows only the files that match both words',
    (args) => {
      expect(paths(dir, ...args)).toStrictEqual(['src/web/both.tsx']);
      const text = run(dir, ...args).stdout;
      expect(text).toContain('src/web/both.tsx');
      expect(text).not.toContain('No file matches all words');
    },
  );

  test('code-map/AC-4: without a file for all words the files for one come below the line of step 2', () => {
    const result = run(dir, 'upload', 'zebra');
    expect(result.status).toBe(0);
    expect(result.stdout.split('\n')[0]).toBe('No file matches all words; these match at least one:');
    expect(paths(dir, 'upload', 'zebra').sort()).toStrictEqual([
      'src/web/both.tsx',
      'src/web/only-upload.ts',
      'src/web/zebra.ts',
    ]);
  });

  test.each([['quux'], ['--'], ['/']])('code-map/AC-5: %s is nothing found', (word) => {
    const result = run(dir, word);
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(
      `No path or name matches "${word}"; search the text with Grep, or leave out the word for the areas\n`,
    );
  });

  test('code-map/AC-5: --json gives empty groups, and long words are cut in the message', () => {
    const json = run(dir, 'quux', '--json');
    expect(json.status).toBe(1);
    expect(where(dir, 'quux').groups).toStrictEqual([]);
    expect(run(dir, 'q'.repeat(200)).stderr).toContain(`"${'q'.repeat(80)}"`);
  });
});

describe('code map: order', () => {
  let dir = '';
  beforeAll(() => {
    const files: Record<string, string> = {};
    for (const file of [
      'test/report.test.ts',
      'docs/report.md',
      'db/report.sql',
      'src/shared/report.ts',
      'src/api/report.ts',
      'src/web/report.ts',
      'src/core/report.ts',
      'scripts/report.ts',
    ]) {
      files[file] = '';
    }
    Object.assign(files, {
      'src/shared/zz/x1.ts': 'export const upload = 1;\n',
      'src/shared/upload.ts': '',
      'src/shared/upload-kit.ts': '',
      'src/shared/upload/x2.ts': '',
      'src/shared/x3.ts': 'export const uploadKit = 1;\n',
      'src/shared/decl/a.ts': 'export const ledgerThing = 1;\n',
      'src/shared/barrel.ts': exportOf('{ ledgerThing }', './decl/a.ts'),
      'src/shared/user1.ts': importOf('./barrel.ts'),
      'src/shared/user2.ts': importOf('./barrel.ts'),
      'src/shared/m.ts': 'export const quillOne = 1;\n',
      'src/shared/n.ts': 'export const quillTwo = 1;\n',
      'src/shared/o.ts': 'export const quillThree = 1;\n',
      'src/shared/user3.ts': importOf('./o.ts'),
    });
    dir = repo(files);
  });

  test('code-map/AC-6: the eight groups come in their order', () => {
    const order = ['documents', 'database', 'shared', 'API', 'screen', 'core', 'other', 'tests'];
    expect(where(dir, 'report').groups.map((group) => group.name)).toStrictEqual(order);
    const headers = run(dir, 'report')
      .stdout.split('\n')
      .filter((line) => / \(1\)$/.test(line));
    expect(headers).toStrictEqual(order.map((name) => `${name} (1)`));
  });

  test('code-map/AC-6: exact name, whole base name, part, folder, name only', () => {
    expect(paths(dir, 'upload')).toStrictEqual([
      'src/shared/zz/x1.ts',
      'src/shared/upload.ts',
      'src/shared/upload-kit.ts',
      'src/shared/upload/x2.ts',
      'src/shared/x3.ts',
    ]);
  });

  test('code-map/AC-6: a declaring file comes before a barrel with more users', () => {
    expect(paths(dir, 'ledger')).toStrictEqual(['src/shared/decl/a.ts', 'src/shared/barrel.ts']);
  });

  test('code-map/AC-6: with equal places more users first, then path', () => {
    expect(paths(dir, 'quill')).toStrictEqual(['src/shared/o.ts', 'src/shared/m.ts', 'src/shared/n.ts']);
  });
});

describe('code map: users', () => {
  test('code-map/AC-7: used by counts the importing files, files that are no test first', () => {
    const dir = repo({
      'package.json': JSON.stringify({ imports: { '#shared/*': './src/shared/*' } }),
      'src/shared/thing.ts': 'export const thing = 1;\nexport type Thing = number;\n',
      'src/shared/rel.ts': importOf('./thing.ts', '{ thing }'),
      'src/web/alias.ts': importOf('#shared/thing.ts', '{ thing }'),
      'src/web/typed.ts': importOf('../shared/thing.ts', 'type { Thing }'),
      'src/api/again.ts': exportOf('{ thing }', '../shared/thing.ts'),
      'src/api/a.test.ts': dynamicOf('../shared/thing.ts'),
      'src/web/comment.ts': `// ${importOf('../shared/thing.ts')}`,
    });
    const hit = hits(where(dir, 'thing', '--all')).find((found) => found.path === 'src/shared/thing.ts');
    expect(hit?.usedBy).toBe(5);
    expect(hit?.users).toStrictEqual([
      'src/api/again.ts',
      'src/shared/rel.ts',
      'src/web/alias.ts',
      'src/web/typed.ts',
      'src/api/a.test.ts',
    ]);
    expect(run(dir, 'thing').stdout).toContain('used by 5 (src/api/again.ts, src/shared/rel.ts, +3)');
  });
});

const BYTES = 6144;
const AREAS = 300;
const area = (index: number, length = 0) => `area${String(index).padStart(3, '0')}`.padEnd(length, 'x');

// Ten files per area; every area has names with "widget", ten files in all have "needle".
function largeFiles(): Record<string, string> {
  const files: Record<string, string> = {
    'src/shared/contracts/index.ts': '',
    'src/shared/contracts/kit.ts': '',
    'src/shared/contracts/zebra.test.ts': '',
    'src/core/api/auth/a.ts': '',
    'src/core/web/ui/b.tsx': '',
  };
  for (let index = 0; index < AREAS; index += 1) {
    const name = area(index);
    const needle = index < 10 ? `export const needle${String(index)} = 1;\n` : '';
    Object.assign(files, {
      [`src/web/features/${name}/page.tsx`]: `export const ${name}WidgetPage = 1;\n${needle}`,
      [`src/web/features/${name}/queries.ts`]: `export const ${name}WidgetQuery = 1;\n`,
      [`src/web/features/${name}/form.tsx`]: `export const ${name}WidgetForm = 1;\n`,
      [`src/shared/contracts/${name}.ts`]: `export const ${name}Widget = 1;\n`,
      [`src/api/routes/${name}.ts`]: `export const ${name}WidgetRoute = 1;\n`,
      [`src/api/domain/${name}/rules.ts`]: `export const ${name}WidgetRule = 1;\n`,
      [`src/api/jobs/${name}.ts`]: `export const ${name}WidgetJob = 1;\n`,
      [`test/api/${name}.int.test.ts`]: `export const ${name}WidgetCase = 1;\n`,
      [`db/tests/${name}-widget.sql`]: '',
      [`docs/${name}.md`]: `# ${name} widget\n`,
    });
  }
  return files;
}

// The group blocks of a text answer: total in the header, the lines shown and the count of the rest.
function blocks(text: string) {
  const found: { name: string; total: number; shown: number; left: number }[] = [];
  for (const line of text.split('\n')) {
    const header = /^(\S+) \((\d+)\)$/.exec(line);
    const more = /^… (\d+) more in /.exec(line);
    const last = found.at(-1);
    if (header) found.push({ name: header[1] ?? '', total: Number(header[2]), shown: 0, left: 0 });
    else if (line.startsWith('- ') && last) last.shown += 1;
    else if (more && last) last.left = Number(more[1]);
  }
  return found;
}

function bounded(text: string): void {
  expect(Buffer.byteLength(text)).toBeLessThanOrEqual(BYTES);
  for (const block of blocks(text)) {
    expect(block.shown).toBeLessThanOrEqual(6);
    expect(block.shown + block.left, block.name).toBe(block.total);
  }
}

describe('code map: a large codebase', () => {
  let dir = '';
  let files: Record<string, string> = {};
  beforeAll(() => {
    files = largeFiles();
    dir = repo(files);
  });

  test('code-map/AC-8: the answer stays within its limits and --all shows everything', () => {
    const text = run(dir, 'widget').stdout;
    bounded(text);
    expect(blocks(text).reduce((sum, block) => sum + block.total, 0)).toBe(AREAS * 10);
    const all = run(dir, 'widget', '--all').stdout;
    expect(all).not.toContain('more in');
    expect(blocks(all).reduce((sum, block) => sum + block.shown, 0)).toBe(AREAS * 10);
  });

  test('code-map/AC-8: the same bound with paths of 200 characters and groups without lines left', () => {
    const long = (prefix: string, index: number) =>
      `${prefix}${'d'.repeat(100)}/widget${String(index)}${'f'.repeat(90)}`;
    // Names are cut at 80 characters; a letter of three bytes keeps a line long enough for groups without lines.
    const names = Array.from({ length: 4 }, (_, i) => `export const widget_${'中'.repeat(200)}${String(i)} = 1;`).join(
      '\n',
    );
    const many: Record<string, string> = {};
    for (const prefix of ['docs/', 'db/', 'src/shared/', 'src/api/', 'src/web/', 'src/core/', 'scripts/', 'test/']) {
      for (let index = 0; index < 7; index += 1) {
        const ext = prefix === 'docs/' ? 'md' : 'ts';
        many[`${long(prefix, index)}.${ext}`] = prefix === 'docs/' ? `# widget ${'中'.repeat(800)}\n` : names;
      }
    }
    const text = run(repo(many), 'widget').stdout;
    bounded(text);
    expect(blocks(text)).toHaveLength(8);
    expect(blocks(text).some((block) => block.shown === 0 && block.left === 7)).toBe(true);
  });

  test('code-map/AC-9: only the files that hold the word are parsed', () => {
    const answer = where(dir, 'needle');
    expect(answer.parsed).toBeLessThanOrEqual(10);
    expect(answer.parsed).toBeGreaterThan(0);
    expect(answer.read).toBe(Object.keys(files).length);
  });

  test('code-map/AC-10: without a word every area with its size', () => {
    const answer = where(dir);
    expect(answer.parsed).toBe(0);
    expect(answer.areas.app).toStrictEqual(Array.from({ length: AREAS }, (_, i) => ({ name: area(i), size: 10 })));
    expect(answer.areas.core.map((found) => found.name)).toStrictEqual(['auth', 'ui']);
    const result = run(dir);
    expect(result.status).toBe(0);
    expect(Buffer.byteLength(result.stdout)).toBeLessThanOrEqual(BYTES);
    const [app = '', core = '', usage = ''] = result.stdout.split('\n');
    expect(app).toBe(
      `App areas (${String(AREAS)}): ${Array.from({ length: AREAS }, (_, i) => `${area(i)} 10`).join(', ')}`,
    );
    expect(core).toBe('Core areas (2): auth 1, ui 1');
    expect(usage).toContain('Usage: ');
  });

  test('code-map/AC-10: with names of 60 characters the bound holds and the count line gives the rest', () => {
    const many: Record<string, string> = {};
    for (let index = 0; index < AREAS; index += 1) many[`src/web/features/${area(index, 60)}/a.tsx`] = '';
    many[`src/web/features/${area(0, 60)}/b.tsx`] = '';
    const text = run(repo(many)).stdout;
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(BYTES);
    const left = Number(/^… (\d+) smaller areas: --all$/m.exec(text)?.[1]);
    const shown = text.match(/area\d{3}x+ \d+/g) ?? [];
    expect(shown.length + left).toBe(AREAS);
    expect(shown[0]).toBe(`${area(0, 60)} 2`);
    expect(shown[1]).toBe(`${area(1, 60)} 1`);
  });
});

describe('code map: what cannot be read', () => {
  test('code-map/AC-11: without typescript a search says so and the areas still appear', () => {
    const copy = temp();
    for (const file of ['code-map.mjs', 'postgres-tokens.mjs']) {
      copyFileSync(path.join(SCRIPTS, file), path.join(copy, file));
    }
    const dir = repo({ 'src/web/features/files/a.ts': '' });
    const bare = (...args: string[]) =>
      spawnSync(process.execPath, [path.join(copy, 'code-map.mjs'), ...args], {
        cwd: dir,
        env: ENV,
        encoding: 'utf8',
      });
    const search = bare('files');
    expect(search.status).toBe(1);
    expect(search.stderr).toBe('✗ typescript is missing: run scripts/bootstrap.sh\n');
    const overview = bare();
    expect(overview.status).toBe(0);
    expect(overview.stdout).toContain('App areas (1): files 1');
  });

  test('code-map/AC-12: a directory, a symlink out of the repo and an unreadable snapshot', () => {
    const outside = temp();
    write(outside, { 'secret.ts': 'export const outsideWidgetName = 1;\n' });
    const dir = repo({
      'src/shared/dir-widget.ts': '',
      'src/shared/plain-widget.ts': 'export const plainWidget = 1;\n',
      'db/schema.snapshot.sql': "CREATE TABLE public.widget (id int);\n\nSELECT 'open widget\n",
    });
    symlinkSync(path.join(outside, 'secret.ts'), path.join(dir, 'src/shared/link-widget.ts'));
    git(dir, 'add', '-A');
    rmSync(path.join(dir, 'src/shared/dir-widget.ts'));
    mkdirSync(path.join(dir, 'src/shared/dir-widget.ts'));
    const result = run(dir, 'widget');
    expect(result.status).toBe(0);
    expect(result.stderr).toContain('db/schema.snapshot.sql');
    expect(result.stderr).toContain('line 3');
    expect(result.stdout).toContain('plainWidget');
    expect(result.stdout).toContain('public.widget');
    expect(result.stdout).not.toContain('outsideWidgetName');
    const found = hits(where(dir, 'widget'));
    for (const file of ['src/shared/dir-widget.ts', 'src/shared/link-widget.ts']) {
      expect(found.find((hit) => hit.path === file)).toMatchObject({ line: 1, names: [] });
    }
    expect(run(dir, 'outside').status).toBe(1);
  });
});

describe('code map: order of equals', () => {
  test('code-map/AC-6: the base name ends at the first dot, and a leading dot stays part of it', () => {
    const dir = repo({
      'test/a/my-accounts.ts': '',
      'test/b/accounts.int.test.ts': '',
      'scripts/a/my-eslintrc.ts': '',
      'scripts/b/.eslintrc.json': '',
    });
    expect(paths(dir, 'accounts')).toStrictEqual(['test/b/accounts.int.test.ts', 'test/a/my-accounts.ts']);
    expect(paths(dir, 'eslintrc')).toStrictEqual(['scripts/b/.eslintrc.json', 'scripts/a/my-eslintrc.ts']);
  });

  test('code-map/AC-6: a database name is exact without its schema', () => {
    const dir = repo({
      'db/accounts.sql': '',
      'db/schema.snapshot.sql': [
        // The singular has the same key: the name as typed goes first.
        'CREATE TABLE better_auth.account (id int);',
        'CREATE TABLE app.accounts (id int);',
      ].join('\n'),
    });
    const found = hits(where(dir, 'accounts'));
    expect(found.map((hit) => hit.path)).toStrictEqual(['db/schema.snapshot.sql', 'db/accounts.sql']);
    expect(found[0]?.names[0]).toStrictEqual({ name: 'app.accounts', line: 2 });
    expect(hits(where(dir, 'account'))[0]?.names[0]).toStrictEqual({ name: 'better_auth.account', line: 1 });
  });

  test('code-map/AC-4: in step 2 more matching words come first', () => {
    const dir = repo({ 'src/web/a-upload.ts': '', 'src/web/z-upload-zebra.ts': '' });
    expect(paths(dir, 'upload', 'zebra', 'absent')).toStrictEqual(['src/web/z-upload-zebra.ts', 'src/web/a-upload.ts']);
  });

  test('code-map/AC-6: with several words the weakest place counts', () => {
    const dir = repo({ 'src/shared/alpha/beta.ts': '', 'src/shared/zz-alpha-beta.ts': '' });
    expect(paths(dir, 'alpha', 'beta')).toStrictEqual(['src/shared/zz-alpha-beta.ts', 'src/shared/alpha/beta.ts']);
  });
});

describe('code map: more names', () => {
  test('code-map/AC-3: a default export has the name default, and export * gives no name', () => {
    const dir = repo({
      'src/shared/one.ts': 'export default 1;\n',
      'src/shared/star.ts': 'export const galaxy = 1;\n',
      'src/shared/all.ts': exportOf('*', './star.ts'),
    });
    expect(hits(where(dir, 'default'))).toMatchObject([
      { path: 'src/shared/one.ts', names: [{ name: 'default', line: 1 }] },
    ]);
    expect(paths(dir, 'galaxy')).toStrictEqual(['src/shared/star.ts']);
    // Nor the path it re-exports from.
    expect(paths(dir, 'star')).toStrictEqual(['src/shared/star.ts']);
  });

  test('code-map/AC-3: as const and satisfies around the arguments hide no name', () => {
    const dir = repo({
      'src/shared/wrapped.ts': [
        "export const route = defineContract({ method: 'GET', path: '/sprockets', permission: 'x' } as const);",
        "export const table = definePermissions(roles, { 'cogs:read': {} } satisfies Table);",
        "export const errors = defineErrorCodes(['FLANGE_LOCKED'] as const);",
      ].join('\n'),
    });
    const names = hits(where(dir, 'sprockets', 'cogs', 'flange', '--all')).flatMap((hit) => hit.names);
    expect(names.map((found) => found.name)).toStrictEqual(['GET /sprockets', 'cogs:read', 'FLANGE_LOCKED']);
  });

  test('code-map/AC-7: of the imports in package.json the most specific key wins', () => {
    const dir = repo({
      'package.json': JSON.stringify({
        imports: { '#lib/*': './src/shared/*', '#lib/special/*': './src/special/*' },
      }),
      'src/shared/special/pulley.ts': '',
      'src/special/pulley.ts': '',
      'src/web/use.ts': importOf('#lib/special/pulley.ts'),
    });
    const used = Object.fromEntries(hits(where(dir, 'pulley')).map((hit) => [hit.path, hit.usedBy]));
    expect(used).toStrictEqual({ 'src/shared/special/pulley.ts': 0, 'src/special/pulley.ts': 1 });
  });

  test('code-map/AC-7: every * in the target of an import key is filled in, as Node does', () => {
    const dir = repo({
      'package.json': JSON.stringify({ imports: { '#mod/*': './src/*/*.ts' } }),
      'src/winch/winch.ts': '',
      'src/web/use.ts': importOf('#mod/winch'),
    });
    expect(hits(where(dir, 'winch')).map((hit) => hit.usedBy)).toStrictEqual([1]);
  });

  test('code-map/AC-8: a name in the text answer is cut at 80 characters, not with --all', () => {
    const long = `gasket ${'g'.repeat(200)}`;
    const dir = repo({ 'docs/a.md': `# ${long}\n` });
    expect(run(dir, 'gasket').stdout).toContain(`· ${long.slice(0, 80)}\n`);
    expect(run(dir, 'gasket', '--all').stdout).toContain(`· ${long}\n`);
    expect(hits(where(dir, 'gasket'))[0]?.names[0]?.name).toBe(long);
  });
});

describe('code map: failures', () => {
  test('code-map/AC-8: a reader that stops ends the output quietly', async () => {
    const dir = repo({ 'src/web/a.ts': '' });
    const child = spawn(process.execPath, [SCRIPT, 'web', '--all', '--json'], { cwd: dir, env: ENV });
    child.stdout.destroy();
    let stderr = '';
    child.stderr.on('data', (chunk) => (stderr += String(chunk)));
    const status = await new Promise((done) => child.on('close', done));
    expect(stderr).toBe('');
    expect(status).toBe(0);
  });

  test('code-map/AC-12: a snapshot without any token says that all database names are missing', () => {
    const dir = repo({
      'db/schema.snapshot.sql': [
        'CREATE TABLE public.washer (id int);',
        'CREATE FUNCTION f() RETURNS void AS $$ SET standard_conforming_strings = off $$;',
      ].join('\n'),
    });
    expect(run(dir, 'washer').stderr).toContain(
      '⚠ db/schema.snapshot.sql: reading stopped at line 2; all database names are missing\n',
    );
  });

  test.each([
    ['git is missing', { PATH: '' }, /^✗ .*git.*ENOENT\n$/],
    ['the owner is another', { GIT_TEST_ASSUME_DIFFERENT_OWNER: '1' }, /^✗ fatal: detected dubious ownership.*\n$/],
  ])('code-map/AC-1: when %s the message is the one of git', (_case, env, message) => {
    const result = spawnSync(process.execPath, [SCRIPT, 'x'], {
      cwd: repo({}),
      env: { ...ENV, ...env },
      encoding: 'utf8',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(message);
  });
});

describe('code map: the permission constants', () => {
  test('kit-app-parts/AC-21: the keys of kitPermissions, ownPermissions and an inline table, never a grant', () => {
    const kit = 'src/core/shared/permissions.ts';
    const app = 'src/shared/permissions.ts';
    const inline = 'src/shared/inline.ts';
    const dir = repo({
      [kit]: readFileSync(path.join(import.meta.dirname, '../..', kit), 'utf8'),
      [app]: [
        'const ownPermissions = {',
        "  'files:read': { roles: ['user', 'admin'] },",
        '} as const;',
        "const kitGrants = { planner: ['app.use'] } as const;",
        'export const permissions = definePermissions(roles, ownPermissions, kitGrants);',
      ].join('\n'),
      [inline]: "export const table = definePermissions(roles, { 'cogs:read': {} }, { sweeper: ['app.use'] });\n",
    });
    const found = hits(where(dir, 'design', 'files', 'cogs', 'permissions', 'planner', 'sweeper', '--all'));
    const names = (file: string) => found.find((hit) => hit.path === file)?.names.map((entry) => entry.name) ?? [];

    expect(names(kit)).toContain('design-system:read');
    expect(names(app)).toContain('files:read');
    expect(names(inline)).toContain('cogs:read');
    expect(names(app)).not.toContain('planner');
    expect(names(inline)).not.toContain('sweeper');
  });
});
