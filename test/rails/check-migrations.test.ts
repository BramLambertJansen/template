import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { migrationErrors, migrationLines } from '../../scripts/kit/check-migrations.mjs';

// check:migrations (framework §10): proves that the check fails on a changed, deleted or renamed migration, on a wrong
// name and on a duplicate version number, and that a new migration or a branch that is behind main is green.
const FIRST = '20261009000000_baseline.sql';
const SECOND = '20261010120000_notes.sql';

function git(root: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd: root,
    stdio: 'ignore',
  });
}

function migration(root: string, name: string, sql: string): void {
  writeFileSync(path.join(root, 'db/migrations', name), sql);
}

// A repo with one migration on main, and a branch `work` that branches off from it.
function repo(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-migrations-'));
  mkdirSync(path.join(root, 'db/migrations'), { recursive: true });
  git(root, 'init', '-q', '-b', 'main');
  migration(root, FIRST, 'create table a ();\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'baseline');
  git(root, 'switch', '-q', '-c', 'work');
  return root;
}

test('a new migration is green', () => {
  const root = repo();
  migration(root, SECOND, 'create table b ();\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'notes');

  expect(migrationErrors(root, 'main')).toStrictEqual([]);
});

test('a branch that is behind main is green (compares with the branch point)', () => {
  const root = repo();
  git(root, 'switch', '-q', 'main');
  migration(root, SECOND, 'create table b ();\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'notes on main');
  git(root, 'switch', '-q', 'work');

  expect(migrationErrors(root, 'main')).toStrictEqual([]);
});

test.each([
  [
    'changed',
    (root: string) => {
      migration(root, FIRST, 'create table a (id int);\n');
    },
    `db/migrations/${FIRST}: changed`,
  ],
  [
    'deleted',
    (root: string) => {
      rmSync(path.join(root, 'db/migrations', FIRST));
    },
    `db/migrations/${FIRST}: deleted`,
  ],
  [
    'renamed',
    (root: string) => {
      renameSync(path.join(root, 'db/migrations', FIRST), path.join(root, 'db/migrations', SECOND));
    },
    `db/migrations/${FIRST}: deleted`,
  ],
])('a committed migration %s (also not committed yet) fails', (_, update, error) => {
  const root = repo();
  update(root);

  expect(migrationErrors(root, 'main').map((line) => line.split(';')[0])).toStrictEqual([error]);
});

test('without a readable base the check fails', () => {
  expect(migrationErrors(repo(), 'origin/main')).toStrictEqual([
    'origin/main cannot be read; fetch it (git fetch origin main) or use fetch-depth: 0 in CI',
  ]);
});

test('a wrong name and a duplicate version number fail', () => {
  expect(migrationLines([], [FIRST, '20261009000000_duplicate.sql', 'notes.sql', 'README.md'])).toStrictEqual([
    'db/migrations/notes.sql: name is not <14 digits>_<name>.sql (dbmate new <name>)',
    'version 20261009000000 occurs more than once',
  ]);
});
