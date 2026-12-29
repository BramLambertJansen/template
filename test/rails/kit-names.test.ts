import { describe, expect, test } from 'vitest';
import { listedNames, reservedLines } from '../../scripts/kit/kit-names.mjs';
import { FIRST, up } from './migration-safety-kit';

// Spec kit-names (docs/template/specs/kit-names.md), AC-1 to AC-14, AC-29, AC-38, AC-39 and AC-41: the pure rules. Every expected line is
// written here by hand from "The messages" of the spec. A case that must stay green also makes one reserved name after
// the free use, so that a reader that reads nothing, or stops early, turns it red.

type Side = 'app' | 'kit';

/** A version of an app (ends in 00 to 59) and one of the kit (ends in 60 to 99), so only the names can be red. */
const APP_FILE = '20300101000000_m.sql';
const KIT_FILE = '20300101000060_m.sql';
const PR_RENAME = 'give yours another name';

const at = (file: string) => `db/migrations/${file}`;
const prefixLine = (name: string, line: number) =>
  `${at(APP_FILE)}:${String(line)}: ${name} starts with kit_, and such names are kept for the kit; ${PR_RENAME} (R-DB-07)`;
const listLine = (name: string, line: number) =>
  `${at(APP_FILE)}:${String(line)}: ${name} is a name of the kit (scripts/kit/kit-names.json), and a later kit release may replace or drop it; ${PR_RENAME} (R-DB-07)`;
const kitLine = (name: string, line: number) =>
  `${at(KIT_FILE)}:${String(line)}: ${name} is a new name of the kit and does not start with kit_; put kit_ before the last part (R-DB-07)`;
const appVersionLine = (file: string, ends: string) =>
  `${at(file)}: the version ends in ${ends}, and 60 to 99 is kept for the kit; give your own migration a new timestamp (rename the file) (R-DB-07)`;
const kitVersionLine = (file: string, renameTo: string) =>
  `${at(file)}: a migration of the kit has a version that ends in 60 to 99, so that no clock gives an app the same one; rename it to ${renameTo} (R-DB-07)`;

/** The result of the rules for these migrations, the lines of each file sorted. */
function judge(side: Side, files: Record<string, string>, onDisk: readonly string[] = []) {
  const migrations = Object.entries(files).map(([fileName, sql]) => ({ fileName, sql }));
  const versions = [...onDisk, ...migrations.map(({ fileName }) => fileName.slice(0, 14))];
  return reservedLines(side, migrations, { onMain: false, versions }).map(({ fileName, lines }) => ({
    fileName,
    lines: lines.toSorted(),
  }));
}

const ofFile = (fileName: string, ...lines: string[]) => ({ fileName, lines: lines.toSorted() });
/** One app migration with these lines of SQL; the first is line 4. */
const app = (...body: string[]) => judge('app', { [APP_FILE]: up(...body) });
const kit = (...body: string[]) => judge('kit', { [KIT_FILE]: up(...body) });
const redApp = (...lines: string[]) => [ofFile(APP_FILE, ...lines)];
const redKit = (...lines: string[]) => [ofFile(KIT_FILE, ...lines)];

const FN = "returns int language sql as 'select 1'";

