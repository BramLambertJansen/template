import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { migrationVerdict, reservedVerdict } from '../../scripts/kit/check-migrations.mjs';
import { plan } from '../../scripts/kit/new-resource.mjs';
import { errorLine } from './migration-safety-kit';
import { ROOT } from './template-repo-kit';

// Spec kit-names (docs/template/specs/kit-names.md), AC-15 to AC-28, AC-36 and AC-40: which repository is judged as what, and
// which migrations of an app are those of the kit. Every expected line is written here by hand from "The messages".

const NEWEST = '20261010000000';
const BASE = { [`${NEWEST}_app.sql`]: '-- migrate:up\ncreate table u ();\n' };
const PLAIN = '20261011000000_plain.sql';
const OWN = '20261011000000_own.sql';
const KIT_NEW = '20261011000060_kit_new.sql';
/** Two names of the prefix, one of the list, and with `KIT_NEW` a version of the kit. */
const RESERVED = '-- migrate:up\ncreate table kit_a ();\ncreate table app.audit ();\ncreate table kit_b ();\n';
const PLAIN_SQL = '-- migrate:up\ncreate table plain ();\n';

const TEMPLATE_REF = 'refs/remotes/template/main';
const REPOSITORY = { repository: 'main/real' };
const TEMPLATE_GATES = JSON.stringify({ maintenance: REPOSITORY, template: REPOSITORY });
const INIT_GATES = JSON.stringify({ template: REPOSITORY });
const GATES = '.claude/gates.json';
const CARD = '.kit/owned.json';

const at = (name: string) => `db/migrations/${name}`;
const PR = { rename: 'give yours another name', version: 'give your own migration a new timestamp (rename the file)' };
const ON_MAIN = 'it is on main already, so do not change it: the owner decides';
const prefixLine = (where: { file: string; line: number }, name: string, rename = PR.rename) =>
  `${at(where.file)}:${String(where.line)}: ${name} starts with kit_, and such names are kept for the kit; ${rename} (R-DB-07)`;
const listLine = (file: string, line: number, name: string) =>
  `${at(file)}:${String(line)}: ${name} is a name of the kit (scripts/kit/kit-names.json), and a later kit release may replace or drop it; ${PR.rename} (R-DB-07)`;
const versionLine = (file: string, ends: string, version = PR.version) =>
  `${at(file)}: the version ends in ${ends}, and 60 to 99 is kept for the kit; ${version} (R-DB-07)`;
const closing = (file: string) =>
  `${at(file)}: did a kit release bring this migration? Then put the file and the card back as the kit release has them`;
const closingOnMain = (file: string) =>
  `${at(file)}: did a kit release bring this migration? Then do not change it or put it back: the owner decides`;
const PUT_PREFIX = 'put kit_ before the last part';
const kitLine = (file: string, name: string, tail = PUT_PREFIX) =>
  `${at(file)}:2: ${name} is a new name of the kit and does not start with kit_; ${tail} (R-DB-07)`;
const kitVersionLine = (file: string, tail: string) =>
  `${at(file)}: a migration of the kit has a version that ends in 60 to 99, so that no clock gives an app the same one; ${tail} (R-DB-07)`;

/** The lines of `RESERVED` in a file with a version that ends in 60, without the closing line. */
const reservedRed = (file: string) => [
  prefixLine({ file, line: 2 }, 'public.kit_a'),
  listLine(file, 3, 'app.audit'),
  prefixLine({ file, line: 4 }, 'public.kit_b'),
  versionLine(file, '60'),
];
/** Both lines of the kit for `PLAIN`. */
const PLAIN_AS_KIT = [kitLine(PLAIN, 'public.plain'), kitVersionLine(PLAIN, 'rename it to 20261011000060_plain.sql')];

const valueOf = (text: string) => `sha256:${createHash('sha256').update(text).digest('hex')}`;
const cardText = (files: Record<string, string>) =>
  `${JSON.stringify({ tag: null, kitFiles: Object.fromEntries(Object.entries(files).map(([name, text]) => [at(name), valueOf(text)])), seedFiles: {} }, null, 2)}\n`;
