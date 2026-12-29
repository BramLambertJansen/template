import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { answerCheck } from '../../rails/hooks/lib/signal-answers.mjs';
import { FLOOR_OUTCOMES } from '../../scripts/kit/floor.mjs';
import { countsOf } from '../../scripts/kit/guard-shrink.mjs';
import { PATH_CORPUS } from '../hooks/role-gate-path-corpus.ts';
import { envWith } from '../support/env-pairs.ts';
import { GIT_ENV } from '../support/git-env.ts';

// Spec guard-shrink (docs/template/specs/guard-shrink.md): the line `guard files touched` of the review package. A real
// temporary git repo with `origin/main`, no mock of git; the block is read from the package `review-package.mjs` writes.
const SCRIPT = path.join(import.meta.dirname, '../../scripts/kit/review-package.mjs');
const REPO_ROOT = path.join(import.meta.dirname, '../..');
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Files = Record<string, string | null>;

function tmp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

/** Writes the files (null deletes), commits and returns the sha. */
function commit(repo: string, files: Files): string {
  for (const [rel, text] of Object.entries(files)) {
    const target = path.join(repo, rel);
    if (text === null) rmSync(target);
    else {
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, text);
    }
  }
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'chore: step');
  return git(repo, 'rev-parse', 'HEAD');
}

/** A repo with `origin/main` holding `files`, checked out on `feat/x`. */
function makeRepo(files: Record<string, string>): string {
  const repo = tmp('guard-shrink-');
  git(repo, 'init', '-q', '-b', 'main');
  const base = commit(repo, { '.gitignore': '.reviewpakket/\n', 'src/a.ts': 'export const a = 1;\n', ...files });
  git(repo, 'update-ref', 'refs/remotes/origin/main', base);
  git(repo, 'checkout', '-q', '-b', 'feat/x');
  return repo;
}

function runPackage(repo: string, args: string[]) {
  const env = envWith({ ...process.env, ...GIT_ENV }, { METING_DIR: tmp('guard-shrink-metrics-') });
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: repo, encoding: 'utf8', env });
}

/** The package of the current HEAD as text. */
function packageText(repo: string, args: string[] = []): string {
  const result = runPackage(repo, args);
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  return readFileSync(path.join(repo, result.stdout.trim()), 'utf8');
}

/** The line `- guard files touched: …` with its rows; `[]` without the line. */
function blockIn(text: string): string[] {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.startsWith('- guard files touched: '));
  if (start === -1) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => !line.startsWith('  - '));
  return [lines[start] ?? '', ...rest.slice(0, end === -1 ? rest.length : end)];
}

const block = (repo: string, args: string[] = []): string[] => blockIn(packageText(repo, args));
const head = (value: string): string => `- guard files touched: ${value}`;

/** A floor list: outcome name → files; a script entry has one title, a `.sql` entry none. */
function floorJson(outcomes: Record<string, string[]>): string {
  const entry = (file: string) => (file.endsWith('.sql') ? { file } : { file, titles: ['t'] });
  const listed = Object.entries(outcomes).map(([name, files]): [string, object[]] => [name, files.map(entry)]);
  return `${JSON.stringify({ outcomes: Object.fromEntries(listed) }, null, 2)}\n`;
}

const listOf = (...files: string[]): string => floorJson({ secrets: files });

/** `n` assertions, with `seed` so that two texts with equal numbers differ. */
const checks = (n: number, seed = 0): string =>
  Array.from({ length: n }, (_, i) => `expect(${String(i + seed)}).toBeDefined();\n`).join('') || 'export {};\n';

const rowsText = (n: number): string => `export const rows = [${Array.from({ length: n }, () => '1').join(', ')}];\n`;

/** `numbers`: assertions before and after, then table rows before and after. */
const row = (file: string, numbers: [number, number, number, number], mark = ''): string =>
  `  - ${file}: assertions ${numbers.slice(0, 2).join(' → ')}, table rows ${numbers.slice(2).join(' → ')}${mark}`;

