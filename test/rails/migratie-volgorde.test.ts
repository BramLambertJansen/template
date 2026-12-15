import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';

// template-update PR 2, AC-7, level 1 (docs/template/specs/template-update.md): the helper script
// scripts/kit/migratie-volgorde.mjs says which added migrations are older than an existing one and under which new name
// they go into the second build of `check:snapshot`. Fixture repos, no mocks; the shape follows
// test/rails/check-migrations-volgorde.test.ts.
//
// Design choice (the developer follows it): the script exports `volgordeHernoemingen(root, base, templateRef)` with the
// same parameters as `migratieFouten` and returns a list `{ van, naar }`: file names without a directory
// (`<14 cijfers>_<naam>.sql`), not the paths. The CLI entry (`import.meta.main`) prints `<van> <naar>` per element, and
// nothing when the list is empty.
//
// Import form: the script does not exist yet. A static import makes the whole file and `tsc` fail on the import; so
// `hernoemingen()` loads the module only in the test, with a non-literal path (like test/rails/check-roadmap.test.ts),
// and validates the result with type guards instead of casts. If the module or the export is missing, every test fails
// on an assertion.
const REPO = path.resolve(import.meta.dirname, '../..');
const MODULE = ['../../scripts/kit', 'migratie-volgorde.mjs'].join('/');
const SCRIPT = path.join(REPO, 'scripts/kit/migratie-volgorde.mjs');

const BASIS = '20261009000000_baseline.sql';
const NOTES = '20261010120000_notes.sql';
const VROEG = '20261008000000_early.sql';
const TUSSEN = '20261009120000_between.sql';
const LATER = '20261011000000_later.sql';
const LATER2 = '20261012000000_later2.sql';
const TEMPLATE_REF = 'refs/remotes/template/main';
const GATES_APP = '{ "paden": {} }\n';
const GATES_TEMPLATE = '{ "onderhoud": { "repository": "example/template" } }\n';

interface Hernoeming {
  van: string;
  naar: string;
}

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function alsHernoeming(item: unknown): Hernoeming {
  if (
    typeof item === 'object' &&
    item !== null &&
    'van' in item &&
    typeof item.van === 'string' &&
    'naar' in item &&
    typeof item.naar === 'string'
  )
    return { van: item.van, naar: item.naar };
  throw new Error(`not a { van, naar }: ${JSON.stringify(item)}`);
}

async function hernoemingen(root: string, base: string, templateRef: string = TEMPLATE_REF): Promise<Hernoeming[]> {
  const geladen: unknown = await import(/* @vite-ignore */ MODULE).catch(() => undefined);
  expect(geladen, 'scripts/kit/migratie-volgorde.mjs exists').toBeTypeOf('object');
  const functie: unknown =
    typeof geladen === 'object' && geladen !== null ? Reflect.get(geladen, 'volgordeHernoemingen') : undefined;
  expect(functie, 'migratie-volgorde.mjs exports volgordeHernoemingen').toBeTypeOf('function');
  if (typeof functie !== 'function') return [];
  const lijst: unknown = Reflect.apply(functie, undefined, [root, base, templateRef]);
  expect(Array.isArray(lijst), 'volgordeHernoemingen returns a list').toBe(true);
  return Array.isArray(lijst) ? lijst.map(alsHernoeming) : [];
}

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

function versie(naam: string): number {
  return Number(naam.slice(0, 14));
}

function migratieNamen(root: string): string[] {
  return readdirSync(path.join(root, 'db/migrations')).toSorted();
}

function hoogsteVersie(root: string): number {
  return Math.max(
    ...migratieNamen(root)
      .filter((naam) => naam.endsWith('.sql'))
      .map(versie),
  );
}

// A repo on `main` with the given migrations in one first commit; `app` decides whether `onderhoud.repository` is
// missing.
function repo(app: boolean, bestaand: readonly string[] = [BASIS, NOTES]): string {
  const root = mkdtempSync(path.join(tmpdir(), 'migratie-volgorde-'));
  dirs.push(root);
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
  git(root, 'switch', '-q', '-c', 'work');
  return root;
}

// Each migration in its own commit, in the given order, on the current branch.
function voegToe(root: string, namen: readonly string[]): void {
  for (const naam of namen) {
    schrijf(root, naam, inhoud(naam));
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', `add ${naam}`);
  }
}

// The template ref (a second ref in the same repo) holds main plus the given files; then back on `terug`.
function zetTemplate(root: string, bestanden: Readonly<Record<string, string>>, terug = 'work'): void {
  git(root, 'switch', '-q', '-c', 'template', 'main');
  for (const [naam, sql] of Object.entries(bestanden)) schrijf(root, naam, sql);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--allow-empty', '-m', 'template');
  git(root, 'update-ref', TEMPLATE_REF, 'HEAD');
  git(root, 'switch', '-q', terug);
}

