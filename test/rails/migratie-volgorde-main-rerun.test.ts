import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { migratieFouten } from '../../scripts/kit/check-migrations.mjs';
import { volgordeHernoemingen } from '../../scripts/kit/migratie-volgorde.mjs';

// Lesson #809: on a rerun of an older push on main, HEAD is on that older commit while the fetched base
// (origin/main) is already further. The selection of added migrations must be stable for the same main push event.
// Fixture repos with git, no mocks; the shape follows migratie-volgorde.test.ts and check-migrations-volgorde.test.ts.
const BASIS = '20261009000000_baseline.sql';
const NOTES = '20261010120000_notes.sql';
const TUSSEN = '20261009120000_between.sql';
const LATER = '20261011000000_later.sql';
const TEMPLATE_REF = 'refs/remotes/template/main';
const GATES_TEMPLATE = '{ "onderhoud": { "repository": "example/template" } }\n';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(root: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd: root,
    stdio: 'ignore',
  });
}

function inhoud(naam: string): string {
  return `-- ${naam}\ncreate table t_${naam.slice(0, 14)} ();\n`;
}

function commitMigratie(root: string, naam: string): void {
  writeFileSync(path.join(root, 'db/migrations', naam), inhoud(naam));
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', `add ${naam}`);
}

function leegeCommit(root: string): void {
  git(root, 'commit', '-q', '--allow-empty', '-m', 'empty');
}

// Template repo (gates.json with onderhoud.repository) on `main` with the existing migrations in one first commit.
function repo(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'migratie-volgorde-rerun-'));
  dirs.push(root);
  mkdirSync(path.join(root, 'db/migrations'), { recursive: true });
  mkdirSync(path.join(root, '.claude'), { recursive: true });
  writeFileSync(path.join(root, '.claude/gates.json'), GATES_TEMPLATE);
  writeFileSync(path.join(root, 'db/migrations/.gitkeep'), '');
  git(root, 'init', '-q', '-b', 'main');
  for (const naam of [BASIS, NOTES]) writeFileSync(path.join(root, 'db/migrations', naam), inhoud(naam));
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'baseline');
  return root;
}

// Main with an older migration (second commit) and an empty third commit; `main` points to the third.
// The rerun scenario checks out the second commit (detached), the reference scenario leaves HEAD on the base.
function mainMetOudereMigratie(): string {
  const root = repo();
  commitMigratie(root, TUSSEN);
  leegeCommit(root);
  return root;
}

function naarTweedeCommit(root: string): void {
  git(root, 'checkout', '-q', '--detach', 'main~1');
}

test('lesson #809: volgordeHernoemingen gives the same rename on a rerun (HEAD older than base) as with base == HEAD', () => {
  const referentieRoot = mainMetOudereMigratie();
  naarTweedeCommit(referentieRoot);
  git(referentieRoot, 'update-ref', 'refs/heads/base-equal', 'HEAD');
  const verwacht = volgordeHernoemingen(referentieRoot, 'base-equal');
  expect(verwacht).toHaveLength(1);

  const rerunRoot = mainMetOudereMigratie();
  naarTweedeCommit(rerunRoot);

  expect(volgordeHernoemingen(rerunRoot, 'main')).toStrictEqual(verwacht);
});

test('lesson #809: migratieFouten gives the same order error on a rerun (HEAD older than base) as with base == HEAD', () => {
  const referentieRoot = mainMetOudereMigratie();
  naarTweedeCommit(referentieRoot);
  git(referentieRoot, 'update-ref', 'refs/heads/base-equal', 'HEAD');
  const verwacht = migratieFouten(referentieRoot, 'base-equal', TEMPLATE_REF);
  expect(verwacht).toHaveLength(1);
  expect(verwacht[0]).toContain('renaming is no longer possible on main');

  const rerunRoot = mainMetOudereMigratie();
  naarTweedeCommit(rerunRoot);

  expect(migratieFouten(rerunRoot, 'main', TEMPLATE_REF)).toStrictEqual(verwacht);
});

test('lesson #809: a PR branch with a later migration, while main has moved ahead, gives no rename and no error', () => {
  const root = repo();
  git(root, 'switch', '-q', '-c', 'work');
  commitMigratie(root, LATER);
  git(root, 'switch', '-q', 'main');
  leegeCommit(root);
  git(root, 'switch', '-q', 'work');

  expect(volgordeHernoemingen(root, 'main')).toStrictEqual([]);
  expect(migratieFouten(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});

test('lesson #809: a PR branch with its own older migration, while main has moved ahead, gives the PR message, not the main message', () => {
  const root = repo();
  git(root, 'switch', '-q', '-c', 'work');
  commitMigratie(root, TUSSEN);
  git(root, 'switch', '-q', 'main');
  leegeCommit(root);
  git(root, 'switch', '-q', 'work');

  const fouten = migratieFouten(root, 'main', TEMPLATE_REF);

  expect(fouten).toHaveLength(1);
  expect(fouten[0]).toContain('rename the file');
  expect(fouten[0]).not.toContain('renaming is no longer possible on main');
  expect(volgordeHernoemingen(root, 'main')).toHaveLength(1);
});

// Owner decision 2026-11-24 (spec template-update, AC-8): a branch without its own commits that is only behind main
// counts as main and gets the same verdict as main about that commit.
test('template-update/AC-8: lesson #809: a branch without its own commits behind main gets the verdict of main about that commit', () => {
  const referentieRoot = mainMetOudereMigratie();
  naarTweedeCommit(referentieRoot);
  git(referentieRoot, 'update-ref', 'refs/heads/base-equal', 'HEAD');
  const verwacht = migratieFouten(referentieRoot, 'base-equal', TEMPLATE_REF);
  expect(verwacht).toHaveLength(1);

  const root = mainMetOudereMigratie();
  git(root, 'switch', '-q', '-c', 'behind', 'main~1');

  expect(migratieFouten(root, 'main', TEMPLATE_REF)).toStrictEqual(verwacht);
  expect(volgordeHernoemingen(root, 'main')).toHaveLength(1);
});

test('template-update/AC-8: lesson #809: a first commit without a parent stays green when the base is ahead', () => {
  const root = repo();
  leegeCommit(root);
  git(root, 'checkout', '-q', '--detach', 'main~1');

  expect(migratieFouten(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
  expect(volgordeHernoemingen(root, 'main')).toStrictEqual([]);
});