const plainRow = (file: string, rows: [number, number], mark = ''): string =>
  `  - ${file}: no test file, read the change; table rows ${rows.join(' → ')}${mark}`;

/** A branch that removes one of the two assertions of the listed `test/a.test.ts`. */
function droppedRepo(): string {
  const repo = makeRepo({ '.kit/floor.json': listOf('test/a.test.ts'), 'test/a.test.ts': checks(2) });
  commit(repo, { 'test/a.test.ts': checks(1) });
  return repo;
}

const DROPPED = [head('1, 1 with a drop'), row('test/a.test.ts', [2, 1, 0, 0], ', DROP')];

describe('guard-shrink: the line and its rows', () => {
  test('guard-shrink/AC-1: right after test titles lost, 0 without a floor file, else "<n>, <d> with a drop" also at d 0', () => {
    const repo = makeRepo({ '.kit/floor.json': listOf('test/a.test.ts'), 'test/a.test.ts': checks(1) });
    commit(repo, { 'src/a.ts': 'export const a = 2;\n' });
    const lines = packageText(repo).split('\n');
    const at = lines.indexOf(head('0'));

    expect(lines[at - 1] ?? '').toMatch(/^- test titles lost: /);
    expect(blockIn(lines.join('\n'))).toStrictEqual([head('0')]);

    commit(repo, { 'test/a.test.ts': checks(1, 5) });
    expect(block(repo)).toStrictEqual([head('1, 0 with a drop'), row('test/a.test.ts', [1, 1, 0, 0])]);
  });

  test('guard-shrink/AC-2: with --sinds a drop committed before that sha stays visible', () => {
    const repo = droppedRepo();
    const reviewed = git(repo, 'rev-parse', 'HEAD');
    commit(repo, { 'src/a.ts': 'export const a = 2;\n' });

    expect(block(repo)).toStrictEqual(DROPPED);
    expect(block(repo, ['--sinds', reviewed])).toStrictEqual(DROPPED);
  });

  test('guard-shrink/AC-3: a test file taken off .kit/floor.json that loses assertions still has its row with DROP', () => {
    const repo = makeRepo({
      '.kit/floor.json': listOf('test/a.test.ts', 'test/keep.test.ts'),
      'test/a.test.ts': checks(2),
      'test/keep.test.ts': checks(1),
    });
    commit(repo, { '.kit/floor.json': listOf('test/keep.test.ts'), 'test/a.test.ts': checks(1) });

    expect(block(repo)).toStrictEqual([
      head('2, 2 with a drop'),
      plainRow('.kit/floor.json', [4, 2], ', DROP'),
      row('test/a.test.ts', [2, 1, 0, 0], ', DROP'),
    ]);
  });

  test('guard-shrink/AC-4: a file taken out of FLOOR_OWN in floor.mjs keeps its row, read from the base text', () => {
    const own = (files: string[]) =>
      `export const FLOOR_OWN = Object.freeze([\n${files.map((file) => `  '${file}',\n`).join('')}]);\n`;
    const registry = (keys: string[]) =>
      `export const RESOURCES = {\n${keys.map((key) => `  '${key}': { scope: 'own' },\n`).join('')}};\n`;
    // `test/extra-corpus.ts` is not in VLOER_EIGEN of the running script: only the base text of floor.mjs names it.
    const repo = makeRepo({
      'scripts/kit/floor.mjs': own(['.kit/floor.json', 'test/security/resources.ts', 'test/extra-corpus.ts']),
      'test/security/resources.ts': registry(['GET /me', 'GET /x']),
      'test/extra-corpus.ts': "export const CORPUS = ['x', 'y'];\n",
    });
    commit(repo, {
      'scripts/kit/floor.mjs': own(['.kit/floor.json']),
      'test/security/resources.ts': registry(['GET /me']),
      'test/extra-corpus.ts': "export const CORPUS = ['x'];\n",
    });

    expect(block(repo)).toStrictEqual([
      head('3, 3 with a drop'),
      plainRow('scripts/kit/floor.mjs', [3, 1], ', DROP'),
      row('test/extra-corpus.ts', [0, 0, 2, 1], ', DROP'),
      row('test/security/resources.ts', [0, 0, 2, 1], ', DROP'),
    ]);
  });
});

