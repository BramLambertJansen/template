import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { migrationSafetyLines } from '../../scripts/kit/migration-safety.mjs';
import { plan } from '../../scripts/kit/new-resource.mjs';
import { expected, FILE, FIRST, up, type Expected, type Kind, type Rule } from './migration-safety-kit';

// Spec migration-safety (docs/template/specs/migration-safety.md), AC-1 to AC-26: the pure rules. `t` is an existing
// table. The first line of the statements is line 4 (`FIRST`).

function check(sql: string): string[] {
  return migrationSafetyLines([{ name: FILE, sql }]).toSorted();
}

/** One statement that breaks `rule`, starting on the first line. */
const red = (rule: Kind, ...body: string[]) => ({ body, errors: [[rule, FIRST]] satisfies Expected[] });

function redCases(rule: Rule, statements: readonly string[]) {
  return statements.map((sql) => ({ sql, ...red(rule, sql) }));
}

describe('migration-safety/AC-1: index', () => {
  test.each(
    redCases('index', [
      'create index i on t (a);',
      'create unique index i on t (a);',
      'create index on t (a);',
      'create index if not exists i on only t (a);',
    ]),
  )('migration-safety/AC-1: red: $sql', ({ body, errors }) => {
    expect(check(up(...body))).toStrictEqual(expected(errors));
  });

  test.each([
    'create index concurrently i on t (a);',
    'create unique index concurrently i on t (a);',
    'create index concurrently if not exists i on only t (a);',
    'create index concurrently i on t (a);\nselect 1;',
  ])('migration-safety/AC-1: green: %s', (sql) => {
    expect(check(up(sql))).toStrictEqual([]);
  });
});

describe('migration-safety/AC-2: constraint', () => {
  test.each(
    redCases('constraint', [
      'alter table t add constraint c check (a > 0);',
      'alter table t add check (a > 0);',
      'alter table t add constraint c foreign key (a) references p (id);',
      'alter table t add foreign key (a) references p (id);',
      'alter table t add constraint c unique (a);',
      'alter table t add unique (a);',
      'alter table t add constraint c primary key (a);',
      'alter table t add primary key (a);',
      'alter table t add constraint c unique (a) using index tablespace x;',
      'alter table t add primary key (a) using index tablespace x;',
      'alter table t add constraint c exclude using gist (a with =);',
    ]),
  )('migration-safety/AC-2: red: $sql', ({ body, errors }) => {
    expect(check(up(...body))).toStrictEqual(expected(errors));
  });

  test.each([
    'alter table t add constraint c check (a > 0) not valid;',
    'alter table t add check (a > 0) not valid;',
    'alter table t add constraint c foreign key (a) references p (id) not valid;',
    'alter table t add constraint c foreign key (a) references p (id) on delete set default not valid;',
    'alter table t add constraint c unique using index i;',
    'alter table t add unique using index i;',
    'alter table t add constraint c primary key using index i;',
  ])('migration-safety/AC-2: green: %s', (sql) => {
    expect(check(up(sql))).toStrictEqual([]);
  });
});

describe('migration-safety/AC-3: validate constraint', () => {
  const notValid = 'alter table t add constraint c check (a > 0) not valid;';

  test.each([
    { name: 'after not valid', first: notValid, then: 'alter table t validate constraint c;' },
    {
      name: 'after add column',
      first: 'alter table t add column b int;',
      then: 'alter table t validate constraint c;',
    },
    {
      name: 'public.t in the add',
      first: 'alter table public.t add constraint c check (a > 0) not valid;',
      then: 'alter table t validate constraint c;',
    },
    { name: 'public.t in the validate', first: notValid, then: 'alter table public.t validate constraint c;' },
  ])('migration-safety/AC-3: red: $name', ({ first, then }) => {
    expect(check(up(first, then))).toStrictEqual(expected([['constraint', FIRST + 1]]));
  });

  test.each([
    { name: 'alone', sql: 'alter table t validate constraint c;' },
    {
      name: 'after another validate',
      sql: 'alter table t validate constraint c;\nalter table t validate constraint d;',
    },
    { name: 'before the add', sql: `alter table t validate constraint d;\n${notValid}` },
    { name: 'after an add on another table', sql: `${notValid}\nalter table u validate constraint c;` },
  ])('migration-safety/AC-3: green: $name', ({ sql }) => {
    expect(check(up(sql))).toStrictEqual([]);
  });
});

describe('migration-safety/AC-4: a new column with a constraint', () => {
  test.each(
    redCases('constraint', [
      'alter table t add column a int check (a > 0);',
      'alter table t add column a int unique;',
      'alter table t add column a int primary key;',
      'alter table t add column a int default 1 references p (id);',
      'alter table t add column a int references p (id) on delete set default;',
      'alter table t add a int check (a > 0);',
      'alter table t add column if not exists a int unique;',
      'alter table t add a int default 1 references p (id);',
    ]),
  )('migration-safety/AC-4: red: $sql', ({ body, errors }) => {
    expect(check(up(...body))).toStrictEqual(expected(errors));
  });

  test.each([
    'alter table t add column a int;',
    'alter table t add column a int not null default 0;',
    'alter table t add column a int references p (id);',
    'alter table t add a int references p (id);',
    'alter table t add column if not exists a int;',
  ])('migration-safety/AC-4: green: %s', (sql) => {
    expect(check(up(sql))).toStrictEqual([]);
  });
});