const migrations = (files: Record<string, string>) =>
  Object.fromEntries(Object.entries(files).map(([name, text]) => [at(name), text]));

/** An app from the starter: a birth card and a `.claude` folder without `gates.json`. */
const STARTER = { '.claude/settings.json': '{}\n', [CARD]: cardText({}) };

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function write(root: string, files: Record<string, string>): void {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
}

function commit(root: string, files: Record<string, string>, message: string): void {
  write(root, files);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--allow-empty', '-m', message);
}

function newRepo(prefix = 'kit-names-'): string {
  const root = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(root);
  git(root, 'init', '-q', '-b', 'main');
  return root;
}

interface Setup {
  /** Files on main besides the migrations. */
  main: Record<string, string>;
  existing?: Record<string, string>;
  added: Record<string, string>;
  /** Other files of the branch. */
  files?: Record<string, string>;
}

/** A repository with main on origin/main and the branch `work`, committed. */
function repo({ main, existing = BASE, added, files = {} }: Setup): string {
  const root = newRepo();
  commit(root, { ...main, ...migrations(existing) }, 'baseline');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(root, 'switch', '-q', '-c', 'work');
  commit(root, { ...migrations(added), ...files }, 'work');
  return root;
}

/** Lands the branch: origin/main and HEAD are the merge commit, and the worktree is clean. */
function land(root: string): string {
  git(root, 'switch', '-q', 'main');
  git(root, 'merge', '-q', '--no-ff', '-m', 'merge work', 'work');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return root;
}

const judge = (root: string) => reservedVerdict(root, 'origin/main', TEMPLATE_REF);
const green = { errors: [], templateMissing: false };

/** Exactly these lines, in any order, except that each closing line stands after the other lines of its file. */
function expectRed(
  verdict: ReturnType<typeof judge>,
  { lines, closings = [], missing = false }: { lines: string[]; closings?: string[]; missing?: boolean },
) {
  expect(verdict.errors.toSorted()).toStrictEqual([...lines, ...closings].toSorted());
  expect(verdict.templateMissing).toBe(missing);
  for (const line of closings) {
    const file = `${line.split(': ')[0] ?? ''}:`;
    const others = lines.filter((one) => one.startsWith(file)).map((one) => verdict.errors.indexOf(one));
    expect(verdict.errors.indexOf(line)).toBeGreaterThan(Math.max(...others));
  }
}

test('kit-names/AC-15: a migration that cannot be read has only its version line and the closing line', () => {
  const file = '20261011000060_bad.sql';
  const root = repo({ main: STARTER, added: { [file]: "-- migrate:up\ncreate table kit_x ();\nselect 'abc;\n" } });

  expect(migrationVerdict(root, 'origin/main', TEMPLATE_REF).errors).toStrictEqual([
    errorLine(file, ['unreadable', 3]),
  ]);
  expectRed(judge(root), { lines: [versionLine(file, '60')], closings: [closing(file)] });
});

test('kit-names/AC-16: an own migration with two kit_ names is red with the closing line once; one on main gives nothing', () => {
  const old = { [`${NEWEST}_app.sql`]: '-- migrate:up\ncreate table kit_old ();\n' };
  const sql = '-- migrate:up\ncreate table kit_a ();\ncreate table kit_b ();\n';
  const root = repo({ main: STARTER, existing: old, added: { [OWN]: sql } });

  expectRed(judge(root), {
    lines: [prefixLine({ file: OWN, line: 2 }, 'public.kit_a'), prefixLine({ file: OWN, line: 3 }, 'public.kit_b')],
    closings: [closing(OWN)],
  });
});