describe('guard-shrink: unreadable floor lists', () => {
  test('guard-shrink/AC-5: a list that is no JSON at HEAD says so and still counts the files known at the base', () => {
    const repo = makeRepo({ '.kit/floor.json': listOf('test/a.test.ts'), 'test/a.test.ts': checks(2) });
    commit(repo, { '.kit/floor.json': 'not json\n', 'test/a.test.ts': checks(1) });

    expect(block(repo)).toStrictEqual([
      head('floor list unreadable at HEAD, 2, 2 with a drop'),
      '  - .kit/floor.json: unreadable at HEAD, DROP',
      row('test/a.test.ts', [2, 1, 0, 0], ', DROP'),
    ]);
  });

  test('guard-shrink/AC-5: an entry without a file makes the list at the base unreadable', () => {
    const broken = JSON.stringify({ outcomes: { secrets: [{ titles: ['t'] }, { file: 'test/a.test.ts' }] } });
    const repo = makeRepo({ '.kit/floor.json': broken, 'test/a.test.ts': checks(2) });
    commit(repo, { '.kit/floor.json': listOf('test/a.test.ts'), 'test/a.test.ts': checks(1) });
    const lines = block(repo);

    expect(lines[0]).toBe(head('floor list unreadable at the base, 2, 2 with a drop'));
    expect(lines).toContain(row('test/a.test.ts', [2, 1, 0, 0], ', DROP'));
  });

  test.each([
    ['without an array FLOOR_OWN', 'export const OTHER = 1;\n'],
    ['with an element that is no string literal', "const X = 'x';\nexport const FLOOR_OWN = Object.freeze([X]);\n"],
  ])('guard-shrink/AC-5: floor.mjs %s makes the list at the base unreadable', (_name, floor) => {
    const repo = makeRepo({
      'scripts/kit/floor.mjs': floor,
      '.kit/floor.json': listOf('test/a.test.ts'),
      'test/a.test.ts': checks(2),
    });
    commit(repo, { 'test/a.test.ts': checks(1) });

    expect(block(repo)).toStrictEqual([
      head('floor list unreadable at the base, 1, 1 with a drop'),
      row('test/a.test.ts', [2, 1, 0, 0], ', DROP'),
    ]);
  });

  test('guard-shrink/AC-5: an already broken list and no known floor file give 0, 0 at both sides', () => {
    const repo = makeRepo({ '.kit/floor.json': '{ "outcomes": 1 }\n' });
    commit(repo, { 'src/a.ts': 'export const a = 2;\n' });

    expect(block(repo)).toStrictEqual([head('floor list unreadable at the base and HEAD, 0, 0 with a drop')]);
  });
});