describe('migration-safety/AC-5: drop or rename on an existing table', () => {
  const actions = [
    'drop column a',
    'drop column if exists a',
    'drop a',
    'rename to z',
    'rename column a to b',
    'rename a to b',
    'set schema s',
  ];
  const statements = [
    'drop table t;',
    'drop table if exists t;',
    ...actions.map((action) => `alter table t ${action};`),
    ...actions.map((action) => `alter table if exists only t ${action};`),
    'alter table t add column b int, drop column a;',
    'alter table t add column b int, drop column if exists a;',
    'alter table if exists only t add column b int, drop a;',
  ];

  test.each(redCases('drop-or-rename', statements))('migration-safety/AC-5: red: $sql', ({ body, errors }) => {
    expect(check(up(...body))).toStrictEqual(expected(errors));
  });

  test.each([
    'alter table t drop constraint c;',
    'alter table t drop constraint if exists c;',
    'alter table t alter column a drop default;',
    'alter table t alter column a drop not null;',
    'alter table t rename constraint c to d;',
    'alter table t drop constraint c cascade;',
  ])('migration-safety/AC-5: green: %s', (sql) => {
    expect(check(up(sql))).toStrictEqual([]);
  });
});

describe('migration-safety/AC-5: a table or column written in another form', () => {
  test.each(
    redCases('drop-or-rename', [
      'alter table only (t) drop column a;',
      'alter table if exists only (public.t) rename to z;',
      'alter table U&"t" drop column a;',
      'alter table u&"d!0061t" uescape \'!\' drop column a;',
      'alter table app.U&"t" drop column a;',
      'alter table t drop column U&"a";',
      'alter table t rename column U&"a" to b;',
      'alter table $1 drop column a;',
    ]),
  )('migration-safety/AC-5: red: $sql', ({ body, errors }) => {
    expect(check(up(...body))).toStrictEqual(expected(errors));
  });

  test.each([
    { rule: 'column-rewrite' as const, sql: 'alter table t add column U&"a" serial;' },
    { rule: 'column-rewrite' as const, sql: 'alter table t add column a U&"serial";' },
    { rule: 'constraint' as const, sql: 'alter table t add constraint U&"c" check (a > 0);' },
    { rule: 'empty-table' as const, sql: 'truncate only (t);' },
    { rule: 'empty-table' as const, sql: 'delete from only (t);' },
    { rule: 'index' as const, sql: 'create index i on only (t) (a);' },
  ])('migration-safety/AC-5: red: $sql', ({ rule, sql }) => {
    expect(check(up(sql))).toStrictEqual(expected([[rule, FIRST]]));
  });

  test('migration-safety/AC-5: red: a U& name is never new', () => {
    const sql = up('create table U&"n" (id int);', 'drop table U&"n";');

    expect(check(sql)).toStrictEqual(expected([['drop-or-rename', FIRST + 1]]));
  });

  test('migration-safety/AC-5: green: a new table between only parentheses', () => {
    expect(check(up('create table n (id int);', 'alter table only (n) drop column id;'))).toStrictEqual([]);
  });
});

describe('migration-safety/AC-6: drop schema, drop owned and cascade', () => {
  test.each(
    redCases('drop-or-rename', [
      'drop schema s;',
      'alter schema s rename to z;',
      'drop owned by r;',
      'drop type x cascade;',
      'drop domain x cascade;',
      'drop extension x cascade;',
      'drop function f() cascade;',
      'drop table t cascade;',
    ]),
  )('migration-safety/AC-6: red: $sql', ({ body, errors }) => {
    expect(check(up(...body))).toStrictEqual(expected(errors));
  });

  test.each(['drop function f();', 'drop trigger g on t;'])('migration-safety/AC-6: green: %s', (sql) => {
    expect(check(up(sql))).toStrictEqual([]);
  });
});

const ROW_CHANGES = [
  'update t set a = 1;',
  'insert into t select * from u;',
  'merge into t using u on t.id = u.id when matched then update set a = 1;',
  'delete from t where a = 1;',
  'with x as (update t set a = 1 returning id) select id from x;',
];
const SCHEMA_CHANGES = [
  'alter table t add column b int;',
  'alter table t enable row level security;',
  'create policy p on t using (true);',
  'create trigger g before insert on t execute function f();',
  'create table n (id int);',
];

describe('migration-safety/AC-7: backfill next to a schema change', () => {
  const combinations = ROW_CHANGES.flatMap((row) => SCHEMA_CHANGES.map((schema) => ({ row, schema })));

  test.each(combinations)('migration-safety/AC-7: red after the schema change: $schema | $row', ({ row, schema }) => {
    expect(check(up(schema, row))).toStrictEqual(expected([['backfill', FIRST + 1]]));
  });

  test.each(combinations)('migration-safety/AC-7: red before the schema change: $schema | $row', ({ row, schema }) => {
    expect(check(up(row, schema))).toStrictEqual(expected([['backfill', FIRST]]));
  });

  test.each(ROW_CHANGES)('migration-safety/AC-7: green alone: %s', (row) => {
    expect(check(up(row))).toStrictEqual([]);
  });

  const others = [
    "create function g() returns int language sql as 'select 1';",
    'create view v as select 1;',
    'grant select on t to r;',
    "comment on table t is 'x';",
  ];

  test.each(ROW_CHANGES.flatMap((row) => others.map((other) => ({ row, other }))))(
    'migration-safety/AC-7: green next to $other | $row',
    ({ row, other }) => {
      expect(check(up(other, row))).toStrictEqual([]);
    },
  );
});

