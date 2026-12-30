import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import * as policies from '../../scripts/kit/check-policies.mjs';
import { checks, strict } from '../../scripts/kit/ratchet.mjs';

// Spec kit-app-parts, PR 2: the text checks on the app part of db/tests. Each case is a small fixture repo.
type Violation = { key: string; message: string };
type RowCheck = (root: string) => Violation[];

const isRowCheck = (value: unknown): value is RowCheck => typeof value === 'function';

// Read from the namespace, so a missing export fails an assert and not the import.
function rowViolations(root: string): Violation[] {
  const check: unknown = Reflect.get(policies, 'pgTapRowFileViolations');
  expect(check, 'check-policies.mjs exports pgTapRowFileViolations').toBeTypeOf('function');
  if (!isRowCheck(check)) throw new Error('pgTapRowFileViolations is no function');
  return check(root);
}

function repo(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-policies-app-'));
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return root;
}

const KIT_FILE = 'db/tests/kit/tables.psql';
const KIT_TABLES = `-- Kit tables.
create temp table kit_tables (table_name text primary key);
insert into kit_tables values
  ('app.audit_log'),
  ('public.files'),
  ('public.user_roles');
`;

const app = (name: string) => `db/tests/app/${name}.psql`;

/** The violations of a repo with the kit table list and one row file. */
const inRowFile = (name: string, text: string) =>
  rowViolations(repo({ [KIT_FILE]: KIT_TABLES, [app(name)]: `${text}\n` }));

/** At least one violation, and each one is about this file. */
function expectViolationIn(violations: Violation[], file: string): void {
  expect(violations).not.toStrictEqual([]);
  expect(violations.filter(({ key }) => !key.includes(file))).toStrictEqual([]);
}

const said = (violations: Violation[]) => violations.map(({ key, message }) => `${key} ${message}`).join('\n');

const pgtap = (plan: number, body: string) => `begin;
set search_path = tap, public;
select plan(${String(plan)});
${body}
select * from finish();
rollback;
`;

test('kit-app-parts/AC-28: .sql files in db/tests/app and below count for policies and are checked for form and plan', () => {
  const root = repo({
    'db/tests/app/own.sql': pgtap(1, "select ok(true, 'p_app: x');"),
    'db/tests/app/deep/er/own.sql': pgtap(1, "select ok(true, 'p_deep: x');"),
    'db/tests/app/no-form.sql': "select ok(true, 'x');\n",
    'db/tests/app/deep/wrong-plan.sql': pgtap(2, "select ok(true, 'x');"),
  });

  expect(policies.policiesWithoutTest(['p_app', 'p_deep', 'p_none'], policies.pgTapSources(root))).toStrictEqual([
    'p_none',
  ]);
  expect(policies.pgTapFormViolations(root).map(({ key }) => key)).toStrictEqual([
    'db/tests/app/no-form.sql: search_path',
  ]);
  expect(policies.pgTapPlanViolations(root).map(({ key }) => key)).toStrictEqual([
    'db/tests/app/deep/wrong-plan.sql: plan(2) but 1 assertions counted',
  ]);
});

const ROW = "('app.f()', 'intern', 'probe')";
const INSERT = `insert into app_catalogus values ${ROW}`;

test.each([
  ['a delete', 'delete from app_catalogus;'],
  ['a create', 'create temp table own (x integer);'],
  ['a select', 'select 1;'],
  ['an insert into a list without app_', `insert into catalogus values ${ROW};`],
  ['returning', `${INSERT} returning functie;`],
  ['on conflict', `${INSERT} on conflict do nothing;`],
  ['overriding system value', `insert into app_catalogus overriding system value values ${ROW};`],
  ['a backslash command at the start of a line', `\\set x 1\n${INSERT};`],
  ['\\gexec in the middle of a line', `${INSERT} \\gexec`],
  ['a backslash command after a statement', `${INSERT}; \\echo x`],
  ['\\gexec before a new line and a normal insert', `${INSERT} \\gexec\n${INSERT};`],
  // psql ends a `--` comment at a carriage return too.
  ['a delete behind a comment that ends at a carriage return', '-- only rows\rdelete from app_catalogus;'],
  ['a non-breaking space as separator', `insert\u00a0into app_catalogus values ${ROW};`],
])('kit-app-parts/AC-29: a row file with %s is a violation with its path', (_label, text) => {
  expectViolationIn(inRowFile('functions', text), app('functions'));
});