describe('guard-shrink: countsOf', () => {
  test('guard-shrink/AC-6: counts exactly the nine counted assertion forms of a script', () => {
    const fixture = [
      'expect(a).toBe(1);',
      'expect.soft(a).toBe(1);',
      'await expect.poll(() => a).toBe(1);',
      "expectAbsent(a, 'x');",
      'expectNegativeTable(a);',
      'assertShape(a);',
      'assert(a);',
      'assert.equal(a, 1);',
      'assert.deepStrictEqual(a, b);',
      'const m1 = expect.arrayContaining([1]);',
      'const m2 = expect.not.objectContaining({});',
      'const m3 = expect.any(Number);',
      'expect.assertions(1);',
      'expect.hasAssertions();',
      'expect.extend({});',
      'expect.fail();',
      'assert.fail();',
      'expected(a);',
      '// expect(a).toBe(1);',
      '/* assert(a); */',
      "const s = 'expect(a).toBe(1)';",
      'const t = `expect(a).toBe(1) ${a}`;',
    ].join('\n');

    expect(countsOf(fixture, 'test/x.test.ts')?.assertions).toBe(9);
  });

  test.each([
    ['expect(…)', 'expect(a).toBe(1);', 1],
    ['expect.soft(…)', 'expect.soft(a).toBe(1);', 1],
    ['expect.poll(…)', 'await expect.poll(() => a).toBe(1);', 1],
    ['expectAbsent(…)', "expectAbsent(a, 'x');", 1],
    ['expectNegativeTable(…)', 'expectNegativeTable(a);', 1],
    ['assertShape(…)', 'assertShape(a);', 1],
    ['assert(…)', 'assert(a);', 1],
    ['assert.equal(…)', 'assert.equal(a, 1);', 1],
    ['assert.deepStrictEqual(…)', 'assert.deepStrictEqual(a, b);', 1],
    ['expect.arrayContaining(…)', 'const m = expect.arrayContaining([1]);', 0],
    ['expect.not.objectContaining(…)', 'const m = expect.not.objectContaining({});', 0],
    ['expect.any(…)', 'const m = expect.any(Number);', 0],
    ['expect.assertions(1)', 'expect.assertions(1);', 0],
    ['expect.hasAssertions()', 'expect.hasAssertions();', 0],
    ['expect.extend(…)', 'expect.extend({});', 0],
    ['expect.fail()', 'expect.fail();', 0],
    ['assert.fail()', 'assert.fail();', 0],
    ['expected(…)', 'expected(a);', 0],
    ['a line comment', '// expect(a).toBe(1);', 0],
    ['a block comment', '/* assert(a); */', 0],
    ['a string', "const s = 'expect(a).toBe(1)';", 0],
    ['a template', 'const t = `expect(a).toBe(1) ${a}`;', 0],
  ])('guard-shrink/AC-6: %s', (_form, code, assertions) => {
    expect(countsOf(code, 'test/x.test.ts')?.assertions).toBe(assertions);
  });

  test.each([
    ['a flat list', "const flat = ['a', 'b', 'c'];", 3],
    ['a list of cell lists', "const cells = [['a', 1], ['b', 2]];", 2],
    ['a list inside an object in a list', "const nested = [{ name: 'x', list: ['p', 'q'] }];", 3],
    ['a spread', "const spread = [...flat, 'd'];", 2],
    ['a list as const', "const fixed = ['e', 'f'] as const;", 2],
    ['a module-level object', 'const table = { one: 1, two: 2 };', 2],
    ['an object behind satisfies', 'const wrapped = ({ three: 3 } satisfies Record<string, number>);', 1],
    ['an object as const', 'const frozen = { four: 4 } as const;', 1],
    ['an object inside a function', 'function f() { const inner = { a: 1, b: 2 }; return inner; }', 0],
  ])('guard-shrink/AC-7: %s', (_form, code, rows) => {
    expect(countsOf(code, 'test/x.ts')?.rows).toBe(rows);
  });

  test('guard-shrink/AC-7: counts table rows of a script and of a .json file', () => {
    const fixture = [
      "const flat = ['a', 'b', 'c'];", // 3
      "const cells = [['a', 1], ['b', 2]];", // 2, the cells not
      "export const nested = [{ name: 'x', list: ['p', 'q'] }];", // 1 + 2
      "const spread = [...flat, 'd'];", // 2
      "const fixed = ['e', 'f'] as const;", // 2
      'const table = { one: 1, two: 2 };', // 2
      'const wrapped = ({ three: 3 } satisfies Record<string, number>);', // 1
      'const frozen = { four: 4 } as const;', // 1
      'function f() { const inner = { a: 1, b: 2 }; return inner; }', // 0
    ].join('\n');

    expect(countsOf(fixture, 'test/x.ts')?.rows).toBe(16);
    expect(countsOf('{ "a": 1, "b": [1, 2] }\n', 'x.json')?.rows).toBe(2);
  });

  test('guard-shrink/AC-8: a .sql file gives 1 assertion and 2 rows', () => {
    const fixture = [
      'select plan(2);',
      "select skip('later', 1);",
      "-- select is(1, 1, 'commented out');",
      "create function f() returns void language sql as $q$ select is(2, 2, 'quoted') $q$;",
      "insert into t (a, b) values (1, 'x'), (2, 'y');",
      "select is(1, 1, 'one');",
      'select * from finish();',
    ].join('\n');

    expect(countsOf(fixture, 'db/tests/x.sql')).toStrictEqual({ assertions: 1, rows: 2 });
  });

  test.each(['plan', 'no_plan', 'finish', 'skip', 'todo', 'todo_start', 'todo_end', 'diag'])(
    'guard-shrink/AC-8: select %s(…) is no assertion',
    (name) => {
      const fixture = `select ${name}('x');\nselect ok(true);\n`;

      expect(countsOf(fixture, 'db/tests/x.sql')?.assertions).toBe(1);
    },
  );
});

