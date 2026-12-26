import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  cpSync,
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
import { afterAll, afterEach, describe, expect, test } from 'vitest';
import { migratieOordeel } from '../../scripts/kit/check-migrations.mjs';
import { volgordeHernoemingen } from '../../scripts/kit/migratie-volgorde.mjs';
import { errorLine } from './migration-safety-kit';
import { ROOT } from './template-repo-kit';

// Spec kit-migrations (docs/template/specs/kit-migrations.md), AC-1 to AC-25: which migrations of an app from the starter
// the birth card (.kit/owned.json) exempts. An app from the starter has a `.claude` folder with a file but no
// `gates.json`, on main and on the branch. Every expected message is written here by hand from the spec, and every hash is
// made here at run time.

const NEWEST = '20261010000000';
const APP_OWN = `${NEWEST}_app.sql`;
const OLDER = '20261008000000_kit_a.sql';
const OLDER_TOO = '20261009000000_kit_b.sql';
const OWN_OLDER = '20261009120000_own.sql';
const NEWER = '20261011000000_drop.sql';

const HARMLESS = '-- migrate:up\ncreate table u ();\n';
const ONE_BYTE_OFF = '-- migrate:up\ncreate table v ();\n';
const DROP = '-- migrate:up\n-- a leading comment\n\ndrop table t;\n';

const TEMPLATE_REF = 'refs/remotes/template/main';
const FETCHED_REF = 'refs/check-migrations/template';
const PR_FIX = 'give your own migration, not merged yet, a new timestamp (rename the file)';
const MAIN_FIX = 'renaming is no longer possible on main, fix it with a new migration';

const STARTER_CLAUDE = { '.claude/settings.json': '{}\n' };
const REPOSITORY = { repository: 'main/real' };
const TEMPLATE_GATES = JSON.stringify({ onderhoud: REPOSITORY, template: REPOSITORY });
const INIT_GATES = JSON.stringify({ template: REPOSITORY });

const at = (name: string) => `db/migrations/${name}`;
const notLater = (name: string) => `${at(name)}: the version is not later than the newest existing version ${NEWEST}`;
const templateLine = (name: string, fix = PR_FIX) => `${notLater(name)}; ${fix}`;
const m1 = (name: string, fix = PR_FIX) =>
  `${notLater(name)}, and the birth card (.kit/owned.json) does not have it as a migration of the kit; ${fix}`;
const NOT_AS_CARD = 'and this migration of the kit is not as the birth card (.kit/owned.json) has it';
const m2 = (name: string) =>
  `${notLater(name)}, ${NOT_AS_CARD}; put the file and the card back as the kit release has them, nobody edits a migration of the kit or gives it a new timestamp`;
const m2OnMain = (name: string) =>
  `${notLater(name)}, ${NOT_AS_CARD}; it is on main already, so do not change it or put it back: the owner decides`;
const m3 = (names: readonly string[], fix = PR_FIX) =>
  `the birth card (.kit/owned.json) cannot be read, so it cannot be seen whether ${names.map(at).join(', ')} (not later than the newest existing version ${NEWEST}) comes from the kit; put the card back as the kit release has it, or: ${fix}`;
const dropLine = (name: string) => errorLine(name, ['drop-or-rename', 4]);

/** The value of a file on the card, made here and not with the code under test. */
const valueOf = (text: string) => `sha256:${createHash('sha256').update(text).digest('hex')}`;
const migrations = (files: Record<string, string>) =>
  Object.fromEntries(Object.entries(files).map(([name, text]) => [at(name), text]));
/** `kitFiles` entries for these migrations, each with the value of its text. */
const entries = (files: Record<string, string>) =>
  Object.fromEntries(Object.entries(files).map(([name, text]) => [at(name), valueOf(text)]));
const cardText = (card: Record<string, unknown>) => `${JSON.stringify(card, null, 2)}\n`;
const card = (kitFiles: unknown) => ({ '.kit/owned.json': cardText({ tag: null, kitFiles, seedFiles: {} }) });