describe('kit-names/AC-1: a kit_ name of every kind is red with the prefix line on the line of the statement', () => {
  test.each([
    { kind: 'a table', sql: 'create table kit_t ();', name: 'public.kit_t' },
    { kind: 'a foreign table', sql: 'create foreign table kit_ft (a int) server s;', name: 'public.kit_ft' },
    { kind: 'a view', sql: 'create view kit_v as select 1;', name: 'public.kit_v' },
    { kind: 'a materialized view', sql: 'create materialized view kit_mv as select 1;', name: 'public.kit_mv' },
    { kind: 'a recursive view', sql: 'create recursive view kit_rv (n) as select 1;', name: 'public.kit_rv' },
    { kind: 'a sequence', sql: 'create sequence app.kit_s;', name: 'app.kit_s' },
    { kind: 'a type', sql: "create type kit_ty as enum ('a');", name: 'public.kit_ty' },
    { kind: 'a domain', sql: 'create domain kit_d as text;', name: 'public.kit_d' },
    { kind: 'a function', sql: `create function app.kit_f() ${FN};`, name: 'app.kit_f' },
    { kind: 'a procedure', sql: "create procedure kit_p() language sql as 'select 1';", name: 'public.kit_p' },
    {
      kind: 'an aggregate',
      sql: 'create aggregate kit_ag (int) (sfunc = int4pl, stype = int);',
      name: 'public.kit_ag',
    },
    { kind: 'statistics', sql: 'create statistics kit_st on a, b from t;', name: 'public.kit_st' },
    { kind: 'a schema', sql: 'create schema kit_sc;', name: 'kit_sc' },
    { kind: 'an index', sql: 'create index kit_i on app.t (a);', name: 'app.kit_i' },
    {
      kind: 'a trigger',
      sql: 'create trigger kit_tr before insert on app.t for each row execute function f();',
      name: 'app.t.kit_tr',
    },
    {
      kind: 'a constraint trigger',
      sql: 'create constraint trigger kit_ct after insert on t deferrable for each row execute function f();',
      name: 'public.t.kit_ct',
    },
    { kind: 'a policy', sql: 'create policy kit_po on app.t for select using (true);', name: 'app.t.kit_po' },
    { kind: 'a rule', sql: 'create rule kit_r as on insert to t do nothing;', name: 'public.t.kit_r' },
    { kind: 'or replace', sql: `create or replace function app.kit_f() ${FN};`, name: 'app.kit_f' },
    { kind: 'if not exists', sql: 'create table if not exists kit_t ();', name: 'public.kit_t' },
    { kind: 'unique', sql: 'create unique index kit_u on t (a);', name: 'public.kit_u' },
    { kind: 'concurrently', sql: 'create index concurrently kit_c on t (a);', name: 'public.kit_c' },
    { kind: 'unlogged', sql: 'create unlogged table kit_ul ();', name: 'public.kit_ul' },
  ])('kit-names/AC-1: $kind', ({ sql, name }) => {
    expect(app(sql)).toStrictEqual(redApp(prefixLine(name, FIRST)));
  });
});

describe('kit-names/AC-2: an unknown schema never makes a name free', () => {
  test.each([
    { form: "set search_path = ''", set: "set search_path = '';" },
    { form: "set schema 'better_auth'", set: "set schema 'better_auth';" },
  ])('kit-names/AC-2: after $form', ({ set }) => {
    expect(app(set, 'create table files ();', 'create table invoices ();')).toStrictEqual(
      redApp(listLine('?.files', FIRST + 1)),
    );
    expect(kit(set, 'create table files ();', 'create table passkey ();', 'create table kit_x ();')).toStrictEqual(
      redKit(kitLine('?.files', FIRST + 1), kitLine('?.passkey', FIRST + 2)),
    );
  });
});

describe('kit-names/AC-3: a constraint with a kit_ name is red with the prefix line', () => {
  test.each([
    { form: 'create table', sql: 'create table t (a int, constraint kit_c check (a > 0));', name: 'public.t.kit_c' },
    {
      form: 'create domain',
      sql: 'create domain d as int constraint kit_c check (value > 0);',
      name: 'public.d.kit_c',
    },
    {
      form: 'alter table … add',
      sql: 'alter table app.t add constraint kit_c check (a > 0) not valid;',
      name: 'app.t.kit_c',
    },
    {
      form: 'alter domain … add',
      sql: 'alter domain app.d add constraint kit_c check (value > 0);',
      name: 'app.d.kit_c',
    },
  ])('kit-names/AC-3: $form', ({ sql, name }) => {
    expect(app(sql)).toStrictEqual(redApp(prefixLine(name, FIRST)));
  });

  test('kit-names/AC-3: over more lines the line is that of the statement', () => {
    expect(app('create table t (', '  a int,', '  constraint kit_c check (a > 0)', ');')).toStrictEqual(
      redApp(prefixLine('public.t.kit_c', FIRST)),
    );
  });

  test('kit-names/AC-3: constraint after drop, validate, alter or rename makes no name', () => {
    expect(
      app(
        'alter table t drop constraint kit_a;',
        'alter table t validate constraint kit_b;',
        'alter table t alter constraint kit_c deferrable;',
        'alter domain d drop constraint kit_d;',
        'alter domain d validate constraint kit_e;',
        'alter table t rename constraint kit_f to own_f;',
        'create table kit_control ();',
      ),
    ).toStrictEqual(redApp(prefixLine('public.kit_control', FIRST + 6)));
  });
});