test('kit-app-parts/AC-29: comments, inserts and a backslash or select inside a quoted text pass', () => {
  const text = [
    '-- only rows here: \\d and select in a comment are fine',
    '/* delete from x; \\i y */',
    `insert into app_catalogus (functie, klasse, reden) values\n  ${ROW},\n  ('app.g()', 'job', null);`,
    "insert into app_catalogus values ('app.h()', 'intern', 'a \\gexec; select 1; delete from x');",
  ].join('\n');

  expect(inRowFile('functions', '-- only a comment')).toStrictEqual([]);
  expect(inRowFile('functions', text)).toStrictEqual([]);
});

const withValue = (value: string) => `insert into app_catalogus values ('app.f()', 'intern', ${value});`;

test.each([
  ['a function call', "lower('A')"],
  ['a subquery', "(select 'a')"],
  ["E'…'", "E'a'"],
  ["U&'…'", "U&'a'"],
  ['a dollar quote', '$$a$$'],
  ['two adjacent literals', "'a'\n'b'"],
  ['cast(…)', "cast('a' as text)"],
  ["date '…'", "date '2026-01-01'"],
  ['a psql variable', ':x'],
  ['a cast to an own domain', "'a'::public.own_domain"],
  ['a cast to varchar(12)', "'a'::varchar(12)"],
  ['a function call inside an array', "array[lower('A')]"],
])('kit-app-parts/AC-51: %s as a value is a violation with its path', (_label, value) => {
  expectViolationIn(inRowFile('functions', withValue(value)), app('functions'));
});

test.each([
  "'a'",
  "'it''s'",
  '42',
  '-1',
  '+1.5',
  'null',
  'true',
  'false',
  "'a'::text",
  "'1'::integer",
  '-1::bigint',
  "'1.5'::numeric",
  "'t'::boolean",
  "'00000000-0000-0000-0000-000000000000'::uuid",
  "'2026-01-01'::date",
  "'now'::timestamptz",
  "'yesterday'::timestamptz",
  "'1 day'::interval",
  "'{}'::jsonb",
  "'{a,b}'::text[]",
  "array['a', 'b']",
  "array['1', '2']::integer[]",
])('kit-app-parts/AC-51: the value %s passes', (value) => {
  expect(inRowFile('functions', withValue(value))).toStrictEqual([]);
});

const OWN_LISTS: Readonly<Record<string, readonly string[]>> = {
  functions: ['app_catalogus'],
  security: ['app_owner_uitzonderingen', 'app_predicaat_uitzonderingen', 'app_grant_allowlist'],
  writability: ['app_i_registratie', 'app_d_probe', 'app_d_probe_rij'],
  purge: ['app_purge'],
};
// The value is an own table name, so only the choice of list can be wrong.
const listRow = (list: string) => `insert into ${list} values ('public.invoices');`;

test.each([
  ['security', 'app_catalogus'],
  ['functions', 'app_purge'],
  ['purge', 'app_d_probe'],
  ['writability', 'app_grant_allowlist'],
])('kit-app-parts/AC-52: in %s.psql an insert into %s is a violation with path and list', (file, list) => {
  const violations = inRowFile(file, listRow(list));

  expectViolationIn(violations, app(file));
  expect(said(violations)).toContain(list);
});

test.each(Object.entries(OWN_LISTS))('kit-app-parts/AC-52: %s.psql takes its own lists', (file, lists) => {
  expect(inRowFile(file, lists.map(listRow).join('\n'))).toStrictEqual([]);
});

test.each(['db/tests/app/extra.psql', 'db/tests/app/deep/functions.psql', 'db/tests/app/deep/er/extra.psql'])(
  'kit-app-parts/AC-53: %s is not one of the five row files and is a violation',
  (file) => {
    const five = ['functions', 'security', 'writability', 'writability-rows', 'purge'];
    const own = Object.fromEntries(five.map((name) => [app(name), '-- only a comment\n']));

    expect(rowViolations(repo({ [KIT_FILE]: KIT_TABLES, ...own }))).toStrictEqual([]);
    expectViolationIn(rowViolations(repo({ [KIT_FILE]: KIT_TABLES, ...own, [file]: '-- only a comment\n' })), file);
  },
);