describe('a migration of the kit in an app from the starter', () => {
  let root = '';
  beforeAll(() => {
    root = repo({
      main: STARTER,
      added: { [KIT_NEW]: RESERVED },
      files: { [CARD]: cardText({ [KIT_NEW]: RESERVED }) },
    });
  });

  test('kit-names/AC-17: green when it is as on the card', () => {
    expect(judge(root)).toStrictEqual(green);
  });

  test('kit-names/AC-18: red with its lines when its content differs from the card', () => {
    write(root, migrations({ [KIT_NEW]: `${RESERVED}-- changed\n` }));

    expectRed(judge(root), { lines: reservedRed(KIT_NEW), closings: [closing(KIT_NEW)] });
    write(root, migrations({ [KIT_NEW]: RESERVED }));
  });

  test('kit-names/AC-18: red with its lines when the card cannot be read', () => {
    write(root, { [CARD]: '{' });

    expectRed(judge(root), { lines: reservedRed(KIT_NEW), closings: [closing(KIT_NEW)] });
  });
});

describe('the template', () => {
  let root = '';
  beforeAll(() => {
    root = repo({ main: { [GATES]: TEMPLATE_GATES }, added: { [PLAIN]: PLAIN_SQL } });
  });

  test('kit-names/AC-19: a plain name with a plain version is red with both lines of the kit', () => {
    write(root, { [GATES]: TEMPLATE_GATES });

    expectRed(judge(root), { lines: PLAIN_AS_KIT });
  });

  test('kit-names/AC-20: the same when the branch deletes gates.json', () => {
    rmSync(path.join(root, GATES));

    expectRed(judge(root), { lines: PLAIN_AS_KIT });
  });

  test('kit-names/AC-20: the same when the branch takes the maintenance key out of gates.json', () => {
    write(root, { [GATES]: INIT_GATES });

    expectRed(judge(root), { lines: PLAIN_AS_KIT });
  });
});

describe('kit-names/AC-40: a comparison commit that does not name the template is judged as an app', () => {
  test.each([
    { main: 'neither a card nor gates.json', files: {} },
    // With the gates of the template beside it, so only the card makes it an app.
    { main: 'a card that is no JSON', files: { [CARD]: '{', [GATES]: TEMPLATE_GATES } },
  ])('kit-names/AC-40: $main', ({ files }) => {
    const root = repo({ main: files, added: { [OWN]: '-- migrate:up\ncreate table kit_a ();\n' } });

    expectRed(judge(root), {
      lines: [prefixLine({ file: OWN, line: 2 }, 'public.kit_a')],
      closings: [closing(OWN)],
    });
  });
});

test('kit-names/AC-21: an init app that adds the maintenance key is red as an app', () => {
  const root = repo({
    main: { [GATES]: INIT_GATES },
    added: { [KIT_NEW]: RESERVED },
    files: { [GATES]: TEMPLATE_GATES },
  });

  expectRed(judge(root), { lines: reservedRed(KIT_NEW), closings: [closing(KIT_NEW)] });
});

describe('kit-names/AC-22: an app from the starter with gates.json that has the maintenance key is red as an app', () => {
  const card = { [CARD]: cardText({ [KIT_NEW]: RESERVED }) };
  test.each([
    { where: 'added on the branch', main: {}, files: { [GATES]: TEMPLATE_GATES } },
    { where: 'on main beside the card', main: { [GATES]: TEMPLATE_GATES }, files: {} },
  ])('kit-names/AC-22: $where', ({ main, files }) => {
    const root = repo({ main: { ...STARTER, ...main }, added: { [KIT_NEW]: RESERVED }, files: { ...card, ...files } });

    expectRed(judge(root), { lines: reservedRed(KIT_NEW), closings: [closing(KIT_NEW)] });
  });
});