// On main: a side branch adds the migrations (or only another file) and is merged with a real merge commit.
function mergeZijtak(root: string, namen: readonly string[]): void {
  git(root, 'switch', '-q', '-c', 'side-branch');
  if (namen.length === 0) writeFileSync(path.join(root, 'notes.md'), 'text\n');
  for (const naam of namen) schrijf(root, naam, inhoud(naam));
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'side branch');
  git(root, 'switch', '-q', 'main');
  git(root, 'merge', '-q', '--no-ff', '-m', 'merge side-branch', 'side-branch');
}

// The rename of `naam`: exactly one, with a valid new name that differs only in the version and is later than all
// migrations in the worktree (existing and added).
function hernoemingVan(lijst: readonly Hernoeming[], naam: string, hoogste: number): Hernoeming {
  const gevonden = lijst.filter(({ van }) => van === naam);
  expect(gevonden).toHaveLength(1);
  const { van, naar } = gevonden[0] ?? { van: '', naar: '' };
  expect(naar).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);
  expect(naar.slice(15)).toBe(van.slice(15));
  expect(versie(naar)).toBeGreaterThan(hoogste);
  return { van, naar };
}

// No older added migration --------------------------------------------------------------------------------------------

test('template-update/AC-7: without an added migration there is nothing to rename', async () => {
  const root = werkRepo(true);

  expect(await hernoemingen(root, 'main')).toStrictEqual([]);
});

test('template-update/AC-7: only later added migrations are not renamed', async () => {
  const root = werkRepo(true);
  voegToe(root, [LATER, LATER2]);

  expect(await hernoemingen(root, 'main')).toStrictEqual([]);
});

// Design choice: without migrations at the fork point every version is later (as in `check:migrations`), so no rename.
test('template-update/AC-7: without migrations at the fork point there is nothing to rename', async () => {
  const root = werkRepo(false, []);
  voegToe(root, [TUSSEN]);

  expect(await hernoemingen(root, 'main')).toStrictEqual([]);
});

// Older added migrations ----------------------------------------------------------------------------------------------

test('template-update/AC-7: one older added migration gets a version later than all others and the same name after it', async () => {
  const root = werkRepo(false);
  voegToe(root, [TUSSEN]);

  const lijst = await hernoemingen(root, 'main');

  expect(lijst).toHaveLength(1);
  const { naar } = hernoemingVan(lijst, TUSSEN, hoogsteVersie(root));
  expect(naar.slice(0, 14)).not.toBe(TUSSEN.slice(0, 14));
});

// Design choice: "original mutual order" is the version order (as dbmate applies them), not the order of the
// commits: here TUSSEN was added first, but VROEG has the older version and so stays before TUSSEN.
test('template-update/AC-7: two older added migrations are both renamed, in their mutual order', async () => {
  const root = werkRepo(false);
  voegToe(root, [TUSSEN, VROEG]);

  const lijst = await hernoemingen(root, 'main');

  expect(lijst).toHaveLength(2);
  const vroeg = hernoemingVan(lijst, VROEG, hoogsteVersie(root));
  const tussen = hernoemingVan(lijst, TUSSEN, hoogsteVersie(root));
  expect(versie(vroeg.naar)).toBeLessThan(versie(tussen.naar));
});

// Production already has the existing migrations and then applies ALL new ones in version order. A later added
// migration can depend on an older added one (the template creates a table and changes it in a next migration), so both
// get a new name and the older stays before the later one.
test('template-update/AC-7: with an older and a later added migration both are renamed, the older before the later', async () => {
  const root = werkRepo(false);
  voegToe(root, [TUSSEN, LATER]);

  const lijst = await hernoemingen(root, 'main');

  expect(lijst).toHaveLength(2);
  const tussen = hernoemingVan(lijst, TUSSEN, hoogsteVersie(root));
  const later = hernoemingVan(lijst, LATER, hoogsteVersie(root));
  expect(versie(tussen.naar)).toBeLessThan(versie(later.naar));
});

// Design choice: the exception for a template migration in `check:migrations` lets this migration through; that is
// exactly why the order must be proven, so it is in the list. The template ref is not read for the selection.
test('template-update/AC-7: in an app an older migration that is unchanged in the template ref is in the list', async () => {
  const root = werkRepo(true);
  voegToe(root, [TUSSEN]);
  zetTemplate(root, { [TUSSEN]: inhoud(TUSSEN) });

  const lijst = await hernoemingen(root, 'main', TEMPLATE_REF);

  expect(lijst).toHaveLength(1);
  hernoemingVan(lijst, TUSSEN, hoogsteVersie(root));
});