describe('migration-safety/AC-8: statements that change no existing row', () => {
  test.each([
    'insert into t values (1);',
    'insert into t (id) values (1) on conflict (id) do update set a = 1;',
    'insert into t default values;',
    'select id from t for update;',
    'with x as (select id from t for update) select id from x;',
    'insert into t ("userId", a) values (\'x\', 1);',
    'insert into t ("userId") values (\'x\') on conflict do nothing;',
    'insert into t as x (a) values (1);',
    'insert into t as "X" ("userId") values (1);',
    'insert into t (U&"a") values (1);',
    'insert into t ("userId") overriding system value values (1);',
  ])('migration-safety/AC-8: green next to a schema change: %s', (sql) => {
    expect(check(up('alter table t add column b int;', sql))).toStrictEqual([]);
    expect(check(up(sql, 'alter table t add column b int;'))).toStrictEqual([]);
  });
});

describe('migration-safety/AC-7: after the list of a with', () => {
  test.each([
    'with b as (select id from t) update t set a = 1;',
    'with b as (select id from t) insert into t select * from b;',
  ])('migration-safety/AC-7: red: %s', (sql) => {
    expect(check(up('alter table t add column b int;', sql))).toStrictEqual(expected([['backfill', FIRST + 1]]));
  });
});

describe('migration-safety/AC-7: a temporary table is no schema change', () => {
  const change = 'update t set a = 1 where a = 2;';

  test.each([
    'create temp table m as select 1 as a;',
    'create temporary table m (a int);',
    'create global temp table m (a int);',
    'create local temporary table m (a int);',
  ])('migration-safety/AC-7: green: %s', (create) => {
    expect(check(up(create, change))).toStrictEqual([]);
  });

  test.each(['create table m (a int);', 'create unlogged table m (a int);'])(
    'migration-safety/AC-7: red: %s',
    (create) => {
      expect(check(up(create, change))).toStrictEqual(expected([['backfill', FIRST + 1]]));
    },
  );
});

describe('migration-safety/AC-8: a parenthesized query is no list of columns', () => {
  test.each([
    'insert into t (select * from u);',
    'insert into t ((select * from u));',
    'insert into t ("userId") select * from u;',
  ])('migration-safety/AC-8: red next to a schema change: %s', (sql) => {
    expect(check(up('alter table t add column b int;', sql))).toStrictEqual(expected([['backfill', FIRST + 1]]));
  });
});

const sqlFunction = (name: string, body: string, create = 'create function') =>
  `${create} ${name}() returns void language sql as $$ ${body} $$;`;

describe('migration-safety/AC-9: a called function that changes rows', () => {
  const schema = 'alter table t add column b int;';
  const fill = sqlFunction('app.fill', 'update t set a = 1');

  test.each([
    { name: 'update in the body', make: fill, call: 'select app.fill();' },
    {
      name: 'create or replace',
      make: sqlFunction('app.fill', 'update t set a = 1', 'create or replace function'),
      call: 'select app.fill();',
    },
    { name: 'only the call says fill', make: fill, call: 'select fill();' },
    {
      name: 'only the function says fill',
      make: sqlFunction('fill', 'update t set a = 1'),
      call: 'select app.fill();',
    },
    { name: 'for update', make: sqlFunction('app.fill', 'select id from t for update'), call: 'select app.fill();' },
    {
      name: 'begin atomic',
      make: 'create function app.fill() returns void language sql begin atomic update t set a = 1; end;',
      call: 'select app.fill();',
    },
    {
      name: 'a procedure and call',
      make: 'create procedure app.fill() language sql as $$ delete from t $$;',
      call: 'call app.fill();',
    },
    { name: 'insert values with a call', make: fill, call: 'insert into u values (app.fill());' },
    { name: 'create table as', make: fill, call: 'create table n as select app.fill();' },
    {
      name: 'an escape-string body',
      make: "create function app.fill() returns void language sql as e'\\nupdate t set a = 1';",
      call: 'select app.fill();',
    },
    {
      name: 'begin atomic with a case and a second statement',
      make: 'create function app.fill() returns void language sql begin atomic select case when true then 1 end; select id from t for update; end;',
      call: 'select app.fill();',
    },
  ])('migration-safety/AC-9: red: $name', ({ make, call }) => {
    expect(check(up(make, schema, call))).toStrictEqual(expected([['backfill', FIRST + 2]]));
  });

  test.each([
    {
      name: 'a body that only reads',
      statements: [sqlFunction('app.fill', 'select updated_at, created_at from t'), schema, 'select app.fill();'],
    },
    { name: 'no schema change', statements: [fill, 'select app.fill();'] },
    { name: 'only alter function', statements: [fill, schema, 'alter function app.fill() owner to app_definer;'] },
    { name: 'only grant', statements: [fill, schema, 'grant execute on function app.fill() to r;'] },
    { name: 'only revoke', statements: [fill, schema, 'revoke all on function app.fill() from public;'] },
  ])('migration-safety/AC-9: green: $name', ({ statements }) => {
    expect(check(up(...statements))).toStrictEqual([]);
  });
});