describe('kit-names/AC-23: a migration of the template in an init app', () => {
  let root = '';
  beforeAll(() => {
    root = repo({ main: { [GATES]: INIT_GATES }, added: { [KIT_NEW]: RESERVED } });
  });

  test('kit-names/AC-23: green when the template ref has it with the same content', () => {
    git(root, 'update-ref', TEMPLATE_REF, 'HEAD');
    expect(judge(root)).toStrictEqual(green);
    // The same repository with a template ref that has it not, so the green above is not an empty verdict.
    git(root, 'update-ref', TEMPLATE_REF, 'origin/main');
    expectRed(judge(root), { lines: reservedRed(KIT_NEW), closings: [closing(KIT_NEW)] });
  });

  test('kit-names/AC-23: without a template ref it is red and templateMissing is true', () => {
    spawnSync('git', ['update-ref', '-d', TEMPLATE_REF], { cwd: root });

    expectRed(judge(root), { lines: reservedRed(KIT_NEW), closings: [closing(KIT_NEW)], missing: true });
  });
});

/** The CLI, with https://github.com/main/real redirected to a local repository and everything else there absent. */
function runCli(root: string, template?: string) {
  const redirects: [string, string][] = [['https://github.com/', 'file:///does-not-exist-kit-names/']];
  if (template !== undefined) redirects.unshift(['https://github.com/main/real.git', template]);
  const env = Object.fromEntries(
    redirects.flatMap(([from, to], i) => [
      [`GIT_CONFIG_KEY_${String(i)}`, `url.${to}.insteadOf`],
      [`GIT_CONFIG_VALUE_${String(i)}`, from],
    ]),
  );
  const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kit/check-migrations.mjs')], {
    cwd: root,
    encoding: 'utf8',
    timeout: 60_000,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GIT_ALLOW_PROTOCOL: 'file',
      GIT_CONFIG_COUNT: String(redirects.length),
      ...env,
    },
  });
  const fetched =
    spawnSync('git', ['rev-parse', '--verify', '--quiet', 'refs/check-migrations/template'], { cwd: root }).status ===
    0;
  return { status: result.status, stderr: result.stderr, fetched };
}

const stderrOf = (...lines: string[]) => `✗ check:migrations\n${lines.map((line) => `  - ${line}`).join('\n')}\n`;

describe('kit-names/AC-24: the CLI in an init app without a template ref', () => {
  function setup(templateFiles: Record<string, string>) {
    const template = newRepo('kit-names-template-');
    commit(template, migrations(templateFiles), 'template');
    const sql = '-- migrate:up\ncreate table kit_a ();\n';
    const root = repo({ main: { [GATES]: INIT_GATES }, added: { [KIT_NEW]: sql } });
    return { root, template, sql };
  }

  test('kit-names/AC-24: fetches the template and exits 0 on a migration that it has', () => {
    const { root, template, sql } = setup(BASE);
    commit(template, migrations({ [KIT_NEW]: sql }), 'release');

    expect(runCli(root, template)).toStrictEqual({ status: 0, stderr: '', fetched: true });
  });

  test('kit-names/AC-24: exits 1 with the lines when the fetched template has it not', () => {
    const { root, template } = setup(BASE);

    expect(runCli(root, template)).toStrictEqual({
      status: 1,
      stderr: stderrOf(
        prefixLine({ file: KIT_NEW, line: 2 }, 'public.kit_a'),
        versionLine(KIT_NEW, '60'),
        closing(KIT_NEW),
      ),
      fetched: true,
    });
  });
});

test('kit-names/AC-25: on main the lines of an app have the text for main', () => {
  const sql = '-- migrate:up\ncreate table kit_a ();\n';
  const root = land(repo({ main: STARTER, added: { [KIT_NEW]: sql } }));

  expectRed(judge(root), {
    lines: [prefixLine({ file: KIT_NEW, line: 2 }, 'public.kit_a', ON_MAIN), versionLine(KIT_NEW, '60', ON_MAIN)],
    closings: [closingOnMain(KIT_NEW)],
  });
});

test('kit-names/AC-26: on main the lines of the kit have the text for main', () => {
  const root = land(repo({ main: { [GATES]: TEMPLATE_GATES }, added: { [PLAIN]: PLAIN_SQL } }));

  expectRed(judge(root), { lines: [kitLine(PLAIN, 'public.plain', ON_MAIN), kitVersionLine(PLAIN, ON_MAIN)] });
});