describe('guard-shrink: the rows', () => {
  test('guard-shrink/AC-9: DROP when a number falls also if the other rises; a new file counts 0 at the base', () => {
    const both = (assertions: number, rows: number) => checks(assertions) + rowsText(rows);
    const listed = ['test/mixed.test.ts', 'test/rows.test.ts', 'db/tests/a.sql'];
    const sql = (n: number) => `select plan(${String(n)});\n${"select ok(true, 'x');\n".repeat(n)}`;
    const repo = makeRepo({
      '.kit/floor.json': listOf(...listed),
      'test/mixed.test.ts': both(2, 1),
      'test/rows.test.ts': both(1, 2),
      'db/tests/a.sql': sql(2),
      'scripts/kit/route.mjs': rowsText(1),
    });
    commit(repo, {
      '.kit/floor.json': listOf(...listed, 'test/up.test.ts'),
      'test/mixed.test.ts': both(1, 3),
      'test/rows.test.ts': both(3, 1),
      'db/tests/a.sql': sql(1),
      'scripts/kit/route.mjs': rowsText(2),
      'test/up.test.ts': checks(2),
    });

    expect(block(repo)).toStrictEqual([
      head('6, 3 with a drop'),
      row('db/tests/a.sql', [2, 1, 0, 0], ', DROP'),
      row('test/mixed.test.ts', [2, 1, 1, 3], ', DROP'),
      row('test/rows.test.ts', [1, 3, 2, 1], ', DROP'),
      plainRow('.kit/floor.json', [5, 7]),
      plainRow('scripts/kit/route.mjs', [1, 2]),
      row('test/up.test.ts', [0, 2, 0, 0]),
    ]);
  });

  test('guard-shrink/AC-10: a gone floor file says file gone, also at zero; a rename gives the new path a row only as floor file', () => {
    const repo = makeRepo({
      '.kit/floor.json': listOf('test/a.test.ts', 'test/b.test.ts'),
      'test/a.test.ts': checks(1),
      'test/b.test.ts': checks(1, 7),
      'scripts/kit/route.mjs': 'export const x = 1;\n',
    });
    commit(repo, {
      '.kit/floor.json': listOf('test/b2.test.ts'),
      'test/a.test.ts': null,
      'test/b.test.ts': null,
      'test/moved.test.ts': checks(1),
      'test/b2.test.ts': checks(1, 7),
      'scripts/kit/route.mjs': null,
    });

    expect(block(repo)).toStrictEqual([
      head('5, 4 with a drop'),
      plainRow('.kit/floor.json', [4, 2], ', DROP'),
      plainRow('scripts/kit/route.mjs', [0, 0], ', DROP (file gone)'),
      row('test/a.test.ts', [1, 0, 0, 0], ', DROP (file gone)'),
      row('test/b.test.ts', [1, 0, 0, 0], ', DROP (file gone)'),
      row('test/b2.test.ts', [0, 1, 0, 0]),
    ]);
  });

  test('guard-shrink/AC-11: a .json file with only a stray comma is unreadable, although its rows are equal', () => {
    const list = listOf('test/a.test.ts');
    const repo = makeRepo({ '.kit/floor.json': list, 'test/a.test.ts': checks(1) });
    commit(repo, { '.kit/floor.json': list.replace('"t"\n', '"t",\n') });

    expect(block(repo)).toStrictEqual([
      head('floor list unreadable at HEAD, 1, 1 with a drop'),
      '  - .kit/floor.json: unreadable at HEAD, DROP',
    ]);
  });

  test('guard-shrink/AC-11: a .sql file that cannot be lexed says at which side, with DROP', () => {
    const ok = "select ok(true, 'x');\n";
    const open = `${ok}/* open\n`;
    const files = ['db/tests/base.sql', 'db/tests/both.sql', 'db/tests/gone.sql', 'db/tests/head.sql'];
    const repo = makeRepo({
      '.kit/floor.json': listOf(...files),
      'db/tests/base.sql': open,
      'db/tests/both.sql': open,
      'db/tests/gone.sql': open,
      'db/tests/head.sql': ok,
    });
    commit(repo, {
      'db/tests/base.sql': ok,
      'db/tests/both.sql': `${open}-- more\n`,
      'db/tests/gone.sql': null,
      'db/tests/head.sql': open,
    });

    expect(block(repo)).toStrictEqual([
      head('4, 4 with a drop'),
      '  - db/tests/base.sql: unreadable at the base, DROP',
      '  - db/tests/both.sql: unreadable at the base and HEAD, DROP',
      '  - db/tests/gone.sql: unreadable at the base, DROP (file gone)',
      '  - db/tests/head.sql: unreadable at HEAD, DROP',
    ]);
  });
});