test('template-update/AC-7: in an app with an unreadable template ref an older migration is in the list too', async () => {
  const root = werkRepo(true);
  voegToe(root, [TUSSEN]);

  const lijst = await hernoemingen(root, 'main', 'refs/remotes/template/does-not-exist');

  expect(lijst).toHaveLength(1);
  hernoemingVan(lijst, TUSSEN, hoogsteVersie(root));
});

// On main -------------------------------------------------------------------------------------------------------------

// Design choice: when HEAD is on the base, "existing" is the first parent of HEAD (as in `check:migrations`).
test('template-update/AC-7: on main a merge that added an older migration is to be renamed, compared with the first parent', async () => {
  const root = repo(false);
  mergeZijtak(root, [TUSSEN]);

  const lijst = await hernoemingen(root, 'main');

  expect(lijst).toHaveLength(1);
  hernoemingVan(lijst, TUSSEN, hoogsteVersie(root));
});

test.each([
  { geval: 'a later migration', namen: [LATER] },
  { geval: 'no migration', namen: [] },
])('template-update/AC-7: on main a merge with $geval is not to be renamed', async ({ namen }) => {
  const root = repo(false);
  mergeZijtak(root, namen);

  expect(await hernoemingen(root, 'main')).toStrictEqual([]);
});

test('template-update/AC-7: on main a first commit without a parent is not to be renamed', async () => {
  const root = repo(false);

  expect(await hernoemingen(root, 'main')).toStrictEqual([]);
});

// The worktree --------------------------------------------------------------------------------------------------------

test('template-update/AC-7: the worktree stays as it was: the files in db/migrations have the same names after the call', async () => {
  const root = werkRepo(false);
  voegToe(root, [TUSSEN, VROEG, LATER]);
  const voor = migratieNamen(root);

  const lijst = await hernoemingen(root, 'main');

  expect(lijst).toHaveLength(3);
  expect(migratieNamen(root)).toStrictEqual(voor);
  expect(execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' })).toBe('');
});

// The CLI entry -------------------------------------------------------------------------------------------------------

// Design choice: the CLI reads origin/main and the current directory (like `check:migrations`); the fixture sets
// origin/main to main.
function cli(root: string): { status: number | null; stdout: string; stderr: string } {
  git(root, 'update-ref', 'refs/remotes/origin/main', 'main');
  const result = spawnSync('node', [SCRIPT], { cwd: root, encoding: 'utf8', timeout: 20_000 });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

test('template-update/AC-7: the CLI prints, as soon as there is an older one, one line "<name> <new name>" per added migration', () => {
  const root = werkRepo(false);
  voegToe(root, [TUSSEN, VROEG, LATER]);

  const uitkomst = cli(root);

  expect(uitkomst.status).toBe(0);
  const regels = uitkomst.stdout.trimEnd().split('\n');
  expect(regels).toHaveLength(3);
  expect(regels.map((regel) => regel.split(' ')[0])).toStrictEqual([VROEG, TUSSEN, LATER]);
  for (const regel of regels) expect(regel).toMatch(/^\d{14}_[a-z0-9_]+\.sql \d{14}_[a-z0-9_]+\.sql$/);
});

test('template-update/AC-7: the CLI prints nothing when there is no older added migration', () => {
  const root = werkRepo(false);
  voegToe(root, [LATER]);

  const uitkomst = cli(root);

  expect(uitkomst.status).toBe(0);
  expect(uitkomst.stdout).toBe('');
});

// A fresh branch ------------------------------------------------------------------------------------------------------

// CHANGED (gate-basis/AC-7, template-update/AC-7): "on main" follows the table of gate-basis. A fresh branch without
// its own commit but with a tracked (here staged) change compares with HEAD (`opMain` false), so proposes a rename
// instead of "not to rename on main". AC text holds: AC-7 describes the rename itself.
test('template-update/AC-7: an uncommitted older migration on a fresh branch (HEAD on origin/main) is proposed for renaming', async () => {
  const root = werkRepo(false);
  git(root, 'update-ref', 'refs/remotes/origin/main', 'main');
  schrijf(root, TUSSEN, inhoud(TUSSEN));
  git(root, 'add', '-A');

  const lijst = await hernoemingen(root, 'main');

  expect(lijst).toHaveLength(1);
  hernoemingVan(lijst, TUSSEN, hoogsteVersie(root));
});
