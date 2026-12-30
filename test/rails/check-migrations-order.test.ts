import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { migrationErrors } from '../../scripts/kit/check-migrations.mjs';

// template-update PR 1 (docs/template/specs/template-update.md): `check:migrations` refuses an added migration that is
// not later than all migrations at the branch point, with an exception for an unchanged template migration in an app,
// and on main checks the last merge against the first parent afterwards. Fixture repos, no mocks.
const errors = migrationErrors;

const BASE = '20261009000000_baseline.sql';
const NOTES = '20261010120000_notes.sql';
const NEWEST = '20261010120000';
const EARLY = '20261008000000_vroeg.sql';
const BETWEEN = '20261009120000_tussen.sql';
const LATER = '20261011000000_later.sql';
const LATER2 = '20261012000000_later2.sql';
const TEMPLATE_REF = 'refs/remotes/template/main';
const GATES_APP = '{ "paths": {} }\n';
const GATES_TEMPLATE = '{ "maintenance": { "repository": "voorbeeld/template" } }\n';

function git(root: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd: root,
    stdio: 'ignore',
  });
}

function content(name: string): string {
  return `-- ${name}\ncreate table t_${name.slice(0, 14)} ();\n`;
}

function write(root: string, name: string, sql: string): void {
  writeFileSync(path.join(root, 'db/migrations', name), sql);
}

// A repo on `main` with the given migrations in one first commit; `app` decides whether `maintenance.repository` is
// missing.
function repo(app: boolean, existing: readonly string[] = [BASE, NOTES]): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-migrations-volgorde-'));
  mkdirSync(path.join(root, 'db/migrations'), { recursive: true });
  mkdirSync(path.join(root, '.claude'), { recursive: true });
  writeFileSync(path.join(root, '.claude/gates.json'), app ? GATES_APP : GATES_TEMPLATE);
  writeFileSync(path.join(root, 'db/migrations/.gitkeep'), '');
  git(root, 'init', '-q', '-b', 'main');
  for (const name of existing) write(root, name, content(name));
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'baseline');
  return root;
}

function workRepo(app: boolean, existing?: readonly string[]): string {
  const root = repo(app, existing);
  git(root, 'switch', '-q', '-c', 'work');
  return root;
}

// Every migration in a commit of its own, in the given order, on the current branch.
function add(root: string, names: readonly string[]): void {
  for (const name of names) {
    write(root, name, content(name));
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', `add ${name}`);
  }
}

// The template ref (a second ref in the same repo) holds main plus the given files; then back on `back`.
function putTemplate(root: string, files: Readonly<Record<string, string>>, back = 'work'): void {
  git(root, 'switch', '-q', '-c', 'template-branch', 'main');
  for (const [name, sql] of Object.entries(files)) write(root, name, sql);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--allow-empty', '-m', 'template');
  git(root, 'update-ref', TEMPLATE_REF, 'HEAD');
  git(root, 'switch', '-q', back);
}

// main moves on after `work` branched off.
function mainAhead(root: string, names: readonly string[]): void {
  git(root, 'switch', '-q', 'main');
  add(root, names);
  git(root, 'switch', '-q', 'work');
}

// On main: a side branch adds the migrations (or only another file) and is merged with a real merge commit.
function mergeSideBranch(root: string, names: readonly string[]): void {
  git(root, 'switch', '-q', '-c', 'zijtak');
  if (names.length === 0) writeFileSync(path.join(root, 'notities.md'), 'text\n');
  for (const name of names) write(root, name, content(name));
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'zijtak');
  git(root, 'switch', '-q', 'main');
  git(root, 'merge', '-q', '--no-ff', '-m', 'merge zijtak', 'zijtak');
}

// The report names one line per migration: name, the newest existing version and the fix (renew the timestamp).
function oneLineWith(outcome: readonly string[], name: string): string {
  const lines = outcome.filter((line) => line.includes(name));
  expect(lines).toHaveLength(1);
  return lines[0] ?? '';
}

// AC-1 ---------------------------------------------------------------------------------------------------------------

