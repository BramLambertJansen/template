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