const plFunction = (name: string, body: string, create = 'create function') =>
  `${create} ${name}() returns void language plpgsql as $$ begin ${body}; end $$;`;

describe('migration-safety/AC-10: a called function that changes the schema', () => {
  const bodies = [
    'drop table t',
    'alter table t add column b int',
    'create table n (id int)',
    'truncate t',
    "execute 'select 1'",
  ];

  test.each([
    ...bodies.map((body) => ({ name: body, make: plFunction('app.f', body), call: 'select app.f();' })),
    {
      name: 'create or replace',
      make: plFunction('app.f', 'drop table t', 'create or replace function'),
      call: 'select app.f();',
    },
    { name: 'only the call says f', make: plFunction('app.f', 'drop table t'), call: 'select f();' },
    { name: 'only the function says f', make: plFunction('f', 'drop table t'), call: 'select app.f();' },
    {
      name: 'an escape-string body',
      make: "create function app.f() returns void language sql as e'\\ndrop table t';",
      call: 'select app.f();',
    },
    {
      name: 'begin atomic with a case and a second statement',
      make: "create function app.f() returns void language sql begin atomic select case when true then 1 end; select 'truncate'; end;",
      call: 'select app.f();',
    },
    { name: 'a U& function name', make: plFunction('app.U&"f"', 'drop table t'), call: 'select app.f();' },
  ])('migration-safety/AC-10: red: $name', ({ make, call }) => {
    expect(check(up(make, call))).toStrictEqual(expected([['dynamic-sql', FIRST + 1]]));
  });

  test('migration-safety/AC-10: red also next to a schema change', () => {
    const sql = up(plFunction('app.f', 'drop table t'), 'alter table t add column b int;', 'select app.f();');

    expect(check(sql)).toStrictEqual(expected([['dynamic-sql', FIRST + 2]]));
  });

  test.each(bodies)('migration-safety/AC-10: green without a call: %s', (body) => {
    expect(check(up(plFunction('app.f', body)))).toStrictEqual([]);
  });
});

describe('migration-safety/AC-11: column type', () => {
  test.each(
    redCases('column-type', [
      'alter table t alter column a type bigint;',
      'alter table t alter a set data type bigint;',
    ]),
  )('migration-safety/AC-11: red: $sql', ({ body, errors }) => {
    expect(check(up(...body))).toStrictEqual(expected(errors));
  });

  test('migration-safety/AC-11: green: alter column a set default 1', () => {
    expect(check(up('alter table t alter column a set default 1;'))).toStrictEqual([]);
  });
});

describe('migration-safety/AC-11: a name written in another form', () => {
  test.each(
    redCases('column-type', [
      'alter table t alter column U&"a" type bigint;',
      'alter table t alter U&"a" set data type bigint;',
      'alter table only (t) alter column a type bigint;',
      'alter table U&"t" alter column a type bigint;',
    ]),
  )('migration-safety/AC-11: red: $sql', ({ body, errors }) => {
    expect(check(up(...body))).toStrictEqual(expected(errors));
  });
});

describe('migration-safety/AC-12: set not null', () => {
  test('migration-safety/AC-12: red: alter column a set not null', () => {
    const sql = up('alter table t alter column a set not null;');

    expect(check(sql)).toStrictEqual(expected([['not-null', FIRST]]));
  });

  test('migration-safety/AC-12: green: drop not null', () => {
    expect(check(up('alter table t alter column a drop not null;'))).toStrictEqual([]);
  });
});

describe('migration-safety/AC-13: empty table', () => {
  test.each(
    redCases('empty-table', [
      'truncate t;',
      'truncate table only t;',
      'delete from t;',
      'delete from t returning (select 1 where true);',
      'with x as (delete from t returning id) select id from x where true;',
      'with b as (select 1) delete from t;',
    ]),
  )('migration-safety/AC-13: red without a schema change: $sql', ({ body, errors }) => {
    expect(check(up(...body))).toStrictEqual(expected(errors));
  });

  test('migration-safety/AC-13: green: delete with a where, alone', () => {
    expect(check(up('delete from t where a = 1;'))).toStrictEqual([]);
  });
});

describe('migration-safety/AC-14: dynamic SQL', () => {
  test.each(
    redCases('dynamic-sql', [
      'do $$ begin null; end $$;',
      "do language plpgsql $$ begin execute 'drop table t'; end $$;",
      'prepare p as select 1;',
      'execute p;',
    ]),
  )('migration-safety/AC-14: red: $sql', ({ body, errors }) => {
    expect(check(up(...body))).toStrictEqual(expected(errors));
  });
});

const FREE_DEFAULTS = [
  'null',
  'true',
  'false',
  '0',
  '-1',
  '+1.5',
  "'x'",
  "'x'::text",
  "cast('1' as int)",
  "date '2026-01-01'",
  "'{}'::jsonb",
  "'{}'::text[]",
  '0::numeric(10,2)',
  "'a'::app.kind",
  'now()',
  'transaction_timestamp()',
  'statement_timestamp()',
  'pg_catalog.now()',
  'pg_catalog.transaction_timestamp()',
  'pg_catalog.statement_timestamp()',
  'current_timestamp',
  'current_date',
  'current_time',
  'localtimestamp',
  'localtime',
  "'1'::double precision",
  "'x'::character varying(20)",
  "'2026-01-01'::timestamp with time zone",
  "'2026-01-01'::timestamp without time zone",
];