describe('guard-shrink: on the real repo', () => {
  const read = (file: string): string => readFileSync(path.join(REPO_ROOT, file), 'utf8');
  const assertionsOf = (file: string): number | undefined => countsOf(read(file), file)?.assertions;

  test('guard-shrink/AC-12: the floor files of this repo are counted: assertions, pgTAP plans and table rows', () => {
    const listed = [...read('.kit/floor.json').matchAll(/"file": "([^"]+\.(?:tsx?|sql))"/g)].map((m) => m[1] ?? '');
    expect(listed.length).toBeGreaterThan(0);
    expect(listed.filter((file) => (assertionsOf(file) ?? 0) < 1)).toStrictEqual([]);

    const sql = readdirSync(path.join(REPO_ROOT, 'db/tests')).filter((name) => name.endsWith('.sql'));
    const planned = sql.map((name) => [name, Number(/select plan\((\d+)\)/.exec(read(`db/tests/${name}`))?.[1])]);
    expect(sql.map((name) => [name, assertionsOf(`db/tests/${name}`)])).toStrictEqual(planned);

    const corpus = 'test/hooks/role-gate-path-corpus.ts';
    expect(countsOf(read(corpus), corpus)?.rows).toBeGreaterThanOrEqual(PATH_CORPUS.length);

    const registry = 'test/security/resources.ts';
    const lines = read(registry).split('\n');
    const without = lines.filter((line) => !line.trimStart().startsWith("'GET /me':"));
    expect(without).toHaveLength(lines.length - 1);
    const full = countsOf(lines.join('\n'), registry)?.rows ?? 0;
    expect(countsOf(without.join('\n'), registry)?.rows).toBe(full - 1);
  });
});