const sample = (table: string) => `insert into ${table} (id) values ('a');`;

test.each([
  ['a kit table', 'public.files'],
  ['a kit table in capitals', 'PUBLIC.Files'],
  ['a kit table of schema app', 'app.audit_log'],
  ['the list of the kit in pg_temp', 'pg_temp.d_probe_rij'],
  ['a table of better_auth', 'better_auth.session'],
  ['a table without a schema', 'invoices'],
  ['a quoted table', 'public."invoices"'],
  ['a quoted schema', '"public".invoices'],
])('kit-app-parts/AC-30: a sample row for %s is a violation', (_label, table) => {
  expectViolationIn(inRowFile('writability-rows', sample(table)), app('writability-rows'));
});

test('kit-app-parts/AC-30: a sample row for an own table passes', () => {
  const text = [sample('public.invoices'), sample('app.invoice_lines')].join('\n');

  expect(inRowFile('writability-rows', text)).toStrictEqual([]);
});

const registration = (table: string) =>
  `insert into app_i_registratie values (${table}, 'app_definer', 'owner_id', '{}'::jsonb, 'probe');`;
const probe = (table: string) => `insert into app_d_probe values (${table}, array['id']);`;
const probeRow = (table: string) =>
  `insert into app_d_probe_rij values (${table}, 'old', '{"id": "a"}'::jsonb, 'deleted', 'probe');`;

test.each([
  ['an insert registration', 'public.files', registration("'public.files'")],
  ['a delete probe', 'public.user_roles', probe("'public.user_roles'")],
  ['a probe row', 'app.audit_log', probeRow("'app.audit_log'")],
  [
    'other column order',
    'public.files',
    "insert into app_d_probe (filterkolommen, tabel) values (array['id'], 'public.files');",
  ],
  ['a name in capitals', 'public.files', probe("'PUBLIC.Files'")],
  [
    'a second row of an insert',
    'public.files',
    "insert into app_d_probe values ('public.invoices', array['id']), ('public.files', array['id']);",
  ],
])('kit-app-parts/AC-46: a kit table in %s is a violation with the table name', (_label, table, text) => {
  const violations = inRowFile('writability', text);

  expectViolationIn(violations, app('writability'));
  expect(said(violations).toLowerCase()).toContain(table);
});

test.each([
  ['an insert registration', registration("'public.invoices'::text")],
  ['a delete probe', probe("'public.invoices'::text")],
  ['a probe row', probeRow("'public.invoices'::text")],
])('kit-app-parts/AC-46: a table name with a cast in %s is a violation', (_label, text) => {
  expectViolationIn(inRowFile('writability', text), app('writability'));
});

test('kit-app-parts/AC-46: an own table passes, also with a kit table name in another column', () => {
  const text = [
    registration("'public.invoices'"),
    probe("'public.invoices'"),
    probeRow("'public.invoices'"),
    "insert into app_d_probe_rij (reden, tabel, rij, waarden, verwacht) values ('public.files', 'public.invoices', 'r', '{}'::jsonb, 'deleted');",
  ].join('\n');

  expect(inRowFile('writability', text)).toStrictEqual([]);
});

const WRITABILITY = [
  ['writability', probe("'public.invoices'")],
  ['writability-rows', sample('public.invoices')],
] as const;

test.each(WRITABILITY)(
  'kit-app-parts/AC-54: %s.psql without a readable kit table list is a violation that names the kit file',
  (name, text) => {
    const row = { [app(name)]: `${text}\n` };

    expect(rowViolations(repo({ ...row, [KIT_FILE]: KIT_TABLES }))).toStrictEqual([]);
    for (const [label, kit] of [
      ['missing', {}],
      ['without a name', { [KIT_FILE]: 'create temp table kit_tables (table_name text primary key);\n' }],
    ] as const) {
      expect(said(rowViolations(repo({ ...row, ...kit }))), label).toContain(KIT_FILE);
    }
  },
);