describe('migration-safety/AC-15: a new column that rewrites the table', () => {
  test.each(
    redCases('column-rewrite', [
      'alter table t add column a uuid default gen_random_uuid();',
      'alter table t add column a timestamptz default clock_timestamp();',
      "alter table t add column a timestamptz default now() + interval '1 day';",
      'alter table t add column a int default app.f();',
      'alter table t add column a int default (1);',
      'alter table t add column a text[] default array[]::text[];',
      'alter table t add column a serial;',
      'alter table t add column a bigserial;',
      'alter table t add column a smallserial;',
      'alter table t add column a serial2;',
      'alter table t add column a serial4;',
      'alter table t add column a serial8;',
      'alter table t add column a int generated always as identity;',
      'alter table t add column a int generated by default as identity;',
      'alter table t add column a int generated always as (a + 1) stored;',
      'alter table t add a bigserial;',
      'alter table t add column if not exists a bigserial;',
    ]),
  )('migration-safety/AC-15: red: $sql', ({ body, errors }) => {
    expect(check(up(...body))).toStrictEqual(expected(errors));
  });

  test.each(FREE_DEFAULTS)('migration-safety/AC-15: green: default %s', (value) => {
    expect(check(up(`alter table t add column a text default ${value};`))).toStrictEqual([]);
    expect(check(up(`alter table t add column a text default ${value} not null;`))).toStrictEqual([]);
  });

  test.each([
    'alter table t add column a int default 1 null;',
    'alter table t add column a int default 1 constraint nn not null;',
    'alter table t add column a int default 1, add column b int;',
    'alter table t alter column a set default gen_random_uuid();',
  ])('migration-safety/AC-15: green: %s', (sql) => {
    expect(check(up(sql))).toStrictEqual([]);
  });

  test.each(
    redCases('constraint', [
      'alter table t add column a int default 1 check (a > 0);',
      'alter table t add column a int default 1 constraint c check (a > 0);',
      'alter table t add column a int default 1 unique;',
      'alter table t add column a int default 1 primary key;',
    ]),
  )('migration-safety/AC-15: a free default before a constraint is no rewrite: $sql', ({ body, errors }) => {
    expect(check(up(...body))).toStrictEqual(expected(errors));
  });
});

// The statements of rules 1 to 7 and 9, without `cascade`, on the table written as `name`. `line` is the line of the
// error within the statement (0 is the first).
const ON_TABLE: readonly { rule: Rule; line: number; sql: (name: string) => string }[] = [
  { rule: 'index', line: 0, sql: (n) => `create index i on ${n} (a);` },
  { rule: 'constraint', line: 0, sql: (n) => `alter table ${n} add constraint c check (a > 0);` },
  { rule: 'constraint', line: 0, sql: (n) => `alter table ${n} add constraint c foreign key (a) references p (id);` },
  { rule: 'constraint', line: 0, sql: (n) => `alter table ${n} add constraint c unique (a);` },
  { rule: 'constraint', line: 0, sql: (n) => `alter table ${n} add constraint c primary key (a);` },
  { rule: 'constraint', line: 0, sql: (n) => `alter table ${n} add constraint c exclude using gist (a with =);` },
  { rule: 'constraint', line: 0, sql: (n) => `alter table ${n} add column k int check (k > 0);` },
  {
    rule: 'constraint',
    line: 1,
    sql: (n) => `alter table ${n} add constraint v check (a > 0) not valid;\nalter table ${n} validate constraint v;`,
  },
  { rule: 'drop-or-rename', line: 0, sql: (n) => `drop table ${n};` },
  { rule: 'drop-or-rename', line: 0, sql: (n) => `alter table ${n} drop column a;` },
  { rule: 'drop-or-rename', line: 0, sql: (n) => `alter table ${n} rename to m;` },
  { rule: 'drop-or-rename', line: 0, sql: (n) => `alter table ${n} rename column a to b;` },
  { rule: 'drop-or-rename', line: 0, sql: (n) => `alter table ${n} set schema s;` },
  { rule: 'backfill', line: 0, sql: (n) => `update ${n} set a = 1;` },
  { rule: 'backfill', line: 0, sql: (n) => `insert into ${n} select * from u;` },
  { rule: 'backfill', line: 0, sql: (n) => `delete from ${n} where a = 1;` },
  { rule: 'column-type', line: 0, sql: (n) => `alter table ${n} alter column a type bigint;` },
  { rule: 'not-null', line: 0, sql: (n) => `alter table ${n} alter column a set not null;` },
  { rule: 'empty-table', line: 0, sql: (n) => `truncate ${n};` },
  { rule: 'empty-table', line: 0, sql: (n) => `delete from ${n};` },
  { rule: 'column-rewrite', line: 0, sql: (n) => `alter table ${n} add column r uuid default gen_random_uuid();` },
  { rule: 'column-rewrite', line: 0, sql: (n) => `alter table ${n} add column s serial;` },
];

