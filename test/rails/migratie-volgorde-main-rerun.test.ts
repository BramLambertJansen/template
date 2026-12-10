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
const TUSSEN = '20261009120000_tussen.sql';
const LATER = '20261011000000_later.sql';
const TEMPLATE_REF = 'refs/remotes/template/main';
const GATES_TEMPLATE = '{ "onderhoud": { "repository": "voorbeeld/template" } }\n';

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
  git(root, 'commit', '-q', '-m', `voeg ${naam} toe`);
}

function leegeCommit(root: string): void {
  git(root, 'commit', '-q', '--allow-empty', '-m', 'leeg');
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

test('leerpunt #809: volgordeHernoemingen geeft bij een rerun (HEAD ouder dan base) dezelfde hernoeming als bij base == HEAD', () => {
  const referentieRoot = mainMetOudereMigratie();
  naarTweedeCommit(referentieRoot);
  git(referentieRoot, 'update-ref', 'refs/heads/basis-gelijk', 'HEAD');
  const verwacht = volgordeHernoemingen(referentieRoot, 'basis-gelijk');
  expect(verwacht).toHaveLength(1);

  const rerunRoot = mainMetOudereMigratie();
  naarTweedeCommit(rerunRoot);

  expect(volgordeHernoemingen(rerunRoot, 'main')).toStrictEqual(verwacht);
});

test('leerpunt #809: migratieFouten geeft bij een rerun (HEAD ouder dan base) dezelfde volgordefout als bij base == HEAD', () => {
  const referentieRoot = mainMetOudereMigratie();
  naarTweedeCommit(referentieRoot);
  git(referentieRoot, 'update-ref', 'refs/heads/basis-gelijk', 'HEAD');
  const verwacht = migratieFouten(referentieRoot, 'basis-gelijk', TEMPLATE_REF);
  expect(verwacht).toHaveLength(1);
  expect(verwacht[0]).toContain('renaming is no longer possible on main');

  const rerunRoot = mainMetOudereMigratie();
  naarTweedeCommit(rerunRoot);

  expect(migratieFouten(rerunRoot, 'main', TEMPLATE_REF)).toStrictEqual(verwacht);
});

test('leerpunt #809: een PR-branch met een latere migratie, terwijl main verder is, geeft geen hernoeming en geen fout', () => {
  const root = repo();
  git(root, 'switch', '-q', '-c', 'werk');
  commitMigratie(root, LATER);
  git(root, 'switch', '-q', 'main');
  leegeCommit(root);
  git(root, 'switch', '-q', 'werk');

  expect(volgordeHernoemingen(root, 'main')).toStrictEqual([]);
  expect(migratieFouten(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});

test('leerpunt #809: een PR-branch met een eigen oudere migratie, terwijl main verder is, geeft de PR-melding, niet de main-melding', () => {
  const root = repo();
  git(root, 'switch', '-q', '-c', 'werk');
  commitMigratie(root, TUSSEN);
  git(root, 'switch', '-q', 'main');
  leegeCommit(root);
  git(root, 'switch', '-q', 'werk');

  const fouten = migratieFouten(root, 'main', TEMPLATE_REF);

  expect(fouten).toHaveLength(1);
  expect(fouten[0]).toContain('rename the file');
  expect(fouten[0]).not.toContain('renaming is no longer possible on main');
  expect(volgordeHernoemingen(root, 'main')).toHaveLength(1);
});

// Owner decision 2026-11-24 (spec template-update, AC-8): a branch without its own commits that is only behind main
// counts as main and gets the same verdict as main about that commit.
test('template-update/AC-8: leerpunt #809: een branch zonder eigen commits achter main krijgt het oordeel van main over die commit', () => {
  const referentieRoot = mainMetOudereMigratie();
  naarTweedeCommit(referentieRoot);
  git(referentieRoot, 'update-ref', 'refs/heads/basis-gelijk', 'HEAD');
  const verwacht = migratieFouten(referentieRoot, 'basis-gelijk', TEMPLATE_REF);
  expect(verwacht).toHaveLength(1);

  const root = mainMetOudereMigratie();
  git(root, 'switch', '-q', '-c', 'achter', 'main~1');

  expect(migratieFouten(root, 'main', TEMPLATE_REF)).toStrictEqual(verwacht);
  expect(volgordeHernoemingen(root, 'main')).toHaveLength(1);
});

test('template-update/AC-8: leerpunt #809: een eerste commit zonder ouder blijft groen als de base verder staat', () => {
  const root = repo();
  leegeCommit(root);
  git(root, 'checkout', '-q', '--detach', 'main~1');

  expect(migratieFouten(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
  expect(volgordeHernoemingen(root, 'main')).toStrictEqual([]);
});