test('template-update/AC-1: an added migration later than all existing ones is green', () => {
  const root = workRepo(true);
  add(root, [LATER]);

  expect(errors(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});

// Design choice: "later" is strictly later than the newest version at the branch point; the report is one line per
// migration.
test.each([
  ['between existing versions', BETWEEN],
  ['earlier than all existing ones', EARLY],
])('template-update/AC-1: an added migration %s is red with name, newest version and timestamp', (_, name) => {
  const root = workRepo(false);
  add(root, [name]);

  const line = oneLineWith(errors(root, 'main', TEMPLATE_REF), name);
  expect(line).toContain(NEWEST);
  expect(line).toMatch(/timestamp/i);
});

// Design choice: in an app with a readable template ref that does not have the file, the report is the same as in the
// template.
test('template-update/AC-1: in an app too an own older migration is red with name, newest version and timestamp', () => {
  const root = workRepo(true);
  add(root, [BETWEEN]);
  putTemplate(root, {});

  const line = oneLineWith(errors(root, 'main', TEMPLATE_REF), BETWEEN);
  expect(line).toContain(NEWEST);
  expect(line).toMatch(/timestamp/i);
});

// Design choice: without migrations at the branch point every version is later.
test('template-update/AC-1: without migrations at the branch point every added migration is green', () => {
  const root = workRepo(true, []);
  add(root, [BETWEEN]);

  expect(errors(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});

// Design choice: the comparison is with the branch point, not with the current main; a later migration that main gained
// does not count.
test('template-update/AC-1: a migration older than what main got afterwards, but later than the branch point, is green', () => {
  const root = workRepo(true);
  mainAhead(root, [LATER2]);
  add(root, [LATER]);

  expect(errors(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});

// AC-2 ---------------------------------------------------------------------------------------------------------------

test.each([
  ['the first before the second', [LATER, LATER2]],
  ['the second before the first', [LATER2, LATER]],
])('template-update/AC-2: two migrations added later (%s) are green', (_, names) => {
  const root = workRepo(true);
  add(root, names);

  expect(errors(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});

// Design choice: the new rule reports nothing extra here; only the existing duplicate-version rule (exactly one
// report).
test('template-update/AC-2: two added migrations with the same version are red through the duplicate-version rule', () => {
  const root = workRepo(true);
  add(root, ['20261011000000_one.sql', '20261011000000_two.sql']);

  expect(errors(root, 'main', TEMPLATE_REF)).toStrictEqual(['version 20261011000000 occurs more than once']);
});

// AC-3 ---------------------------------------------------------------------------------------------------------------

// Design choice: the recognition is on file name plus equal content of the committed migration in the template ref.
test('template-update/AC-3: in an app an older migration with the same content in the template ref is green', () => {
  const root = workRepo(true);
  add(root, [BETWEEN]);
  putTemplate(root, { [BETWEEN]: content(BETWEEN) });

  expect(errors(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});

test('template-update/AC-3: in an app an older migration with other content in the template ref is red with the name', () => {
  const root = workRepo(true);
  add(root, [BETWEEN]);
  putTemplate(root, { [BETWEEN]: 'create table other ();\n' });

  const outcome = errors(root, 'main', TEMPLATE_REF);
  expect(outcome.length).toBeGreaterThan(0);
  expect(oneLineWith(outcome, BETWEEN)).toContain(NEWEST);
});

// Design choice: the exception applies per migration; only what is not in the template is named.
test('template-update/AC-3: with two older migrations, one of them in the template, only the other is named', () => {
  const root = workRepo(true);
  add(root, [BETWEEN, EARLY]);
  putTemplate(root, { [BETWEEN]: content(BETWEEN) });

  const outcome = errors(root, 'main', TEMPLATE_REF);
  expect(outcome.join('\n')).toContain(EARLY);
  expect(outcome.join('\n')).not.toContain(BETWEEN);
});

// Design choice: an unreadable template ref (here a ref that does not exist) is an error with the command
// `git fetch ...`.
test('template-update/AC-3: an older migration while the template ref cannot be read is red with the reason and the command', () => {
  const root = workRepo(true);
  add(root, [BETWEEN]);

  const outcome = errors(root, 'main', TEMPLATE_REF);
  expect(outcome.length).toBeGreaterThan(0);
  expect(outcome.join('\n')).toMatch(/git fetch/);
});

// Design choice: without an older added migration the template ref is not read (and so not fetched either).
test('template-update/AC-3: without an older added migration the check passes also when the template ref does not exist', () => {
  const root = workRepo(true);
  add(root, [LATER]);

  expect(errors(root, 'main', 'refs/remotes/template/does-not-exist')).toStrictEqual([]);
});

// AC-4 ---------------------------------------------------------------------------------------------------------------

// Design choice: the template recognises itself by `maintenance.repository` in `.claude/gates.json` of the repo itself.
test('template-update/AC-4: in the template an older migration is red, also when the template ref holds the same file', () => {
  const root = workRepo(false);
  add(root, [BETWEEN]);
  putTemplate(root, { [BETWEEN]: content(BETWEEN) });

  const line = oneLineWith(errors(root, 'main', TEMPLATE_REF), BETWEEN);
  expect(line).toContain(NEWEST);
});

// AC-5 ---------------------------------------------------------------------------------------------------------------

// Design choice: every case combines one valid new migration (LATER) with exactly one violation; a file without a
// version in its name does not count for the order rule and yields no extra report.
test.each([
  [
    'a changed migration',
    (root: string) => {
      write(root, BASE, 'create table a (id int);\n');
    },
    [`db/migrations/${BASE}: changed`],
  ],
  [
    'a deleted migration',
    (root: string) => {
      rmSync(path.join(root, 'db/migrations', BASE));
    },
    [`db/migrations/${BASE}: deleted`],
  ],
  [
    'a wrong name',
    (root: string) => {
      add(root, ['notes.sql']);
    },
    ['db/migrations/notes.sql: name is not <14 digits>_<name>.sql (dbmate new <name>)'],
  ],
  [
    'a duplicate version',
    (root: string) => {
      add(root, ['20261013000000_one.sql', '20261013000000_two.sql']);
    },
    ['version 20261013000000 occurs more than once'],
  ],
])('template-update/AC-5: the existing rule stays beside the new one: %s', (_, update, expected) => {
  const root = workRepo(true);
  add(root, [LATER]);
  update(root);

  expect(errors(root, 'main', TEMPLATE_REF).map((line) => line.split(';')[0])).toStrictEqual(expected);
});

test('template-update/AC-5: without a readable origin/main the check still fails with the same message', () => {
  const root = workRepo(true);
  add(root, [LATER]);

  expect(errors(root, 'origin/main', TEMPLATE_REF)).toStrictEqual([
    'origin/main cannot be read; fetch it (git fetch origin main) or use fetch-depth: 0 in CI',
  ]);
});

// AC-8 ---------------------------------------------------------------------------------------------------------------

// Design choice: if HEAD is on the base, then "existing" is the first parent of HEAD and "added" the difference between
// that parent and HEAD. The fixtures use the template (no exception, no template ref needed); the report is one line
// with the name and the pointer to a new migration.
test('template-update/AC-8: on main a merge that added an older migration is red with name and new migration', () => {
  const root = repo(false);
  mergeSideBranch(root, [BETWEEN]);

  const line = oneLineWith(errors(root, 'main', TEMPLATE_REF), BETWEEN);
  expect(line).toMatch(/new migration/i);
});

test('template-update/AC-8: on main a merge that added a later migration is green', () => {
  const root = repo(false);
  mergeSideBranch(root, [LATER]);

  expect(errors(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});

test('template-update/AC-8: on main a merge that added no migration is green', () => {
  const root = repo(false);
  mergeSideBranch(root, []);

  expect(errors(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});

// Design choice: on main the exception of AC-3 applies too (app, equal content in the template ref); the template ref
// is set here after the merge is on main, and so holds the migration with the content of the merge (equal) or with
// other content.
test('template-update/AC-8: in an app a merge with an older migration with the same content in the template ref is green', () => {
  const root = repo(true);
  mergeSideBranch(root, [BETWEEN]);
  putTemplate(root, { [BETWEEN]: content(BETWEEN) }, 'main');

  expect(errors(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});

test('template-update/AC-8: in an app a merge with an older migration with other content in the template ref is red with the name', () => {
  const root = repo(true);
  mergeSideBranch(root, [BETWEEN]);
  putTemplate(root, { [BETWEEN]: 'create table other ();\n' }, 'main');

  expect(oneLineWith(errors(root, 'main', TEMPLATE_REF), BETWEEN)).toMatch(/new migration/i);
});

// Design choice: every commit on main is compared with its first parent, also a plain commit (no merge).
test('template-update/AC-8: in the template a plain commit on main with an older migration is red with the name', () => {
  const root = repo(false);
  add(root, [BETWEEN]);

  expect(oneLineWith(errors(root, 'main', TEMPLATE_REF), BETWEEN)).toMatch(/new migration/i);
});

test('template-update/AC-8: a first commit without a parent is green', () => {
  const root = repo(false);

  expect(errors(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});

// A fresh branch ------------------------------------------------------------------------------------------------------

// CHANGED (gate-basis/AC-7, template-update/AC-8): "on main" follows the table of gate-basis: a clean worktree with
// HEAD on the base compares with the first parent, a tracked change (worktree or index) compares with HEAD. Without
// that row a fresh branch with local work would be compared with the previous merge, and a fixture with one commit with
// nothing.
// Tracked change: not "on main" (spec gate-basis, Ontwerp), so the fix is renaming, not a new migration.
test('template-update/AC-8: a fresh branch without its own commit with a staged older migration is red with name and renaming', () => {
  const root = workRepo(false);
  write(root, BETWEEN, content(BETWEEN));
  git(root, 'add', '-A');

  expect(oneLineWith(errors(root, 'main', TEMPLATE_REF), BETWEEN)).toMatch(/new timestamp/i);
});

test('template-update/AC-8: a fresh branch without its own commit with a changed existing migration is red with changed', () => {
  const root = workRepo(true);
  write(root, BASE, 'create table a (id int);\n');

  expect(errors(root, 'main', TEMPLATE_REF).map((line) => line.split(';')[0])).toStrictEqual([
    `db/migrations/${BASE}: changed`,
  ]);
});

test('template-update/AC-8: a fresh branch without a change and without its own commit is green (the last main commit against its parent)', () => {
  const root = workRepo(true);

  expect(errors(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});