const CREATE_N = 'create table n (id int);';

describe('migration-safety/AC-16: a table made here is new', () => {
  test.each(ON_TABLE.flatMap((entry) => ['n', 'N', '"n"'].map((name) => ({ sql: entry.sql(name) }))))(
    'migration-safety/AC-16: green: $sql',
    ({ sql }) => {
      expect(check(up(CREATE_N, sql))).toStrictEqual([]);
    },
  );

  // Drop and rename take the name away, so they are left to the cases above.
  const rest = ON_TABLE.map((entry) => entry.sql('n')).filter((sql) => !/drop table|rename to|set schema/.test(sql));

  test.each([
    'create table n (id int);',
    'create unlogged table n (id int);',
    'create temp table n (id int);',
    'create temporary table n (id int);',
    'create table n as select 1 as id;',
    'create table "n" (id int);',
    'create table N (id int);',
    'create table n partition of p for values in (1);',
  ])('migration-safety/AC-16: green after %s', (create) => {
    expect(check(up(create, ...rest, 'drop table n;'))).toStrictEqual([]);
  });
});

describe('migration-safety/AC-17: a table that is not new', () => {
  const shifted = (rule: Rule, offset: number): Expected[] => [[rule, FIRST + offset]];
  const situations: readonly { situation: string; table: string; before: string[]; after: string[] }[] = [
    { situation: 'before the create table', table: 'n', before: [], after: [CREATE_N] },
    { situation: 'after if not exists', table: 'n', before: ['create table if not exists n (id int);'], after: [] },
    { situation: 'after drop table n', table: 'n', before: [CREATE_N, 'drop table n;'], after: [] },
    { situation: 'on "N"', table: '"N"', before: [CREATE_N], after: [] },
    { situation: 'on public.n', table: 'public.n', before: [CREATE_N], after: [] },
    { situation: 'after reset search_path', table: 'n', before: [CREATE_N, 'reset search_path;'], after: [] },
  ];
  const cases = situations.flatMap((situation) =>
    ON_TABLE.map((entry) => ({ ...situation, entry, sql: entry.sql(situation.table) })),
  );

  test.each(cases)('migration-safety/AC-17: red $situation: $sql', ({ before, after, sql, entry }) => {
    const errors = shifted(entry.rule, before.length + entry.line);

    expect(check(up(...before, sql, ...after))).toStrictEqual(expected(errors));
  });

  test.each(['reset all;', 'reset schema;', 'set search_path = s;', "set schema 's';"])(
    'migration-safety/AC-17: red after %s',
    (reset) => {
      expect(check(up(CREATE_N, reset, 'drop table n;'))).toStrictEqual(expected(shifted('drop-or-rename', 2)));
    },
  );

  test('migration-safety/AC-17: red: drop table n, t', () => {
    expect(check(up(CREATE_N, 'drop table n, t;'))).toStrictEqual(expected(shifted('drop-or-rename', 1)));
  });
});

describe('migration-safety/AC-17: Postgres folds ASCII only', () => {
  test('migration-safety/AC-17: red: drop table É after create table "é"', () => {
    const sql = up('create table "é" (id int);', 'drop table É;');

    expect(check(sql)).toStrictEqual(expected([['drop-or-rename', FIRST + 1]]));
  });

  test('migration-safety/AC-17: green: the same name in another ASCII case', () => {
    expect(check(up('create table "né" (id int);', 'drop table Né;'))).toStrictEqual([]);
  });
});

describe('migration-safety/AC-18: rename keeps the schema', () => {
  const prelude = ['create table app.n (id int);', 'alter table app.n rename to users;'];

  test('migration-safety/AC-18: green: drop table app.users', () => {
    expect(check(up(...prelude, 'drop table app.users;'))).toStrictEqual([]);
  });

  test.each(['drop table users;', 'drop table app.n;'])('migration-safety/AC-18: red: %s', (sql) => {
    expect(check(up(...prelude, sql))).toStrictEqual(expected([['drop-or-rename', FIRST + 2]]));
  });
});

describe('migration-safety/AC-19: files share nothing', () => {
  const A = '20300101000000_a.sql';
  const B = '20300102000000_b.sql';
  const both = (first: string, second: string) =>
    migrationSafetyLines([
      { name: A, sql: first },
      { name: B, sql: second },
    ]).toSorted();

  test.each<{ name: string; first: string; second: string; errors: Expected[] }>([
    { name: 'table', first: up(CREATE_N), second: up('drop table n;'), errors: [['drop-or-rename', FIRST]] },
    {
      name: 'reason',
      first: up('-- unsafe-ok(drop-or-rename): gone', 'drop table t;'),
      second: up('drop table t;'),
      errors: [['drop-or-rename', FIRST]],
    },
  ])('migration-safety/AC-19: the $name of the first file does not count', ({ first, second, errors }) => {
    expect(both(first, second)).toStrictEqual(expected(errors, B));
  });

  // Each of these is green in the second file only when nothing carries over; the control shows that one file is red.
  test.each<{ name: string; first: string; second: string; joined: Expected[] }>([
    {
      name: 'function that changes rows',
      first: up(sqlFunction('app.fill', 'update t set a = 1')),
      second: up('alter table t add column b int;', 'select app.fill();'),
      joined: [['backfill', FIRST + 2]],
    },
    {
      name: 'function that changes the schema',
      first: up(plFunction('app.f', 'drop table t')),
      second: up('select app.f();'),
      joined: [['dynamic-sql', FIRST + 1]],
    },
    {
      name: 'schema change',
      first: up('alter table t add column b int;'),
      second: up('update t set a = 1;'),
      joined: [['backfill', FIRST + 1]],
    },
  ])('migration-safety/AC-19: the $name of the first file does not count', ({ first, second, joined }) => {
    const oneFile = up(first.split('\n').slice(3).join('\n'), second.split('\n').slice(3).join('\n'));

    expect(check(oneFile)).toStrictEqual(expected(joined));
    expect(both(first, second)).toStrictEqual([]);
  });
});