describe('kit-names/AC-4: a rename', () => {
  test.each([
    { form: 'alter table … rename to', sql: 'alter table app.t rename to kit_t;', name: 'app.kit_t' },
    { form: 'alter index … rename to', sql: 'alter index app.i rename to kit_i;', name: 'app.kit_i' },
    { form: 'alter function … rename to', sql: 'alter function app.f(int) rename to kit_f;', name: 'app.kit_f' },
    { form: 'alter schema … rename to', sql: 'alter schema s rename to kit_s;', name: 'kit_s' },
    { form: 'alter trigger … rename to', sql: 'alter trigger x on app.t rename to kit_tr;', name: 'app.t.kit_tr' },
    { form: 'alter policy … rename to', sql: 'alter policy x on t rename to kit_po;', name: 'public.t.kit_po' },
    {
      form: 'alter table … rename constraint',
      sql: 'alter table app.t rename constraint a to kit_c;',
      name: 'app.t.kit_c',
    },
    {
      form: 'alter domain … rename constraint',
      sql: 'alter domain app.d rename constraint a to kit_c;',
      name: 'app.d.kit_c',
    },
  ])('kit-names/AC-4: $form to a kit_ name is red', ({ sql, name }) => {
    expect(app(sql)).toStrictEqual(redApp(prefixLine(name, FIRST)));
  });

  test('kit-names/AC-4: renaming a kit_ name to one of its own is green', () => {
    expect(
      app(
        'alter table app.kit_t rename to own_t;',
        'alter table t rename constraint kit_a to own_a;',
        'alter domain d rename constraint kit_b to own_b;',
        'create table kit_control ();',
      ),
    ).toStrictEqual(redApp(prefixLine('public.kit_control', FIRST + 3)));
  });
});

describe('kit-names/AC-5: names compare as Postgres folds them', () => {
  test.each([
    { written: 'KIT_X', name: 'public.kit_x' },
    { written: '"kit_x"', name: 'public.kit_x' },
    { written: 'app.kit_x', name: 'app.kit_x' },
  ])('kit-names/AC-5: $written is red', ({ written, name }) => {
    expect(app(`create table ${written} ();`)).toStrictEqual(redApp(prefixLine(name, FIRST)));
  });

  test.each(['"KIT_X"', 'kit', 'kitchen', 'my_kit_x', 'kit_x.a', 'U&"kit_x"'])(
    'kit-names/AC-5: %s is green',
    (written) => {
      expect(app(`create table ${written} ();`, 'create table kit_control ();')).toStrictEqual(
        redApp(prefixLine('public.kit_control', FIRST + 1)),
      );
    },
  );
});

describe('kit-names/AC-6: a listed name is red with the list line', () => {
  test.each([
    {
      made: 'create or replace function app.is_mfa_admin()',
      sql: "create or replace function app.is_mfa_admin() returns boolean language sql as 'select true';",
      name: 'app.is_mfa_admin',
    },
    {
      made: 'create or replace view app.accounts',
      sql: 'create or replace view app.accounts as select 1;',
      name: 'app.accounts',
    },
    {
      made: 'a policy files_select_own on public.files',
      sql: 'create policy files_select_own on public.files for select using (true);',
      name: 'public.files.files_select_own',
    },
    {
      made: 'an index audit_log_actor_idx on app.audit_log',
      sql: 'create index audit_log_actor_idx on app.audit_log (actor_id);',
      name: 'app.audit_log_actor_idx',
    },
    { made: 'a table app.audit', sql: 'create table app.audit ();', name: 'app.audit' },
  ])('kit-names/AC-6: $made', ({ sql, name }) => {
    expect(app(sql)).toStrictEqual(redApp(listLine(name, FIRST)));
  });
});