const dirs: string[] = [];
const bases = new Map<string, string>();
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
afterAll(() => {
  for (const dir of bases.values()) rmSync(dir, { recursive: true, force: true });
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

function commit(root: string, message: string): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', message);
}

/** A repository with these files on origin/main and the branch `work` checked out. Built once per content, then copied. */
function baseRepo(files: Record<string, string>): string {
  const key = JSON.stringify(files);
  const known = bases.get(key);
  if (known !== undefined) return known;
  const root = mkdtempSync(path.join(tmpdir(), 'kit-migrations-base-'));
  bases.set(key, root);
  git(root, 'init', '-q', '-b', 'main');
  write(root, files);
  commit(root, 'baseline');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(root, 'switch', '-q', '-c', 'work');
  return root;
}

interface Setup {
  /** Files on main besides the migrations; default a `.claude` folder without `gates.json`. */
  main?: Record<string, string>;
  /** Migrations on main; default one of the app. */
  existing?: Record<string, string>;
  /** Migrations added or changed on the branch. */
  added: Record<string, string>;
  /** Other files of the branch, such as the card. */
  files?: Record<string, string>;
  /** What the branch does besides writing files, before the commit. */
  change?: (root: string) => void;
}

function repo({ main = STARTER_CLAUDE, existing = { [APP_OWN]: HARMLESS }, ...branch }: Setup): string {
  const root = mkdtempSync(path.join(tmpdir(), 'kit-migrations-'));
  dirs.push(root);
  cpSync(baseRepo({ ...main, ...migrations(existing) }), root, { recursive: true });
  write(root, { ...migrations(branch.added), ...branch.files });
  branch.change?.(root);
  commit(root, 'work');
  return root;
}

/** Lands the branch: origin/main and HEAD are the merge commit, and the worktree is clean. */
function land(root: string): string {
  git(root, 'switch', '-q', 'main');
  git(root, 'merge', '-q', '--no-ff', '-m', 'merge work', 'work');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return root;
}

function judge(root: string) {
  const { fouten, templateOntbreekt } = migratieOordeel(root, 'origin/main', TEMPLATE_REF);
  return { fouten: fouten.toSorted(), templateOntbreekt };
}

const green = { fouten: [], templateOntbreekt: false };
const red = (...lines: string[]) => ({ fouten: lines.toSorted(), templateOntbreekt: false });

describe('kit-migrations/AC-1: older migrations of the kit that the card has', () => {
  test.each([
    { count: 'one', added: { [OLDER]: HARMLESS } },
    { count: 'two', added: { [OLDER]: HARMLESS, [OLDER_TOO]: ONE_BYTE_OFF } },
  ])('kit-migrations/AC-1: $count older migration(s) with the same path and value give no error', ({ added }) => {
    const root = repo({ added, files: card(entries(added)) });

    expect(judge(root)).toStrictEqual(green);
  });
});

describe('kit-migrations/AC-2: an older migration without an entry', () => {
  test('kit-migrations/AC-2: red with M1', () => {
    const root = repo({ added: { [OWN_OLDER]: HARMLESS }, files: card({}) });

    expect(judge(root)).toStrictEqual(red(m1(OWN_OLDER)));
  });

  test('kit-migrations/AC-2: beside an older migration of the kit only the own one is named', () => {
    const kit = { [OLDER]: HARMLESS };
    const root = repo({ added: { ...kit, [OWN_OLDER]: ONE_BYTE_OFF }, files: card(entries(kit)) });

    expect(judge(root)).toStrictEqual(red(m1(OWN_OLDER)));
  });
});

test('kit-migrations/AC-3: content that differs by one byte from the entry is red with M2', () => {
  const root = repo({ added: { [OLDER]: ONE_BYTE_OFF }, files: card(entries({ [OLDER]: HARMLESS })) });

  expect(judge(root)).toStrictEqual(red(m2(OLDER)));
  write(root, migrations({ [OLDER]: HARMLESS }));
  expect(judge(root)).toStrictEqual(green);
});

test('kit-migrations/AC-4: the right bytes but executable, against an entry without +x, is red with M2', () => {
  const added = { [OLDER]: HARMLESS };
  const root = repo({
    added,
    files: card(entries(added)),
    change: (dir) => {
      chmodSync(path.join(dir, at(OLDER)), 0o755);
    },
  });

  expect(judge(root)).toStrictEqual(red(m2(OLDER)));
  chmodSync(path.join(root, at(OLDER)), 0o644);
  expect(judge(root)).toStrictEqual(green);
});

test('kit-migrations/AC-4: only the bit of the owner counts, as in git', () => {
  const added = { [OLDER]: HARMLESS };
  const root = repo({ added, files: card(entries(added)) });
  chmodSync(path.join(root, at(OLDER)), 0o654);

  expect(judge(root)).toStrictEqual(green);
});

// A symlink has every executable bit itself, so only an entry with +x would take it for the file.
test('kit-migrations/AC-5: a symlink against an entry with +x is red with M2, an executable file is not', () => {
  const root = repo({
    added: {},
    files: { ...card({ [at(OLDER)]: `${valueOf(HARMLESS)}+x` }), 'copy/real.sql': HARMLESS },
    change: (dir) => {
      symlinkSync('../../copy/real.sql', path.join(dir, at(OLDER)));
    },
  });

  expect(judge(root)).toStrictEqual(red(m2(OLDER)));
  rmSync(path.join(root, at(OLDER)));
  write(root, migrations({ [OLDER]: HARMLESS }));
  chmodSync(path.join(root, at(OLDER)), 0o755);
  expect(judge(root)).toStrictEqual(green);
});

test('kit-migrations/AC-5: a symlink to a file with the right bytes is red with M2', () => {
  const root = repo({
    added: {},
    files: { ...card(entries({ [OLDER]: HARMLESS })), 'copy/real.sql': HARMLESS },
    change: (dir) => {
      symlinkSync('../../copy/real.sql', path.join(dir, at(OLDER)));
    },
  });

  expect(judge(root)).toStrictEqual(red(m2(OLDER)));
  rmSync(path.join(root, at(OLDER)));
  write(root, migrations({ [OLDER]: HARMLESS }));
  expect(judge(root)).toStrictEqual(green);
});

test('kit-migrations/AC-6: the value under another path only is red with M1', () => {
  const root = repo({ added: { [OLDER]: HARMLESS }, files: card(entries({ [OLDER_TOO]: HARMLESS })) });

  expect(judge(root)).toStrictEqual(red(m1(OLDER)));
});

test('kit-migrations/AC-7: path and value only in seedFiles is red with M1', () => {
  const seeds = cardText({ kitFiles: {}, seedFiles: entries({ [OLDER]: HARMLESS }) });
  const root = repo({ added: { [OLDER]: HARMLESS }, files: { '.kit/owned.json': seeds } });

  expect(judge(root)).toStrictEqual(red(m1(OLDER)));
});

describe('kit-migrations/AC-8: a card that cannot be read gives one line, M3, with both paths', () => {
  const added = { [OLDER]: HARMLESS, [OLDER_TOO]: ONE_BYTE_OFF };
  // Each form holds the right entries where it can, so that only the form is wrong.
  const forms: { form: string; files: Record<string, string> }[] = [
    { form: 'missing', files: {} },
    { form: 'a folder', files: { '.kit/owned.json/owned.json': cardText({ kitFiles: entries(added) }) } },
    { form: 'not JSON', files: { '.kit/owned.json': `${cardText({ kitFiles: entries(added) })}}` } },
    { form: 'JSON but no object', files: { '.kit/owned.json': JSON.stringify([{ kitFiles: entries(added) }]) } },
    { form: 'no kitFiles', files: { '.kit/owned.json': cardText({ seedFiles: entries(added) }) } },
    { form: 'kitFiles that is no object', files: { '.kit/owned.json': cardText({ kitFiles: [entries(added)] }) } },
  ];

  test.each(forms)('kit-migrations/AC-8: the card is $form', ({ files }) => {
    const root = repo({ added, files });

    expect(judge(root)).toStrictEqual(red(m3([OLDER, OLDER_TOO])));
  });
});

test('kit-migrations/AC-8: M3 has the paths in version order, also when git lists them in another order', () => {
  const root = repo({ added: { [OLDER]: HARMLESS, [OLDER_TOO]: HARMLESS } });
  write(root, { '.git/order': `${at(OLDER_TOO)}\n` });
  git(root, 'config', 'diff.orderFile', '.git/order');

  expect(git(root, 'diff', '--name-only', 'origin/main', '--', 'db').split('\n')).toStrictEqual([
    at(OLDER_TOO),
    at(OLDER),
  ]);
  expect(judge(root)).toStrictEqual(red(m3([OLDER, OLDER_TOO])));
});

describe('kit-migrations/AC-9: an odd entry on the card is red with M2', () => {
  const hex = valueOf(HARMLESS).slice('sha256:'.length);
  const forms: { form: string; entry: unknown }[] = [
    { form: 'no text', entry: [valueOf(HARMLESS)] },
    { form: 'without sha256:', entry: hex },
    { form: 'the hash in capitals', entry: `sha256:${hex.toUpperCase()}` },
  ];

  test.each(forms)('kit-migrations/AC-9: the entry is $form', ({ entry }) => {
    const root = repo({ added: { [OLDER]: HARMLESS }, files: card({ [at(OLDER)]: entry }) });

    expect(judge(root)).toStrictEqual(red(m2(OLDER)));
  });
});

describe('kit-migrations/AC-10: gates.json does not count as absent in the worktree', () => {
  const gates = '.claude/gates.json';
  const claude = (dir: string) => path.join(dir, '.claude');
  const forms: { form: string; change: (dir: string) => void }[] = [
    {
      form: 'it has onderhoud.repository',
      change: (dir) => {
        write(dir, { [gates]: TEMPLATE_GATES });
      },
    },
    {
      form: 'it has maintenance.repository',
      change: (dir) => {
        write(dir, { [gates]: JSON.stringify({ maintenance: REPOSITORY }) });
      },
    },
    {
      form: 'it is invalid JSON',
      change: (dir) => {
        write(dir, { [gates]: '{' });
      },
    },
    {
      form: 'it is a broken symlink',
      change: (dir) => {
        symlinkSync('nowhere.json', path.join(dir, gates));
      },
    },
    {
      form: '.claude is a broken symlink',
      change: (dir) => {
        rmSync(claude(dir), { recursive: true });
        symlinkSync('nowhere', claude(dir));
      },
    },
    {
      form: '.claude is a symlink to a folder without it',
      change: (dir) => {
        renameSync(claude(dir), path.join(dir, 'claude-real'));
        symlinkSync('claude-real', claude(dir));
      },
    },
    {
      form: '.claude is missing',
      change: (dir) => {
        rmSync(claude(dir), { recursive: true });
      },
    },
  ];

  test.each(forms)('kit-migrations/AC-10: red with the message of the template when $form', ({ change }) => {
    const added = { [OLDER]: HARMLESS };
    const root = repo({ added, files: card(entries(added)), change });

    expect(judge(root)).toStrictEqual(red(templateLine(OLDER)));
  });
});

/** One branch deletes gates.json, adds an older migration with a safety error and a card that has it. */
function deletedGates(gates: string): string {
  const added = { [OLDER]: DROP };
  return repo({
    main: { ...STARTER_CLAUDE, '.claude/gates.json': gates },
    added,
    files: card(entries(added)),
    change: (dir) => {
      rmSync(path.join(dir, '.claude/gates.json'));
    },
  });
}

test('kit-migrations/AC-11: the template that deletes gates.json and adds a card stays red', () => {
  const root = deletedGates(TEMPLATE_GATES);

  expect(judge(root)).toStrictEqual(red(templateLine(OLDER), dropLine(OLDER)));
});

test('kit-migrations/AC-12: an init app that deletes gates.json and adds a card stays red', () => {
  const root = deletedGates(INIT_GATES);

  expect(judge(root)).toStrictEqual(red(templateLine(OLDER), dropLine(OLDER)));
});

test('kit-migrations/AC-13: a comparison commit without a folder .claude gives the message of the template', () => {
  const added = { [OLDER]: HARMLESS };
  const root = repo({ main: { 'README.md': 'app\n' }, added, files: { ...card(entries(added)), ...STARTER_CLAUDE } });

  expect(judge(root)).toStrictEqual(red(templateLine(OLDER)));
});

describe('kit-migrations/AC-13: .claude is no folder in the comparison commit', () => {
  const forms: { form: string; mode: string; make: (dir: string) => void }[] = [
    {
      form: 'a file',
      mode: '100644',
      make: (dir) => {
        writeFileSync(path.join(dir, '.claude'), 'no folder\n');
        git(dir, 'add', '.claude');
      },
    },
    {
      form: 'a symlink to a folder without gates.json',
      mode: '120000',
      make: (dir) => {
        symlinkSync('claude-real', path.join(dir, '.claude'));
        git(dir, 'add', '.claude');
      },
    },
    {
      form: 'a submodule',
      mode: '160000',
      make: (dir) => {
        git(dir, 'update-index', '--add', '--cacheinfo', `160000,${'1'.repeat(40)},.claude`);
      },
    },
  ];

  test.each(forms)('kit-migrations/AC-13: red with the message of the template when it is $form', ({ mode, make }) => {
    const added = { [OLDER]: HARMLESS };
    const root = repo({
      main: { 'claude-real/settings.json': '{}\n' },
      added,
      files: card(entries(added)),
      change: (dir) => {
        make(dir);
        git(dir, 'commit', '-q', '-m', 'main has .claude');
        git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
        rmSync(path.join(dir, '.claude'), { force: true });
        git(dir, 'rm', '-q', '--cached', '.claude');
        write(dir, STARTER_CLAUDE);
      },
    });

    expect(git(root, 'ls-tree', 'origin/main', '.claude')).toMatch(new RegExp(`^${mode} `));
    expect(judge(root)).toStrictEqual(red(templateLine(OLDER)));
  });
});

describe('kit-migrations/AC-14: an init app gets the same verdict with and without a card', () => {
  const unreadable = `${TEMPLATE_REF} cannot be read, so it cannot be seen whether ${at(OLDER)} (not later than the newest existing version ${NEWEST}) comes unchanged from the template; fetch the template (git fetch template main), or: ${PR_FIX}`;
  // HEAD holds the added migration, origin/main does not.
  const cases: { verdict: string; ref: string | null; expected: ReturnType<typeof judge> }[] = [
    { verdict: 'green when the template ref has it', ref: 'HEAD', expected: green },
    { verdict: 'red when the template ref has it not', ref: 'origin/main', expected: red(templateLine(OLDER)) },
    {
      verdict: 'templateOntbreekt when that ref cannot be read',
      ref: null,
      expected: { fouten: [unreadable], templateOntbreekt: true },
    },
  ];

  test.each(cases)('kit-migrations/AC-14: $verdict', ({ ref, expected }) => {
    const added = { [OLDER]: HARMLESS };
    const main = { '.claude/gates.json': INIT_GATES };
    const root = repo({ main, added, files: card(entries(added)) });
    if (ref !== null) git(root, 'update-ref', TEMPLATE_REF, ref);

    expect(judge(root)).toStrictEqual(expected);
    rmSync(path.join(root, '.kit/owned.json'));
    expect(judge(root)).toStrictEqual(expected);
  });
});

test('kit-migrations/AC-14: the safety line stays when the card has the migration but the template ref has it not', () => {
  const added = { [OLDER]: DROP };
  const root = repo({ main: { '.claude/gates.json': INIT_GATES }, added, files: card(entries(added)) });
  git(root, 'update-ref', TEMPLATE_REF, 'origin/main');

  expect(judge(root)).toStrictEqual(red(templateLine(OLDER), dropLine(OLDER)));
});

describe('kit-migrations/AC-32: gates.json in an app from the starter gives no other source', () => {
  const gates = { '.claude/gates.json': INIT_GATES };
  const cases: { where: string; main: Record<string, string>; files: Record<string, string> }[] = [
    { where: 'added on the branch', main: {}, files: gates },
    { where: 'already on main', main: gates, files: {} },
  ];
  const appRepo = ({ main, files }: { main: Record<string, string>; files: Record<string, string> }) => {
    const root = repo({ main: { ...STARTER_CLAUDE, ...main }, added: { [OLDER]: DROP }, files });
    git(root, 'update-ref', TEMPLATE_REF, 'HEAD');
    return root;
  };

  test.each(cases)('kit-migrations/AC-32: red with the message of the template when it is $where', (one) => {
    const root = appRepo({ ...one, main: { ...one.main, ...card({}) } });

    expect(judge(root)).toStrictEqual(red(templateLine(OLDER), dropLine(OLDER)));
  });

  test('kit-migrations/AC-32: a comparison commit whose folder .kit cannot be read counts as one with a card', () => {
    const root = appRepo({ main: { ...gates, '.kit/classes.json': '{}\n' }, files: {} });
    expect(judge(root)).toStrictEqual(green);
    const tree = git(root, 'rev-parse', 'origin/main:.kit');
    rmSync(path.join(root, '.git/objects', tree.slice(0, 2), tree.slice(2)));

    expect(judge(root)).toStrictEqual(red(templateLine(OLDER), dropLine(OLDER)));
  });
});

test.each([
  { repository: 'the template', gates: TEMPLATE_GATES },
  { repository: 'an init app', gates: INIT_GATES },
])(
  'kit-migrations/AC-33: on main the landed deletion of gates.json with a card stays red in $repository',
  ({ gates }) => {
    const root = land(deletedGates(gates));

    expect(judge(root)).toStrictEqual(red(templateLine(OLDER, MAIN_FIX), dropLine(OLDER)));
  },
);

test.each([
  { age: 'older', name: OLDER },
  { age: 'newer', name: NEWER },
])('kit-migrations/AC-15: an $age migration with a safety error that the card has gives no error', ({ name }) => {
  const added = { [name]: DROP };
  const root = repo({ added, files: card(entries(added)) });

  expect(judge(root)).toStrictEqual(green);
});

describe('kit-migrations/AC-16: a newer migration that the card does not exempt keeps only its safety line', () => {
  const cases: { why: string; files: Record<string, string> }[] = [
    { why: 'no entry', files: card({}) },
    { why: 'another value', files: card(entries({ [NEWER]: HARMLESS })) },
    { why: 'no readable card', files: {} },
  ];

  test.each(cases)('kit-migrations/AC-16: $why', ({ files }) => {
    const root = repo({ added: { [NEWER]: DROP }, files });

    expect(judge(root)).toStrictEqual(red(dropLine(NEWER)));
  });
});

/** An older migration landed on main with these other files. */
const landed = (text: string, files: Record<string, string>) => land(repo({ added: { [OLDER]: text }, files }));

test('kit-migrations/AC-17: on main an older migration that the card has is green', () => {
  const root = landed(HARMLESS, card(entries({ [OLDER]: HARMLESS })));

  expect(judge(root)).toStrictEqual(green);
});

test('kit-migrations/AC-18: on main an older migration without an entry is red with M1 and the fix for main', () => {
  const root = landed(HARMLESS, card({}));

  expect(judge(root)).toStrictEqual(red(m1(OLDER, MAIN_FIX)));
});

test('kit-migrations/AC-19: on main content that differs from the entry is red with M2 on main', () => {
  const root = landed(ONE_BYTE_OFF, card(entries({ [OLDER]: HARMLESS })));

  expect(judge(root)).toStrictEqual(red(m2OnMain(OLDER)));
});

test('kit-migrations/AC-20: on main a card that cannot be read is red with M3 and the fix for main', () => {
  const root = landed(HARMLESS, {});

  expect(judge(root)).toStrictEqual(red(m3([OLDER], MAIN_FIX)));
});

/** The CLI with github.com unreachable, no protocol but file, and a trace of every git command. */
function runCli(root: string) {
  const trace = path.join(root, '.git/trace.log');
  const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts/kit/check-migrations.mjs')], {
    cwd: root,
    encoding: 'utf8',
    timeout: 60_000,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GIT_ALLOW_PROTOCOL: 'file',
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'url.file:///does-not-exist-kit-migrations/.insteadOf',
      GIT_CONFIG_VALUE_0: 'https://github.com/',
      GIT_TRACE: trace,
    },
  });
  const commands = readFileSync(trace, 'utf8');
  // The trace sees the git calls of the CLI, so the absence of a fetch in it says something.
  expect(commands).toMatch(/built-in: git diff/);
  const fetched =
    /built-in: git (?:fetch|ls-remote|clone)\b/.test(commands) ||
    spawnSync('git', ['rev-parse', '--verify', '--quiet', FETCHED_REF], { cwd: root }).status === 0;
  return { status: result.status, stderr: result.stderr, fetched };
}