describe('guard-shrink: base, order, answers', () => {
  test('guard-shrink/AC-13: with --basis the line still covers the branch from the merge-base with origin/main', () => {
    const repo = droppedRepo();
    const later = git(repo, 'rev-parse', 'HEAD');
    commit(repo, { 'src/a.ts': 'export const a = 2;\n' });

    expect(block(repo)).toStrictEqual(DROPPED);
    expect(block(repo, ['--basis', later])).toStrictEqual(DROPPED);
  });

  test('guard-shrink/AC-13: a failing git show stops the script and never reads as a missing file', () => {
    const repo = droppedRepo();
    const reviewed = git(repo, 'rev-parse', 'HEAD');
    commit(repo, { 'src/a.ts': 'export const a = 2;\n' });
    expect(block(repo, ['--sinds', reviewed])).toStrictEqual(DROPPED);

    const blob = git(repo, 'rev-parse', 'origin/main:test/a.test.ts');
    rmSync(path.join(repo, '.git/objects', blob.slice(0, 2), blob.slice(2)));
    const result = runPackage(repo, ['--sinds', reviewed]);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('test/a.test.ts');
    expect(result.stdout).toBe('');
  });

  test('guard-shrink/AC-14: every row without a cap, DROP rows first, both groups in byte order', () => {
    const kept = Array.from({ length: 33 }, (_, i) => `test/f${String(i).padStart(2, '0')}.test.ts`);
    const upper = ['test/Y.test.ts', 'test/Z.test.ts'];
    const all = [...kept, ...upper, 'test/z.test.ts'];
    const dropped = new Set(['test/Z.test.ts', 'test/z.test.ts']);
    const repo = makeRepo({
      '.kit/floor.json': listOf(...all),
      ...Object.fromEntries(all.map((file) => [file, checks(2)])),
    });
    commit(repo, Object.fromEntries(all.map((file) => [file, dropped.has(file) ? checks(1) : checks(2, 5)])));

    expect(block(repo)).toStrictEqual([
      head('36, 2 with a drop'),
      ...[...dropped].map((file) => row(file, [2, 1, 0, 0], ', DROP')),
      ...['test/Y.test.ts', ...kept].map((file) => row(file, [2, 2, 0, 0])),
    ]);
  }, 60_000);

  test('guard-shrink/AC-15: a floor file with equal numbers leaves the line unanswered until the text answers it', () => {
    const repo = makeRepo({ '.kit/floor.json': listOf('test/a.test.ts'), 'test/a.test.ts': checks(1) });
    commit(repo, { 'test/a.test.ts': checks(1, 5) });
    const text = packageText(repo);

    expect(answerCheck(text, '').unanswered).toContain('guard files touched');
    expect(answerCheck(text, 'guard files touched: Circumvention: none').unanswered).not.toContain(
      'guard files touched',
    );
  });

  test('guard-shrink/AC-19: without origin/main the package is made and the value is unknown, non-zero, without rows', () => {
    const repo = droppedRepo();
    git(repo, 'update-ref', '-d', 'refs/remotes/origin/main');
    const text = packageText(repo, ['--basis', 'main']);

    expect(blockIn(text)).toStrictEqual([head('unknown (no merge-base with origin/main)')]);
    expect(answerCheck(text, '').nonZero).toContain('guard files touched');
  });

  test('guard-shrink/AC-20: a branch that adds an outcome still reads the base list and does not say unreadable', () => {
    const floor = (outcomes: string[]) =>
      [
        `export const FLOOR_OUTCOMES = Object.freeze(${JSON.stringify(outcomes)});`,
        "export const FLOOR_OWN = Object.freeze(['.kit/floor.json']);",
        '',
      ].join('\n');
    const base = FLOOR_OUTCOMES.slice(0, 8);
    const listed = Object.fromEntries(base.map((name) => [name, ['test/keep.test.ts']]));
    const repo = makeRepo({
      'scripts/kit/floor.mjs': floor(base),
      '.kit/floor.json': floorJson({ ...listed, secrets: ['test/a.test.ts'] }),
      'test/a.test.ts': checks(2),
      'test/keep.test.ts': checks(1),
    });
    commit(repo, {
      'scripts/kit/floor.mjs': floor([...base, 'brand-new']),
      '.kit/floor.json': floorJson({ ...listed, 'brand-new': ['test/n.test.ts'] }),
      'test/n.test.ts': checks(1),
      'test/a.test.ts': checks(1),
    });
    const lines = block(repo);

    // .kit/floor.json: 8 entries with one title each at the base, 9 at HEAD.
    expect(lines).toStrictEqual([
      head('4, 1 with a drop'),
      row('test/a.test.ts', [2, 1, 0, 0], ', DROP'),
      plainRow('.kit/floor.json', [16, 18]),
      plainRow('scripts/kit/floor.mjs', [9, 10]),
      row('test/n.test.ts', [0, 1, 0, 0]),
    ]);
  });
});
