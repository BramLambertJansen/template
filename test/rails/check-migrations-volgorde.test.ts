import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { migratieFouten } from '../../scripts/kit/check-migrations.mjs';

// template-update PR 1 (docs/template/specs/template-update.md): `check:migrations` refuses an added migration that is
// not later than all migrations at the branch point, with an exception for an unchanged template migration in an app,
// and on main checks the last merge against the first parent afterwards. Fixture repos, no mocks.
const fouten = migratieFouten;

const BASIS = '20261009000000_baseline.sql';
const NOTES = '20261010120000_notes.sql';
const NIEUWSTE = '20261010120000';
const VROEG = '20261008000000_vroeg.sql';
const TUSSEN = '20261009120000_tussen.sql';
const LATER = '20261011000000_later.sql';
const LATER2 = '20261012000000_later2.sql';
const TEMPLATE_REF = 'refs/remotes/template/main';
const GATES_APP = '{ "paden": {} }\n';
const GATES_TEMPLATE = '{ "onderhoud": { "repository": "voorbeeld/template" } }\n';

function git(root: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd: root,
    stdio: 'ignore',
  });
}

function inhoud(naam: string): string {
  return `-- ${naam}\ncreate table t_${naam.slice(0, 14)} ();\n`;
}

function schrijf(root: string, naam: string, sql: string): void {
  writeFileSync(path.join(root, 'db/migrations', naam), sql);
}

// A repo on `main` with the given migrations in one first commit; `app` decides whether `onderhoud.repository` is
// missing.
function repo(app: boolean, bestaand: readonly string[] = [BASIS, NOTES]): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-migrations-volgorde-'));
  mkdirSync(path.join(root, 'db/migrations'), { recursive: true });
  mkdirSync(path.join(root, '.claude'), { recursive: true });
  writeFileSync(path.join(root, '.claude/gates.json'), app ? GATES_APP : GATES_TEMPLATE);
  writeFileSync(path.join(root, 'db/migrations/.gitkeep'), '');
  git(root, 'init', '-q', '-b', 'main');
  for (const naam of bestaand) schrijf(root, naam, inhoud(naam));
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'baseline');
  return root;
}

function werkRepo(app: boolean, bestaand?: readonly string[]): string {
  const root = repo(app, bestaand);
  git(root, 'switch', '-q', '-c', 'werk');
  return root;
}

// Every migration in a commit of its own, in the given order, on the current branch.
function voegToe(root: string, namen: readonly string[]): void {
  for (const naam of namen) {
    schrijf(root, naam, inhoud(naam));
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', `voeg ${naam} toe`);
  }
}

// The template ref (a second ref in the same repo) holds main plus the given files; then back on `terug`.
function zetTemplate(root: string, bestanden: Readonly<Record<string, string>>, terug = 'werk'): void {
  git(root, 'switch', '-q', '-c', 'sjabloon', 'main');
  for (const [naam, sql] of Object.entries(bestanden)) schrijf(root, naam, sql);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--allow-empty', '-m', 'template');
  git(root, 'update-ref', TEMPLATE_REF, 'HEAD');
  git(root, 'switch', '-q', terug);
}

// main moves on after `werk` branched off.
function mainVooruit(root: string, namen: readonly string[]): void {
  git(root, 'switch', '-q', 'main');
  voegToe(root, namen);
  git(root, 'switch', '-q', 'werk');
}

// On main: a side branch adds the migrations (or only another file) and is merged with a real merge commit.
function mergeZijtak(root: string, namen: readonly string[]): void {
  git(root, 'switch', '-q', '-c', 'zijtak');
  if (namen.length === 0) writeFileSync(path.join(root, 'notities.md'), 'tekst\n');
  for (const naam of namen) schrijf(root, naam, inhoud(naam));
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'zijtak');
  git(root, 'switch', '-q', 'main');
  git(root, 'merge', '-q', '--no-ff', '-m', 'merge zijtak', 'zijtak');
}

// The report names one line per migration: name, the newest existing version and the fix (renew the timestamp).
function eenRegelMet(uitkomst: readonly string[], naam: string): string {
  const regels = uitkomst.filter((regel) => regel.includes(naam));
  expect(regels).toHaveLength(1);
  return regels[0] ?? '';
}