test('kit-names/AC-7: the last part of a listed name used elsewhere is green', () => {
  expect(
    app(
      'create table public.audit_log ();',
      'create policy files_select_own on public.invoices for select using (true);',
      'create table kit_control ();',
    ),
  ).toStrictEqual(redApp(prefixLine('public.kit_control', FIRST + 2)));
});

describe('kit-names/AC-8: the schema of a name without one follows search_path', () => {
  test('kit-names/AC-8: without search_path files is listed and roles is not', () => {
    expect(app('create table files ();', 'create table roles ();')).toStrictEqual(
      redApp(listLine('public.files', FIRST)),
    );
  });

  test.each([
    { form: 'set local search_path = app', set: 'set local search_path = app;', back: 'reset search_path;' },
    { form: 'to app', set: 'set search_path to app;', back: 'reset search_path;' },
    { form: '= "app"', set: 'set session search_path = "app";', back: 'reset search_path;' },
    { form: "= 'app'", set: "set search_path = 'app';", back: 'reset search_path;' },
    { form: '= app, public', set: 'set search_path = app, public;', back: 'reset search_path;' },
    { form: 'back with to default', set: 'set search_path = app;', back: 'set search_path to default;' },
    { form: 'back with reset all', set: 'set search_path = app;', back: 'reset all;' },
  ])('kit-names/AC-8: $form', ({ set, back }) => {
    expect(app(set, 'create table roles ();', back, 'create table roles ();')).toStrictEqual(
      redApp(listLine('app.roles', FIRST + 1)),
    );
  });
});

describe('kit-names/AC-9: a free use of a kit name is green', () => {
  test.each([
    { use: 'foreign key', body: ['alter table app.t add foreign key (a) references app.kit_x (id);'] },
    { use: 'grant', body: ['grant select on public.kit_x to app_authenticated;'] },
    { use: 'comment on', body: ["comment on table app.kit_x is 'kit_y';"] },
    {
      use: 'drop',
      body: [
        'drop table kit_x;',
        'drop function app.kit_f();',
        'drop policy kit_p on t;',
        'alter table t drop constraint kit_c;',
      ],
    },
    {
      use: 'execute function',
      body: ['create trigger own_tr before insert on t for each row execute function app.kit_f();'],
    },
    {
      use: 'a policy with a name of its own on public.files',
      body: ['create policy own_policy on public.files for select using (true);'],
    },
    {
      use: 'column',
      body: [
        'create table t (kit_a int);',
        'alter table t add column kit_b int;',
        'alter table t rename column kit_b to kit_c;',
      ],
    },
    {
      use: 'temporary table',
      body: [
        'create temporary table kit_t ();',
        'create temp view kit_v as select 1;',
        'create temp sequence kit_s;',
        'create table pg_temp.kit_u ();',
      ],
    },
    {
      use: 'function body',
      body: ['create function own_f() returns void language plpgsql as $$ begin create table kit_x (); end $$;'],
    },
    { use: 'string', body: ["insert into t values ('; create table kit_x ();');"] },
    { use: 'comment', body: ['-- create table kit_x ();', '/* create table kit_y (); */'] },
  ])('kit-names/AC-9: $use', ({ body }) => {
    expect(app(...body, 'create table kit_control ();')).toStrictEqual(
      redApp(prefixLine('public.kit_control', FIRST + body.length)),
    );
  });
});

test.each([
  { red: '60', green: '00' },
  { red: '99', green: '59' },
])('kit-names/AC-10: for an app a version that ends in $red is red, one that ends in $green is green', (one) => {
  const bad = `203001010000${one.red}_bad.sql`;
  const good = `203001010000${one.green}_good.sql`;
  const sql = up('create table u ();');

  expect(judge('app', { [good]: sql, [bad]: sql })).toStrictEqual([ofFile(bad, appVersionLine(bad, one.red))]);
});