// For each rule: the statements before, and the statement that breaks it.
const BREAKS: readonly { rule: Rule; before: string[]; sql: string }[] = [
  { rule: 'index', before: [], sql: 'create index i on t (a);' },
  { rule: 'constraint', before: [], sql: 'alter table t add constraint c check (a > 0);' },
  { rule: 'drop-or-rename', before: [], sql: 'drop table t;' },
  { rule: 'backfill', before: ['alter table t add column b int;'], sql: 'update t set a = 1;' },
  { rule: 'column-type', before: [], sql: 'alter table t alter column a type bigint;' },
  { rule: 'not-null', before: [], sql: 'alter table t alter column a set not null;' },
  { rule: 'empty-table', before: [], sql: 'truncate t;' },
  { rule: 'dynamic-sql', before: [], sql: 'do $$ begin null; end $$;' },
  { rule: 'column-rewrite', before: [], sql: 'alter table t add column b serial;' },
];

const reason = (rule: string) => `-- unsafe-ok(${rule}): the owner asked for it`;

describe('migration-safety/AC-20: a reason covers one rule for one statement', () => {
  test.each(BREAKS)('migration-safety/AC-20: $rule is green with a reason', ({ rule, before, sql }) => {
    expect(check(up(...before, sql))).toStrictEqual(expected([[rule, FIRST + before.length]]));
    expect(check(up(...before, reason(rule), sql))).toStrictEqual([]);
    expect(check(up(...before, reason(rule), '-- another line', sql))).toStrictEqual([]);
    expect(check(up(...before, '-- another line', reason(rule), sql))).toStrictEqual([]);
  });

  test('migration-safety/AC-20: the reason stands above the first line of a longer statement', () => {
    const sql = up(reason('drop-or-rename'), 'alter table t', '  drop column a;');

    expect(check(up('alter table t', '  drop column a;'))).toStrictEqual(expected([['drop-or-rename', FIRST]]));
    expect(check(sql)).toStrictEqual([]);
  });

  const two = 'alter table t add column a serial unique;';

  test.each<{ given: Rule; kept: Rule }>([
    { given: 'constraint', kept: 'column-rewrite' },
    { given: 'column-rewrite', kept: 'constraint' },
  ])('migration-safety/AC-20: a reason for $given keeps the error of $kept', ({ given, kept }) => {
    expect(check(up(reason(given), two))).toStrictEqual(expected([[kept, FIRST + 1]]));
  });

  test('migration-safety/AC-20: two rules take two lines', () => {
    expect(check(up(reason('constraint'), reason('column-rewrite'), two))).toStrictEqual([]);
    expect(check(up(two))).toStrictEqual(
      expected([
        ['constraint', FIRST],
        ['column-rewrite', FIRST],
      ]),
    );
  });

  test('migration-safety/AC-20: a next statement with the same rule stays red', () => {
    const sql = up(reason('drop-or-rename'), 'drop table t;', 'drop table u;');

    expect(check(sql)).toStrictEqual(expected([['drop-or-rename', FIRST + 2]]));
  });
});

describe('migration-safety/AC-21: a bad reason', () => {
  const drop = 'drop table t;';
  const ok = reason('drop-or-rename');
  // `bad` and `broken` are offsets from the first line; `broken` is where `drop table t` (or the alter) starts.
  const cases: readonly { name: string; body: string[]; bad: number; broken?: number }[] = [
    { name: 'empty reason', body: ['-- unsafe-ok(drop-or-rename):', drop], bad: 0, broken: 1 },
    { name: 'a reason of spaces', body: ['-- unsafe-ok(drop-or-rename):    ', drop], bad: 0, broken: 1 },
    { name: 'no colon', body: ['-- unsafe-ok(drop-or-rename)', drop], bad: 0, broken: 1 },
    { name: 'an unknown rule', body: ['-- unsafe-ok(drop): gone', drop], bad: 0, broken: 1 },
    { name: 'no form at all', body: ['-- this is unsafe-ok', drop], bad: 0, broken: 1 },
    { name: 'a rule the statement does not break', body: [reason('index'), drop], bad: 0, broken: 1 },
    { name: 'a statement that breaks nothing', body: [ok, 'select 1;'], bad: 0 },
    { name: 'a blank line below it', body: [ok, '', drop], bad: 0, broken: 2 },
    { name: 'a block comment', body: ['/* unsafe-ok(drop-or-rename): gone */', drop], bad: 0, broken: 1 },
    { name: 'behind the code of the statement', body: [`${drop} ${ok}`], bad: 0, broken: 0 },
    { name: 'behind other code', body: [`select 1; ${ok}`, drop], bad: 0, broken: 1 },
    { name: 'inside the statement', body: ['alter table t', ok, 'drop column a;'], bad: 1, broken: 0 },
    { name: 'below the statement', body: [drop, ok], bad: 1, broken: 0 },
    { name: 'a statement that is not first on its line', body: [ok, `select 1; ${drop}`], bad: 0, broken: 1 },
  ];

  test.each(cases)('migration-safety/AC-21: $name', ({ body, bad, broken }) => {
    const errors: Expected[] = [['bad-reason', FIRST + bad]];
    if (broken !== undefined) errors.push(['drop-or-rename', FIRST + broken]);

    expect(check(up(...body))).toStrictEqual(expected(errors));
  });
});