// AC-1 ---------------------------------------------------------------------------------------------------------------

test('template-update/AC-1: een toegevoegde migratie later dan alle bestaande is groen', () => {
  const root = werkRepo(true);
  voegToe(root, [LATER]);

  expect(fouten(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});

// Design choice: "later" is strictly later than the newest version at the branch point; the report is one line per
// migration.
test.each([
  ['tussen bestaande versies', TUSSEN],
  ['eerder dan alle bestaande', VROEG],
])('template-update/AC-1: een toegevoegde migratie %s is rood met naam, nieuwste versie en tijdstempel', (_, naam) => {
  const root = werkRepo(false);
  voegToe(root, [naam]);

  const regel = eenRegelMet(fouten(root, 'main', TEMPLATE_REF), naam);
  expect(regel).toContain(NIEUWSTE);
  expect(regel).toMatch(/tijdstempel/i);
});

// Design choice: in an app with a readable template ref that does not have the file, the report is the same as in the
// template.
test('template-update/AC-1: ook in een app is een eigen oudere migratie rood met naam, nieuwste versie en tijdstempel', () => {
  const root = werkRepo(true);
  voegToe(root, [TUSSEN]);
  zetTemplate(root, {});

  const regel = eenRegelMet(fouten(root, 'main', TEMPLATE_REF), TUSSEN);
  expect(regel).toContain(NIEUWSTE);
  expect(regel).toMatch(/tijdstempel/i);
});

// Design choice: without migrations at the branch point every version is later.
test('template-update/AC-1: zonder migraties op het afsplitspunt is elke toegevoegde migratie groen', () => {
  const root = werkRepo(true, []);
  voegToe(root, [TUSSEN]);

  expect(fouten(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});

// Design choice: the comparison is with the branch point, not with the current main; a later migration that main gained
// does not count.
test('template-update/AC-1: een migratie die ouder is dan wat main erna kreeg, maar later dan het afsplitspunt, is groen', () => {
  const root = werkRepo(true);
  mainVooruit(root, [LATER2]);
  voegToe(root, [LATER]);

  expect(fouten(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});

// AC-2 ---------------------------------------------------------------------------------------------------------------

test.each([
  ['de eerste voor de tweede', [LATER, LATER2]],
  ['de tweede voor de eerste', [LATER2, LATER]],
])('template-update/AC-2: twee later toegevoegde migraties (%s) zijn groen', (_, namen) => {
  const root = werkRepo(true);
  voegToe(root, namen);

  expect(fouten(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});

// Design choice: the new rule reports nothing extra here; only the existing duplicate-version rule (exactly one
// report).
test('template-update/AC-2: twee toegevoegde migraties met dezelfde versie zijn rood door de dubbele-versieregel', () => {
  const root = werkRepo(true);
  voegToe(root, ['20261011000000_een.sql', '20261011000000_twee.sql']);

  expect(fouten(root, 'main', TEMPLATE_REF)).toStrictEqual(['versie 20261011000000 komt meer dan één keer voor']);
});

// AC-3 ---------------------------------------------------------------------------------------------------------------

// Design choice: the recognition is on file name plus equal content of the committed migration in the template ref.
test('template-update/AC-3: in een app is een oudere migratie met dezelfde inhoud in de template-ref groen', () => {
  const root = werkRepo(true);
  voegToe(root, [TUSSEN]);
  zetTemplate(root, { [TUSSEN]: inhoud(TUSSEN) });

  expect(fouten(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});

test('template-update/AC-3: in een app is een oudere migratie met andere inhoud in de template-ref rood met de naam', () => {
  const root = werkRepo(true);
  voegToe(root, [TUSSEN]);
  zetTemplate(root, { [TUSSEN]: 'create table anders ();\n' });

  const uitkomst = fouten(root, 'main', TEMPLATE_REF);
  expect(uitkomst.length).toBeGreaterThan(0);
  expect(eenRegelMet(uitkomst, TUSSEN)).toContain(NIEUWSTE);
});

// Design choice: the exception applies per migration; only what is not in the template is named.
test('template-update/AC-3: bij twee oudere migraties, waarvan één in de template, wordt alleen de andere genoemd', () => {
  const root = werkRepo(true);
  voegToe(root, [TUSSEN, VROEG]);
  zetTemplate(root, { [TUSSEN]: inhoud(TUSSEN) });

  const uitkomst = fouten(root, 'main', TEMPLATE_REF);
  expect(uitkomst.join('\n')).toContain(VROEG);
  expect(uitkomst.join('\n')).not.toContain(TUSSEN);
});

// Design choice: an unreadable template ref (here a ref that does not exist) is an error with the command
// `git fetch ...`.
test('template-update/AC-3: een oudere migratie terwijl de template-ref niet te lezen is, is rood met de reden en het commando', () => {
  const root = werkRepo(true);
  voegToe(root, [TUSSEN]);

  const uitkomst = fouten(root, 'main', TEMPLATE_REF);
  expect(uitkomst.length).toBeGreaterThan(0);
  expect(uitkomst.join('\n')).toMatch(/git fetch/);
});

// Design choice: without an older added migration the template ref is not read (and so not fetched either).
test('template-update/AC-3: zonder oudere toegevoegde migratie slaagt de check ook als de template-ref niet bestaat', () => {
  const root = werkRepo(true);
  voegToe(root, [LATER]);

  expect(fouten(root, 'main', 'refs/remotes/template/bestaat-niet')).toStrictEqual([]);
});

// AC-4 ---------------------------------------------------------------------------------------------------------------

// Design choice: the template recognises itself by `onderhoud.repository` in `.claude/gates.json` of the repo itself.
test('template-update/AC-4: in de template is een oudere migratie rood, ook als de template-ref hetzelfde bestand bevat', () => {
  const root = werkRepo(false);
  voegToe(root, [TUSSEN]);
  zetTemplate(root, { [TUSSEN]: inhoud(TUSSEN) });

  const regel = eenRegelMet(fouten(root, 'main', TEMPLATE_REF), TUSSEN);
  expect(regel).toContain(NIEUWSTE);
});

// AC-5 ---------------------------------------------------------------------------------------------------------------

// Design choice: every case combines one valid new migration (LATER) with exactly one violation; a file without a
// version in its name does not count for the order rule and yields no extra report.
test.each([
  [
    'een gewijzigde migratie',
    (root: string) => {
      schrijf(root, BASIS, 'create table a (id int);\n');
    },
    [`db/migrations/${BASIS}: gewijzigd`],
  ],
  [
    'een verwijderde migratie',
    (root: string) => {
      rmSync(path.join(root, 'db/migrations', BASIS));
    },
    [`db/migrations/${BASIS}: verwijderd`],
  ],
  [
    'een foute naam',
    (root: string) => {
      voegToe(root, ['notes.sql']);
    },
    ['db/migrations/notes.sql: naam is niet <14 cijfers>_<naam>.sql (dbmate new <naam>)'],
  ],
  [
    'een dubbele versie',
    (root: string) => {
      voegToe(root, ['20261013000000_een.sql', '20261013000000_twee.sql']);
    },
    ['versie 20261013000000 komt meer dan één keer voor'],
  ],
])('template-update/AC-5: de bestaande regel blijft naast de nieuwe: %s', (_, wijzig, verwacht) => {
  const root = werkRepo(true);
  voegToe(root, [LATER]);
  wijzig(root);

  expect(fouten(root, 'main', TEMPLATE_REF).map((regel) => regel.split(';')[0])).toStrictEqual(verwacht);
});

test('template-update/AC-5: zonder leesbare origin/main faalt de check nog steeds met dezelfde melding', () => {
  const root = werkRepo(true);
  voegToe(root, [LATER]);

  expect(fouten(root, 'origin/main', TEMPLATE_REF)).toStrictEqual([
    'origin/main is niet te lezen; haal hem op (git fetch origin main) of gebruik in CI fetch-depth: 0',
  ]);
});

// AC-8 ---------------------------------------------------------------------------------------------------------------

// Design choice: if HEAD is on the base, then "existing" is the first parent of HEAD and "added" the difference between
// that parent and HEAD. The fixtures use the template (no exception, no template ref needed); the report is one line
// with the name and the pointer to a new migration.
test('template-update/AC-8: op main is een merge die een oudere migratie toevoegde rood met naam en nieuwe migratie', () => {
  const root = repo(false);
  mergeZijtak(root, [TUSSEN]);

  const regel = eenRegelMet(fouten(root, 'main', TEMPLATE_REF), TUSSEN);
  expect(regel).toMatch(/nieuwe migratie/i);
});

test('template-update/AC-8: op main is een merge die een latere migratie toevoegde groen', () => {
  const root = repo(false);
  mergeZijtak(root, [LATER]);

  expect(fouten(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});

test('template-update/AC-8: op main is een merge die geen migratie toevoegde groen', () => {
  const root = repo(false);
  mergeZijtak(root, []);

  expect(fouten(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});

// Design choice: on main the exception of AC-3 applies too (app, equal content in the template ref); the template ref
// is set here after the merge is on main, and so holds the migration with the content of the merge (equal) or with
// other content.
test('template-update/AC-8: in een app is een merge met een oudere migratie met dezelfde inhoud in de template-ref groen', () => {
  const root = repo(true);
  mergeZijtak(root, [TUSSEN]);
  zetTemplate(root, { [TUSSEN]: inhoud(TUSSEN) }, 'main');

  expect(fouten(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});

test('template-update/AC-8: in een app is een merge met een oudere migratie met andere inhoud in de template-ref rood met de naam', () => {
  const root = repo(true);
  mergeZijtak(root, [TUSSEN]);
  zetTemplate(root, { [TUSSEN]: 'create table anders ();\n' }, 'main');

  expect(eenRegelMet(fouten(root, 'main', TEMPLATE_REF), TUSSEN)).toMatch(/nieuwe migratie/i);
});

// Design choice: every commit on main is compared with its first parent, also a plain commit (no merge).
test('template-update/AC-8: in de template is een gewone commit op main met een oudere migratie rood met de naam', () => {
  const root = repo(false);
  voegToe(root, [TUSSEN]);

  expect(eenRegelMet(fouten(root, 'main', TEMPLATE_REF), TUSSEN)).toMatch(/nieuwe migratie/i);
});

test('template-update/AC-8: een eerste commit zonder ouder is groen', () => {
  const root = repo(false);

  expect(fouten(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});

// A fresh branch ------------------------------------------------------------------------------------------------------

// CHANGED (gate-basis/AC-7, template-update/AC-8): "on main" follows the table of gate-basis: a clean worktree with
// HEAD on the base compares with the first parent, a tracked change (worktree or index) compares with HEAD. Without
// that row a fresh branch with local work would be compared with the previous merge, and a fixture with one commit with
// nothing.
// Tracked change: not "on main" (spec gate-basis, Ontwerp), so the fix is renaming, not a new migration.
test('template-update/AC-8: een verse branch zonder eigen commit met een gestagede oudere migratie is rood met naam en hernoemen', () => {
  const root = werkRepo(false);
  schrijf(root, TUSSEN, inhoud(TUSSEN));
  git(root, 'add', '-A');

  expect(eenRegelMet(fouten(root, 'main', TEMPLATE_REF), TUSSEN)).toMatch(/nieuw tijdstempel/i);
});

test('template-update/AC-8: een verse branch zonder eigen commit met een gewijzigde bestaande migratie is rood met gewijzigd', () => {
  const root = werkRepo(true);
  schrijf(root, BASIS, 'create table a (id int);\n');

  expect(fouten(root, 'main', TEMPLATE_REF).map((regel) => regel.split(';')[0])).toStrictEqual([
    `db/migrations/${BASIS}: gewijzigd`,
  ]);
});

test('template-update/AC-8: een verse branch zonder wijziging en zonder eigen commit is groen (de laatste main-commit tegen zijn ouder)', () => {
  const root = werkRepo(true);

  expect(fouten(root, 'main', TEMPLATE_REF)).toStrictEqual([]);
});