describe('kit-app-parts/AC-56: pgtap-rows in pnpm ratchet', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('kit-app-parts/AC-56: it is a strict check that gives the violations of pgTapRowFileViolations', async () => {
    const root = repo({ [KIT_FILE]: KIT_TABLES, [app('functions')]: 'select 1;\n' });
    expect(Object.keys(strict)).toContain('pgtap-rows');
    expect(Object.keys(checks)).not.toContain('pgtap-rows');
    const expected = rowViolations(root);
    vi.spyOn(process, 'cwd').mockReturnValue(root);

    const found = await strict['pgtap-rows']?.();

    expect(expected).not.toStrictEqual([]);
    expect(found).toStrictEqual(expected);
  });
});

const include = (lines: string, plan: number) =>
  pgtap(plan, `create temp table app_catalogus (functie text);\n${lines}\nselect ok(true, 'a');`);
const APP_AND_KIT = '\\ir app/functions.psql\n\\ir kit/tables.psql';

test('kit-app-parts/AC-49: a wrong plan in a kit file with \\ir lines to .psql files is a violation, not a notice', () => {
  const root = repo({ 'db/tests/functions.sql': include(APP_AND_KIT, 2) });

  expect(policies.pgTapPlanViolations(root).map(({ key }) => key)).toStrictEqual([
    'db/tests/functions.sql: plan(2) but 1 assertions counted',
  ]);
  expect(policies.pgTapPlanMessages(root)).toStrictEqual([]);
  expect(policies.pgTapPlanViolations(repo({ 'db/tests/functions.sql': include(APP_AND_KIT, 1) }))).toStrictEqual([]);
});

test.each(['\\ir helpers/asserts.psql', '\\ir app/asserts.sql', '\\i app/functions.psql', '\\ir app/../asserts.psql'])(
  'kit-app-parts/AC-49: %s next to the row files keeps the wrong plan a notice',
  (line) => {
    const root = repo({ 'db/tests/functions.sql': include(`${APP_AND_KIT}\n${line}`, 2) });

    expect(policies.pgTapPlanViolations(root)).toStrictEqual([]);
    expect(policies.pgTapPlanMessages(root)).toStrictEqual([expect.stringContaining('db/tests/functions.sql')]);
  },
);

const KIT_PROBE = 'db/tests/kit/probe.psql';
const inKitFile = (file: string, text: string) => rowViolations(repo({ [KIT_FILE]: KIT_TABLES, [file]: text }));
const OWN_LIST = 'create temp table own_list (name text primary key, note text not null);';

test.each([
  ['a function', 'create function pg_temp.f() returns integer language sql return 1;'],
  ['a select', 'select 1;'],
  ['a create table that is not temp', 'create table public.t (id integer);'],
  ['a create temp table from a query', 'create temp table t as select 1;'],
  ['a column default', 'create temp table t (id integer default nextval(1));'],
  ['a column check', 'create temp table t (id integer check (f()));'],
  ['a second insert that is no plain insert', `${OWN_LIST}\ninsert into own_list select 'a', 'b';`],
  ['an insert into a table the file does not create', "insert into kit_tables values ('public.files');"],
  ['an insert before its create', `insert into own_list values ('a', 'b');\n${OWN_LIST}`],
  ['a call as value', `${OWN_LIST}\ninsert into own_list values (lower('A'), 'b');`],
  ['a backslash command', '\\ir other.psql'],
  ['a statement without a semicolon', 'select 1'],
])('kit-app-parts/AC-60: a kit .psql file with %s is a violation with its path', (_label, text) => {
  expectViolationIn(inKitFile(KIT_PROBE, `${text}\n`), KIT_PROBE);
  expectViolationIn(inKitFile('db/tests/kit/deep/probe.psql', `${text}\n`), 'db/tests/kit/deep/probe.psql');
});

test('kit-app-parts/AC-60: a temp table with plain columns and inserts of literals pass', () => {
  const text = `-- comment\n${OWN_LIST}\ninsert into own_list values ('a', 'b'), ('c', 'd');\n`;

  expect(inKitFile(KIT_PROBE, text)).toStrictEqual([]);
});

test.each([
  ['a second insert the check cannot read', "insert into kit_tables select 'public.invoices';"],
  ['a row with a cast', "insert into kit_tables values ('public.invoices'::text);"],
  ['a row that is no text', 'insert into kit_tables values (null);'],
])('kit-app-parts/AC-60: a kit table list with %s is a violation that names the kit file', (_label, extra) => {
  expectViolationIn(rowViolations(repo({ [KIT_FILE]: `${KIT_TABLES}${extra}\n` })), KIT_FILE);
});
