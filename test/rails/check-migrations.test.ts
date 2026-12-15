import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { migratieFouten, migratieRegels } from '../../scripts/kit/check-migrations.mjs';

// check:migrations (framework §10): proves that the check fails on a changed, deleted or renamed migration, on a wrong
// name and on a duplicate version number, and that a new migration or a branch that is behind main is green.
const EERSTE = '20261009000000_baseline.sql';
const TWEEDE = '20261010120000_notes.sql';

function git(root: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd: root,
    stdio: 'ignore',
  });
}

function migratie(root: string, naam: string, sql: string): void {
  writeFileSync(path.join(root, 'db/migrations', naam), sql);
}

// A repo with one migration on main, and a branch `werk` that branches off from it.
function repo(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-migrations-'));
  mkdirSync(path.join(root, 'db/migrations'), { recursive: true });
  git(root, 'init', '-q', '-b', 'main');
  migratie(root, EERSTE, 'create table a ();\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'baseline');
  git(root, 'switch', '-q', '-c', 'work');
  return root;
}

test('a new migration is green', () => {
  const root = repo();
  migratie(root, TWEEDE, 'create table b ();\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'notes');

  expect(migratieFouten(root, 'main')).toStrictEqual([]);
});

test('a branch that is behind main is green (compares with the branch point)', () => {
  const root = repo();
  git(root, 'switch', '-q', 'main');
  migratie(root, TWEEDE, 'create table b ();\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'notes on main');
  git(root, 'switch', '-q', 'work');

  expect(migratieFouten(root, 'main')).toStrictEqual([]);
});

test.each([
  [
    'changed',
    (root: string) => {
      migratie(root, EERSTE, 'create table a (id int);\n');
    },
    `db/migrations/${EERSTE}: changed`,
  ],
  [
    'deleted',
    (root: string) => {
      rmSync(path.join(root, 'db/migrations', EERSTE));
    },
    `db/migrations/${EERSTE}: deleted`,
  ],
  [
    'renamed',
    (root: string) => {
      renameSync(path.join(root, 'db/migrations', EERSTE), path.join(root, 'db/migrations', TWEEDE));
    },
    `db/migrations/${EERSTE}: deleted`,
  ],
])('a committed migration %s (also not committed yet) fails', (_, wijzig, fout) => {
  const root = repo();
  wijzig(root);

  expect(migratieFouten(root, 'main').map((regel) => regel.split(';')[0])).toStrictEqual([fout]);
});

test('without a readable base the check fails', () => {
  expect(migratieFouten(repo(), 'origin/main')).toStrictEqual([
    'origin/main cannot be read; fetch it (git fetch origin main) or use fetch-depth: 0 in CI',
  ]);
});

test('a wrong name and a duplicate version number fail', () => {
  expect(migratieRegels([], [EERSTE, '20261009000000_duplicate.sql', 'notes.sql', 'README.md'])).toStrictEqual([
    'db/migrations/notes.sql: name is not <14 digits>_<name>.sql (dbmate new <name>)',
    'version 20261009000000 occurs more than once',
  ]);
});