describe('kit-names/AC-11: a new name of the kit without kit_ is red', () => {
  test('kit-names/AC-11: one line for each of the two, none for the one with kit_', () => {
    expect(kit('create table a ();', 'create table kit_c ();', 'create table app.b ();')).toStrictEqual(
      redKit(kitLine('public.a', FIRST), kitLine('app.b', FIRST + 2)),
    );
  });

  test('kit-names/AC-11: "KIT_X" does not start with kit_', () => {
    expect(kit('create table "KIT_X" ();')).toStrictEqual(redKit(kitLine('public.KIT_X', FIRST)));
  });

  test('kit-names/AC-11: U&"kit_x" is red and shown as written', () => {
    expect(kit('create table U&"kit_x" ();')).toStrictEqual(redKit(kitLine('public.U&"kit_x"', FIRST)));
  });
});

test('kit-names/AC-12: the kit may replace a listed function, remake a listed policy and make a temporary table', () => {
  expect(
    kit(
      "create or replace function app.is_mfa_admin() returns boolean language sql as 'select true';",
      'drop policy files_select_own on public.files;',
      'create policy files_select_own on public.files for select using (true);',
      'create temporary table scratch ();',
      'create temp table scratch_too ();',
      'create table plain ();',
    ),
  ).toStrictEqual(redKit(kitLine('public.plain', FIRST + 5)));
});

test.each([
  { red: '00', green: '60' },
  { red: '59', green: '99' },
])('kit-names/AC-13: for the kit a version that ends in $red is red, one that ends in $green is green', (one) => {
  const bad = `203001010000${one.red}_bad.sql`;
  const good = `203001010100${one.green}_good.sql`;
  const sql = up('create table kit_u ();');

  expect(judge('kit', { [bad]: sql, [good]: sql })).toStrictEqual([
    ofFile(bad, kitVersionLine(bad, '20300101000060_bad.sql')),
  ]);
});

describe('kit-names/AC-14: names in better_auth need no prefix', () => {
  test('kit-names/AC-14: better_auth.passkey, and passkey with its index and constraint after set local', () => {
    expect(
      kit(
        'create table better_auth.passkey_two ();',
        'set local search_path = better_auth;',
        'create table passkey (id text, constraint passkey_check check (id is not null));',
        'create index passkey_id_idx on passkey (id);',
        'reset search_path;',
        'create table plain ();',
      ),
    ).toStrictEqual(redKit(kitLine('public.plain', FIRST + 5)));
  });
});

describe('kit-names/AC-29: the version the line advises', () => {
  const MINUTE = '203001011059';
  const file = (version: string, name = 'm') => `${version}_${name}.sql`;
  const sql = up('create table kit_u ();');

  test.each([
    { taken: 'nothing', onDisk: [], next: `${MINUTE}60` },
    { taken: '60 and 62 of that minute', onDisk: [`${MINUTE}60`, `${MINUTE}62`], next: `${MINUTE}63` },
    { taken: '99 of that minute', onDisk: [`${MINUTE}99`], next: '20300101110060' },
    { taken: '99, and 60 of the next minute', onDisk: [`${MINUTE}99`, '20300101110060'], next: '20300101110061' },
    { taken: '60 of another minute', onDisk: ['20300101105860'], next: `${MINUTE}60` },
  ])('kit-names/AC-29: with $taken in db/migrations', ({ onDisk, next }) => {
    const added = file(`${MINUTE}15`);

    expect(judge('kit', { [added]: sql }, onDisk)).toStrictEqual([ofFile(added, kitVersionLine(added, file(next)))]);
  });

  test('kit-names/AC-29: after 23:59 with 99 taken comes the next day', () => {
    const added = file('20301231235915');

    expect(judge('kit', { [added]: sql }, ['20301231235999'])).toStrictEqual([
      ofFile(added, kitVersionLine(added, file('20310101000060'))),
    ]);
  });

  test.each([
    { taken: 'nothing', onDisk: [], first: `${MINUTE}60`, second: `${MINUTE}61` },
    { taken: '99', onDisk: [`${MINUTE}99`], first: '20300101110060', second: '20300101110061' },
  ])('kit-names/AC-29: two in one run get two numbers in version order, with $taken taken', (one) => {
    const early = file(`${MINUTE}15`, 'a');
    const late = file(`${MINUTE}20`, 'b');

    // Given in the other order, so the order of the list says nothing.
    const result = judge('kit', { [late]: sql, [early]: sql }, one.onDisk);

    expect(result.toSorted((a, b) => a.fileName.localeCompare(b.fileName))).toStrictEqual([
      ofFile(early, kitVersionLine(early, file(one.first, 'a'))),
      ofFile(late, kitVersionLine(late, file(one.second, 'b'))),
    ]);
  });
});

