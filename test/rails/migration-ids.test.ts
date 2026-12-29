import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { ROOT } from './template-repo-kit';

const MIGRATIONS = 'db/migrations';
const BASE = `${MIGRATIONS}/20261010000000_base.sql`;
const ADDED = `${MIGRATIONS}/20261011000000_added.sql`;
const LATER = `${MIGRATIONS}/20261012000000_later.sql`;
const APP_IDS = 'db/ids.json';
const KIT_IDS = 'scripts/db/kit-ids.json';
const UP = '-- migrate:up\n';
const TABLE = `${UP}create table public.widgets (\n  id uuid primary key default public.references()\n);\n`;
const BRAND = '{"brands":{"public.widgets.id":"WidgetId"}}';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(root: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function write(root: string, file: string, contents: string): void {
  const target = path.join(root, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, contents);
}

function commit(root: string, files: Record<string, string>, message: string): void {
  for (const [file, contents] of Object.entries(files)) write(root, file, contents);
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', message);
}

function repo(added: Record<string, string>, main: Record<string, string> = { [BASE]: `${UP}select 1;\n` }): string {
  const root = mkdtempSync(path.join(tmpdir(), 'migration-ids-'));
  dirs.push(root);
  git(root, 'init', '-qb', 'main');
  commit(root, main, 'Baseline');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(root, 'switch', '-qc', 'work');
  commit(root, added, 'Add migrations');
  return root;
}

function check(root: string) {
  const { status, stdout, stderr, error } = spawnSync(
    process.execPath,
    [path.join(ROOT, 'scripts/kit/check-migrations.mjs')],
    {
      cwd: root,
      encoding: 'utf8',
      timeout: 60_000,
    },
  );
  if (error !== undefined) throw error;
  return { status, stdout, stderr };
}

function expectGreen(root: string): void {
  const { status, stdout, stderr } = check(root);
  expect(stderr).toBe('');
  expect(status).toBe(0);
  expect(stdout).toContain('✓ check:migrations');
}

test('an added table with a uuid id and no row in either id file turns check:migrations red with file, line and key', () => {
  const { status, stderr } = check(repo({ [ADDED]: TABLE }));
  expect(status).toBe(1);
  expect(stderr).toContain('db/migrations/20261011000000_added.sql:3:');
  expect(stderr).toContain('"public.widgets.id": "NaamId"');
  expect(stderr).toContain('db/ids.json');
  expect(stderr).toMatch(/null.*reason.*PR/i);

  const kitFile = `${MIGRATIONS}/20261011000060_kit.sql`;
  const kit = check(
    repo(
      { [kitFile]: `${UP}create table public.kit_widgets (id uuid);\n` },
      {
        [BASE]: `${UP}select 1;\n`,
        '.claude/gates.json': '{"maintenance":{"repository":"main/real"}}',
      },
    ),
  );
  expect(kit.status).toBe(1);
  expect(kit.stderr).toContain('db/migrations/20261011000060_kit.sql:2:');
  expect(kit.stderr).toContain('"public.kit_widgets.id": "NaamId"');
  expect(kit.stderr).toContain('scripts/db/kit-ids.json');
});

test('a row in db/ids.json, a row in scripts/db/kit-ids.json and a null row each make it green', () => {
  expectGreen(repo({ [ADDED]: TABLE, [APP_IDS]: BRAND }));
  expectGreen(repo({ [ADDED]: TABLE, [KIT_IDS]: BRAND }));
  expectGreen(repo({ [ADDED]: TABLE, [APP_IDS]: '{"brands":{"public.widgets.id":null}}' }));
});

test('a table without a schema counts as public', () => {
  const root = repo(
    { [ADDED]: `${UP}create unlogged table if not exists "Widgets" ("id" pg_catalog.uuid primary key);\n` },
    { [`${MIGRATIONS}/.gitkeep`]: '' },
  );
  const { status, stderr } = check(root);
  expect(status).toBe(1);
  expect(stderr).toContain('public.Widgets.id');
  write(root, APP_IDS, '{"brands":{"public.Widgets.id":"WidgetId"}}');
  expectGreen(root);
});

test('an id that references another table, an id of another type and a temporary table are not reported', () => {
  const sql = `${UP}create table public.linked (id uuid references public.parent(id));
create table public.linked_with_constraint (
  id uuid,
  constraint parent_key foreign key (id) references public.parent(id)
);
create table public.numeric_key (id bigint);
create table public.array_key (id uuid[]);
create global temporary table scratch (id uuid);
create temp table other_scratch (id uuid);
create table public.other_id (owner_id uuid);
`;
  expectGreen(repo({ [ADDED]: sql }));
});

test('a migration that was already on main is not reported', () => {
  expectGreen(repo({ [ADDED]: `${UP}select 2;\n` }, { [BASE]: TABLE }));
});

test('a table that a later added migration drops or renames is judged by its last name', () => {
  const root = repo({
    [ADDED]: `${TABLE}create table public.obsolete (id uuid);
create table public.other_obsolete (id uuid);
`,
    [LATER]: `${UP}-- unsafe-ok(drop-or-rename): These unreleased tables contain no rows.
drop table if exists public.obsolete, public.other_obsolete;
-- unsafe-ok(drop-or-rename): This unreleased table has no callers.
alter table if exists only public.widgets rename to renamed_widgets;
`,
    [APP_IDS]: BRAND,
  });
  const { status, stderr } = check(root);
  expect(status).toBe(1);
  expect(stderr).toContain('public.renamed_widgets.id');
  expect(stderr).not.toContain('public.widgets.id');
  expect(stderr).not.toContain('public.obsolete.id');
  expect(stderr).not.toContain('public.other_obsolete.id');
  write(root, APP_IDS, '{"brands":{"public.renamed_widgets.id":"WidgetId"}}');
  expectGreen(root);
});

test('a broken id file is an error and not green', () => {
  const root = repo({ [ADDED]: TABLE, [APP_IDS]: BRAND });
  write(root, KIT_IDS, '{');
  let result = check(root);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(KIT_IDS);

  write(root, KIT_IDS, '{"brands":[]}');
  result = check(root);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(KIT_IDS);

  write(root, KIT_IDS, BRAND);
  write(root, APP_IDS, '{"brands":{"public.widgets.id":false}}');
  result = check(root);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(APP_IDS);

  const unreadable = repo({ [APP_IDS]: BRAND });
  mkdirSync(path.join(unreadable, KIT_IDS), { recursive: true });
  result = check(unreadable);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(KIT_IDS);
});

test('text in a comment or a string that looks like a table is not reported', () => {
  const sql = `${UP}-- create table public.line_comment (id uuid);
/* create table public.block_comment (id uuid); */
select 'create table public.string_example (id uuid);';
select $$create table public.dollar_string (id uuid);$$;
`;
  expectGreen(repo({ [ADDED]: sql }));

  const { status, stderr } = check(repo({ [ADDED]: `${TABLE}select 'unterminated;\n` }));
  expect(status).toBe(1);
  expect(stderr).toContain('db/migrations/20261011000000_added.sql:5:');
  expect(stderr).not.toContain('public.widgets.id');
});

const PROFILES = 'create table public.profiles (id uuid primary key);\n';
const FOREIGN_KEY = 'foreign key (id) references public.parent (id)';
const RELEASED = '-- unsafe-ok(drop-or-rename): This unreleased table has no callers.\n';

/** Red on exactly these keys: the finding is there, and nothing else is. */
function expectMissing(added: Record<string, string>, ...keys: string[]): void {
  const { status, stderr } = check(repo(added));
  expect([...stderr.matchAll(/missing brand entry for (\S+)\./g)].map(([, key]) => key)).toStrictEqual(keys);
  expect(stderr.trimEnd().split('\n')).toHaveLength(keys.length + 1);
  expect(status).toBe(1);
}

test('an id that gets its foreign key from a later alter table is not reported, in the same and in a later added migration', () => {
  expectMissing({ [ADDED]: `${UP}${PROFILES}` }, 'public.profiles.id');
  const named = `alter table public.profiles add constraint profiles_id_fkey ${FOREIGN_KEY};\n`;
  expectGreen(repo({ [ADDED]: `${UP}${PROFILES}${named}` }));
  expectGreen(repo({ [ADDED]: `${UP}${PROFILES}`, [LATER]: `${UP}${named.replace(';', ' not valid;')}` }));
  const together = `alter table public.profiles add column note text, add ${FOREIGN_KEY};\n`;
  expectGreen(repo({ [ADDED]: `${UP}${PROFILES}${together}` }));
});

test.each([
  'drop column id',
  'drop id',
  'drop column if exists id',
  'add column note text, drop column id',
  'rename column id to profile_id',
  'rename id to profile_id',
])('an id column that a later alter table drops or renames is not reported: %s', (action) => {
  expectGreen(repo({ [ADDED]: `${UP}${PROFILES}alter table public.profiles ${action};\n` }));
});

test('a table that moves to another schema is not reported under its old name', () => {
  expectGreen(repo({ [ADDED]: `${UP}${PROFILES}alter table public.profiles set schema app;\n` }));
});

test('a table with a new name that cannot be read is not reported under its old name', () => {
  expectGreen(repo({ [ADDED]: `${UP}${PROFILES}alter table public.profiles rename to U&"d\\0061ta";\n` }));
});

test('a table outside public and app is not reported', () => {
  const sql = `${UP}create table better_auth.passkey (id uuid);\ncreate table app.jobs (id uuid);\n`;
  expectMissing({ [ADDED]: sql }, 'app.jobs.id');
});

test.each(['set local search_path = app', 'set "Search_Path" to app', "set schema 'app'"])(
  'a table without a schema is not reported after the migration changes search_path: %s',
  (change) => {
    const sql = `${UP}create table first_one (id uuid);\n${change};\ncreate table unknown_place (id uuid);\ncreate table public.named (id uuid);\n`;
    expectMissing({ [ADDED]: sql }, 'public.first_one.id', 'public.named.id');
    // The next migration starts with the path of the database again.
    const later = { [ADDED]: `${UP}${change};\n`, [LATER]: `${UP}create table next_one (id uuid);\n` };
    expectMissing(later, 'public.next_one.id');
  },
);

test.each([
  'set local search_path = better_auth;\nreset search_path',
  'set local search_path = better_auth;\nreset all',
  'set constraints all deferred',
  "set local lock_timeout = '5s'",
  'reset lock_timeout',
])(
  'a table without a schema counts as public again after a reset, and after a setting that is not the path: %s',
  (change) => {
    const sql = `${UP}${change};\ncreate table widgets (id uuid);\n`;
    expectMissing({ [ADDED]: sql }, 'public.widgets.id');
  },
);

test.each(['reset lock_timeout', 'grant all on public.parent to app_user'])(
  'a statement that does not reset the path does not bring it back: %s',
  (statement) => {
    const sql = `${UP}set local search_path = better_auth;\n${statement};\ncreate table widgets (id uuid);\n`;
    expectGreen(repo({ [ADDED]: sql }));
  },
);

test.each([
  `alter table profiles add ${FOREIGN_KEY} not valid`,
  `${RELEASED}drop table profiles`,
  `${RELEASED}alter table profiles rename to other_profiles`,
])('after a change of search_path a name without a schema can be any tracked table: %s', (change) => {
  const sql = `${UP}${PROFILES}set local search_path = public;\n${change};\n`;
  expectGreen(repo({ [ADDED]: sql }));
  expectGreen(repo({ [ADDED]: sql.replace('public.profiles', 'app.profiles') }));
  expectMissing({ [ADDED]: sql.replace('public.profiles', 'public.accounts') }, 'public.accounts.id');
});

test.each([
  'add column id_note text',
  'add constraint named_id check (id is not null)',
  'add column owner_id uuid, add foreign key (owner_id) references public.parent (id)',
  'drop constraint if exists id',
  'rename constraint id to other',
  'rename column note to id_note',
  'set (fillfactor = 70)',
])('an alter table that does something else leaves the finding in place: %s', (action) => {
  const sql = `${UP}${PROFILES}alter table public.profiles ${action};\n`;
  const { status, stderr } = check(repo({ [ADDED]: sql }));
  expect(status).toBe(1);
  expect(stderr).toContain('missing brand entry for public.profiles.id.');
});

test('an alter table on another table leaves the finding in place', () => {
  const sql = `${UP}${PROFILES}alter table app.profiles add ${FOREIGN_KEY} not valid;\n`;
  expectMissing({ [ADDED]: sql }, 'public.profiles.id');
});