test('kit-migrations/AC-21: the CLI exits 0 on an older migration that the card has and fetches nothing', () => {
  const added = { [OLDER]: HARMLESS };
  const root = repo({ added, files: card(entries(added)) });

  expect(runCli(root)).toStrictEqual({ status: 0, stderr: '', fetched: false });
});

test('kit-migrations/AC-22: the CLI exits 1 with M1 alone on a migration that is not on the card', () => {
  const root = repo({ added: { [OLDER]: HARMLESS }, files: card({}) });

  expect(runCli(root)).toStrictEqual({
    status: 1,
    stderr: `✗ check:migrations\n  - ${m1(OLDER)}\n`,
    fetched: false,
  });
});

test('kit-migrations/AC-23: a changed migration stays red also when the card has its new value', () => {
  const root = repo({
    existing: { [OLDER]: HARMLESS, [APP_OWN]: HARMLESS },
    added: { [OLDER]: ONE_BYTE_OFF },
    files: card(entries({ [OLDER]: ONE_BYTE_OFF })),
  });

  expect(judge(root)).toStrictEqual(red(`${at(OLDER)}: changed; make a new migration instead (expand/contract)`));
});

test('kit-migrations/AC-23: a deleted migration of the kit stays red also when the card has it no more', () => {
  const existing = { [OLDER]: HARMLESS, [APP_OWN]: HARMLESS };
  const root = repo({
    main: { ...STARTER_CLAUDE, ...card(entries({ [OLDER]: HARMLESS })) },
    existing,
    added: {},
    files: card({}),
    change: (dir) => {
      rmSync(path.join(dir, at(OLDER)));
    },
  });

  expect(judge(root)).toStrictEqual(red(`${at(OLDER)}: deleted; make a new migration instead (expand/contract)`));
});

test('kit-migrations/AC-24: a version that the app has too stays reported for a migration of the card', () => {
  const added = { [`${NEWEST}_kit.sql`]: ONE_BYTE_OFF };
  const root = repo({ added, files: card(entries(added)) });

  expect(judge(root)).toStrictEqual(red(`version ${NEWEST} occurs more than once`));
});

test('kit-migrations/AC-25: an older migration that the card exempts is still in the second build', () => {
  const added = { [OLDER]: HARMLESS };
  const root = repo({ added, files: card(entries(added)) });

  expect(volgordeHernoemingen(root, 'origin/main')).toStrictEqual([{ van: OLDER, naar: '20261010000001_kit_a.sql' }]);
  expect(judge(root)).toStrictEqual(green);
});