test('kit-names/AC-27: the CLI prints the line of the order rule, then the prefix line and the closing line', () => {
  const older = '20261009120000_own.sql';
  const root = repo({ main: STARTER, added: { [older]: '-- migrate:up\ncreate table kit_a ();\n' } });
  const order = `${at(older)}: the version is not later than the newest existing version ${NEWEST}, and the birth card (.kit/owned.json) does not have it as a migration of the kit; give your own migration, not merged yet, a new timestamp (rename the file)`;

  expect(runCli(root)).toStrictEqual({
    status: 1,
    stderr: stderrOf(order, prefixLine({ file: older, line: 2 }, 'public.kit_a'), closing(older)),
    fetched: false,
  });
});

describe('kit-names/AC-28: without a comparison commit nothing is judged', () => {
  const added = { [KIT_NEW]: RESERVED };

  test('kit-names/AC-28: origin/main cannot be read', () => {
    const root = repo({ main: STARTER, added });
    expectRed(judge(root), { lines: reservedRed(KIT_NEW), closings: [closing(KIT_NEW)] });
    git(root, 'update-ref', '-d', 'refs/remotes/origin/main');

    expect(judge(root)).toStrictEqual(green);
  });

  test('kit-names/AC-28: a first commit without a parent', () => {
    const root = newRepo();
    commit(root, { ...STARTER, ...migrations(added) }, 'first');
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');

    expect(judge(root)).toStrictEqual(green);
  });
});

// The files that phase 2 of new:resource reads, copied to a temporary directory.
const GENERATOR_INPUT = [
  '.prettierrc.json',
  'db/ids.json',
  'db/migrations',
  'src/shared/permissions.ts',
  'src/shared/permissions.test.ts',
  'src/shared/contracts/index.ts',
  'src/shared/limits.ts',
  'src/api/app.ts',
  'src/web/copy/ui.ts',
  'src/web/lib/nav.ts',
  'src/web/routes.test.tsx',
  'docs/operations/privacyregister.md',
];

/** The migration that `pnpm new:resource <name>` writes. */
async function generated(name: string): Promise<string> {
  const copy = mkdtempSync(path.join(tmpdir(), 'kit-names-resource-'));
  dirs.push(copy);
  for (const file of GENERATOR_INPUT) cpSync(path.join(ROOT, file), path.join(copy, file), { recursive: true });
  write(copy, { [`docs/specs/${name}.md`]: `---\nstatus: approved\nnamespace: ${name}\n---\n\n# ${name}\n` });
  const made = await plan(copy, name, { roles: ['user'] });
  const migration = made.files.find(({ filePath }) => filePath.startsWith('db/migrations/'));
  if (migration === undefined) throw new Error(`no migration for ${name}`);
  return migration.content;
}

test('kit-names/AC-36: the migration of new:resource probe-invoices is green, that of kit-notes has kit_ names', async () => {
  const invoices = await generated('probe-invoices');
  const notes = await generated('kit-notes');
  const file = '20261012000000_kit_notes.sql';
  const root = repo({ main: STARTER, added: { '20261011000000_probe_invoices.sql': invoices, [file]: notes } });
  const lineOf = (start: string) => {
    const index = readFileSync(path.join(root, at(file)), 'utf8')
      .split('\n')
      .findIndex((line) => line.startsWith(start));
    expect(index, start).toBeGreaterThan(-1);
    return index + 1;
  };
  const policy = (kind: string) =>
    prefixLine({ file, line: lineOf(`create policy kit_notes_${kind}_own`) }, `public.kit_notes.kit_notes_${kind}_own`);

  expectRed(judge(root), {
    lines: [
      prefixLine({ file, line: lineOf('create table public.kit_notes') }, 'public.kit_notes'),
      // Spec page-buttons: the generator's index is the one of the sort orders.
      prefixLine(
        { file, line: lineOf('create index kit_notes_owner_created_idx') },
        'public.kit_notes_owner_created_idx',
      ),
      ...['select', 'insert', 'update', 'delete'].map(policy),
    ],
    closings: [closing(file)],
  });
});