describe('migration-safety/AC-22: unreadable', () => {
  test.each([
    { name: 'an unterminated string', broken: "select 'abc;" },
    { name: 'an unterminated quoted name', broken: 'select "abc;' },
    { name: 'an unterminated comment', broken: '/* abc' },
    { name: 'an unterminated dollar quote', broken: 'select $$ abc;' },
    { name: 'a mention of backslash_quote', broken: 'set backslash_quote = on;' },
    { name: 'a mention of standard_conforming_strings', broken: 'set standard_conforming_strings = off;' },
  ])('migration-safety/AC-22: $name, also with an unsafe-ok in the file', ({ broken }) => {
    expect(check(up(broken))).toStrictEqual(expected([['unreadable', FIRST]]));
    expect(check(up(reason('drop-or-rename'), 'drop table t;', broken))).toStrictEqual(
      expected([['unreadable', FIRST + 2]]),
    );
  });
});

describe('migration-safety/AC-23: only what runs counts', () => {
  test.each([
    { name: 'a line comment', sql: up('-- drop table t', 'select 1;') },
    { name: 'a block comment', sql: up('/* drop table t */', 'select 1;') },
    { name: 'a string', sql: up("select 'x; drop table t';") },
    { name: 'a comment string', sql: up("comment on table u is 'drop table t';") },
    { name: 'a function that is not called', sql: up(plFunction('app.f', 'drop table t')) },
    { name: 'the down section', sql: up('select 1;', '-- migrate:down', 'drop table t;') },
  ])('migration-safety/AC-23: green in $name', ({ sql }) => {
    expect(check(sql)).toStrictEqual([]);
  });

  test('migration-safety/AC-23: red under -- migrate:up transaction:false', () => {
    const sql = ['-- migrate:up transaction:false', '-- a leading comment', '', 'drop table t;'].join('\n');

    expect(check(sql)).toStrictEqual(expected([['drop-or-rename', FIRST]]));
  });
});

describe('migration-safety/AC-24: the literal messages', () => {
  test.each<{ kind: Kind; body: string[]; line: number }>([
    ...BREAKS.map(({ rule, before, sql }) => ({ kind: rule, body: [...before, sql], line: before.length })),
    { kind: 'bad-reason', body: [reason('index'), 'select 1;'], line: 0 },
    { kind: 'unreadable', body: ["select 'abc;"], line: 0 },
  ])('migration-safety/AC-24: the message of $kind', ({ kind, body, line }) => {
    expect(check(up(...body))).toStrictEqual(expected([[kind, FIRST + line]]));
  });
});

// The files that pnpm new:resource reads, from the unchanged template (like check-migrations-form.test.ts).
const NEEDED = [
  '.prettierrc.json',
  'db/ids.json',
  'db/migrations',
  'src/shared/permissions.ts',
  'src/shared/permissions.test.ts',
  'src/shared/contracts/index.ts',
  'src/shared/limits.ts',
  'src/api/app.ts',
  'src/web/copy/ui.ts',
  'src/web/lib/nav.ts',
  'src/web/routes.test.tsx',
  'docs/operations/privacyregister.md',
];

test('migration-safety/AC-25: the migration of pnpm new:resource is green', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'migration-safety-resource-'));
  try {
    for (const file of NEEDED) cpSync(file, path.join(root, file), { recursive: true });
    mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
    writeFileSync(path.join(root, 'docs/specs/invoices.md'), '---\nstatus: approved\nnamespace: invoices\n---\n');
    const result = await plan(root, 'invoices', { roles: ['user'], now: new Date('2000-01-01T00:00:00Z') });
    const migration = result.files.find(({ filePath }) => /^db\/migrations\/\d{14}_invoices\.sql$/.test(filePath));

    expect(migration?.content).toContain('create table public.invoices');
    // Spec page-buttons: the index of the sort orders takes the place of the one on owner_id alone.
    expect(migration?.content).toContain('create index invoices_owner_created_idx');
    expect(
      migrationSafetyLines([{ name: path.posix.basename(migration?.filePath ?? ''), sql: migration?.content ?? '' }]),
    ).toStrictEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('migration-safety/AC-26: the committed roles register migration has one error, constraint on line 152', () => {
  const name = '20261114120000_roles_register.sql';
  const sql = readFileSync(path.join('db/migrations', name), 'utf8');

  expect(migrationSafetyLines([{ name, sql }])).toStrictEqual(expected([['constraint', 152]], name));
});