describe('kit-names/AC-38: with more than one schema a table named without its schema has an unknown one', () => {
  const SET = 'set local search_path = app, public;';

  test('kit-names/AC-38: remaking the listed policy on files is red, one with its own name is green', () => {
    expect(
      app(
        SET,
        'drop policy files_select_own on files;',
        'create policy files_select_own on files for select using (true);',
        'create policy own_policy on files for select using (true);',
      ),
    ).toStrictEqual(redApp(listLine('?.files.files_select_own', FIRST + 2)));
    expect(kit(SET, 'create policy files_select_own on files for select using (true);')).toStrictEqual(
      redKit(kitLine('?.files.files_select_own', FIRST + 1)),
    );
  });

  test.each([
    { form: 'a trigger', sql: 'create trigger kit_tr before insert on t execute function f();', name: '?.t.kit_tr' },
    { form: 'a rule', sql: 'create rule kit_r as on insert to t do nothing;', name: '?.t.kit_r' },
    { form: 'an index', sql: 'create index kit_i on t (a);', name: '?.kit_i' },
    { form: 'a constraint', sql: 'alter table t add constraint kit_c check (a > 0);', name: '?.t.kit_c' },
    { form: 'a renamed table', sql: 'alter table t rename to kit_t;', name: '?.kit_t' },
    { form: 'a renamed constraint', sql: 'alter table t rename constraint a to kit_c;', name: '?.t.kit_c' },
    { form: 'a renamed policy', sql: 'alter policy p on t rename to kit_p;', name: '?.t.kit_p' },
    { form: 'a new table', sql: 'create table kit_t (constraint kit_c check (true));', name: 'app.kit_t' },
  ])('kit-names/AC-38: $form', ({ sql, name }) => {
    const lines = [prefixLine(name, FIRST + 1)];
    if (name === 'app.kit_t') lines.push(prefixLine('app.kit_t.kit_c', FIRST + 1));

    expect(app(SET, sql)).toStrictEqual(redApp(...lines));
  });

  test('kit-names/AC-38: after reset the schema of the table is public again', () => {
    expect(app(SET, 'reset search_path;', 'create index kit_i on t (a);')).toStrictEqual(
      redApp(prefixLine('public.kit_i', FIRST + 2)),
    );
  });
});

describe('kit-names/AC-39: a fixed list that cannot be trusted is refused', () => {
  test.each([
    { list: 'empty', text: '{ "names": [] }' },
    { list: 'with a number', text: '{ "names": ["app", 1] }' },
    { list: 'with null', text: '{ "names": [null] }' },
    { list: 'missing', text: '{}' },
  ])('kit-names/AC-39: $list', ({ text }) => {
    expect(() => listedNames(text)).toThrow('scripts/kit/kit-names.json');
  });

  test('kit-names/AC-39: a list of text is taken', () => {
    expect([...listedNames('{ "names": ["app", "app.audit"] }')]).toStrictEqual(['app', 'app.audit']);
  });
});

test('kit-names/AC-41: one line per name, on the first statement, and only the up section', () => {
  expect(
    app(
      'create table kit_a ();',
      'drop table kit_a;',
      'create table kit_a ();',
      '-- migrate:down',
      'create table kit_b ();',
    ),
  ).toStrictEqual(redApp(prefixLine('public.kit_a', FIRST)));
});
