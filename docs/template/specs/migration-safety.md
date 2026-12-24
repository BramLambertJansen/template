---
status: approved
namespace: migration-safety
---

# Migration safety: no migration that locks or loses data in a filled database

## Goal

A new migration that would lock or lose data in a filled production database turns `pnpm check:migrations` red, unless the
migration itself gives a reason. App builders (agents) then no longer depend on what they remember.

Route: ultra (data loss, a safeguard). It is a stricter check, so it needs no ADR (R-PRIN-09). Decided by the owner on the plan
card of 23 December 2026: extend the existing check, no new tool, and the seven cases behind rules 1 to 7.

## Roles and who sees what

- Tester: the new tests before the build. Existing tests, fixtures and migrations stay unchanged.
- Developer: `scripts/kit/migration-safety.mjs` and its two readers, the call in `scripts/kit/check-migrations.mjs`, `.kit/starter.json` and the docs.
- Reviewer and owner judge whether a written reason is good; the check only sees that there is one.

## Data changes (with grants)

No migration, table, grant or policy. Only a static check in `pnpm check:migrations`.

### What is read

- Only migrations **added** since the comparison point (`vergelijkingspunt`, `ouderToegevoegd`). In an app, one that is unchanged in the
  template is exempt (`inTemplate`): the app may not change it. The template ref is read only when an added migration has an error.
- Only the up section (`upDeel`), read with `lexPostgres` and split at `;`. The text in the body of a `create function` or
  `create procedure` does not run then, so it is free; rules 4 and 8 say when a call counts.
- One error per rule per statement, on the line where the statement starts.

### Rules

"Existing" is every table that is not new; "new" is defined below. Rules 8 and 9 are not on the plan card (OV-1, OV-2).

| # | Rule id | Refused at the top level of the up section |
|---|---|---|
| 1 | `index` | `create [unique] index` on an existing table without `concurrently` |
| 2 | `constraint` | On an existing table: (a) `add [constraint …] check` or `foreign key` without `not valid`; (b) `add … unique` or `primary key` not directly followed by `using index`; (c) `add … exclude`; (d) `validate constraint` after any other `alter table` action on that table in the same migration; (e) `add [column] [if not exists]` with an inline `check`, `unique` or `primary key`, or with `references` together with `default` |
| 3 | `drop-or-rename` | On an existing table: `drop table`, `drop [column]`, `rename to`, `rename [column]`, `set schema`. Always: `drop schema`, `alter schema … rename`, `drop owned`, and every statement that starts with `drop` and has `cascade` (`alter table … drop constraint … cascade` is free: it takes no rows or columns) |
| 4 | `backfill` | In a migration with a schema change: (a) `update`, `merge`, `delete` with `where`, or `insert` other than `values`/`default values`, on an existing table; (b) a call of a function made here with the word `insert`, `update`, `delete` or `merge` in its body |
| 5 | `column-type` | `alter [column] … [set data] type` on an existing table |
| 6 | `not-null` | `alter [column] … set not null` on an existing table |
| 7 | `empty-table` | `truncate` of an existing table or with `cascade`; `delete` on an existing table without a `where` of its own |
| 8 | `dynamic-sql` | `do`, `prepare` and `execute`; and, with or without a schema change, a call of a function made here with the word `create`, `alter`, `drop`, `truncate` or `execute` in its body |
| 9 | `column-rewrite` | `add [column] [if not exists]` on an existing table with type `serial`, `bigserial` or `smallserial` (or `serial2`, `serial4`, `serial8`), with `generated`, or with a `default` that is not free (the `default` of `on delete set default` is none) |

- **Row change** (4a, 7): the word counts as the first of the statement, of a part between parentheses, or after the list of a `with`. So
  `for update` and `on conflict do update` do not count.
- **Schema change** (4), before or after the row change: `create`, `alter` or `drop` of a `table`, `index`, `policy` or `trigger`, with every action of
  `alter table`, also row level security and `owner to`. On an existing table these keep a lock until commit; policy, RLS and
  owner statements take ACCESS EXCLUSIVE, so nobody can even read. Functions, views, grants, comments and `create temp table` are none.
- **Call** (4b, 8): the name followed by `(` in a statement that starts with `select`, `with`, `call`, `values`, `insert`, `update`, `delete` or `merge`, or in
  a `create table … as`. "Made here" is an earlier `create [or replace] function` or `procedure` in this file; its body is the quoted text, or from `begin
  atomic` up to its closing `end`. A word is a whole word: `updated_at` is not `update`. Rule 4b exists because an `update` by the migrator on a table with forced RLS and no policy for it changes 0 rows, so a
  real backfill goes through a function (R-DB-08): the policy in an earlier migration, the function and its call in one of their own.
- **Free default** (9): `null`, `true`, `false`, a number with or without a sign, a string; such a literal as `<literal>::<type>`, `cast(<literal> as
  <type>)` or `<type> '…'`, where a type may have a schema, a length, `[]` and more words (`double precision`, `timestamp with time zone`); `now()`, `transaction_timestamp()`, `statement_timestamp()`, also with `pg_catalog.`; `current_timestamp`, `current_date`, `current_time`,
  `localtimestamp`, `localtime`. It is followed by the end of the action or by `not null`, `null`, `constraint`, `check`, `unique`, `primary key` or `references`. Everything else is
  red, also `(1)`, `array[]::text[]` and a stable function of the app that would not rewrite the table.

**New table**: made earlier in the same file by `create [unlogged | temp | temporary] table`, also `as` and `partition of`.
Not new, because it may exist already or is not recognized: `if not exists`, `select … into`, materialized views.

- Names compare as Postgres folds them: `Foo` is `foo`, `"Foo"` is not. Where a match makes a statement free (a new table), the whole name
  must match: `foo` and `public.foo` do not, because the check does not resolve the search path. Where a match makes it red (a function
  made here, the table in 2d), the last part is enough when either side has no schema.
- A top-level `set` or `reset` that names `search_path`, `schema` or `all` makes every unqualified new name existing again.
- `drop table` removes the name; `rename to` moves it within its schema. A list (`drop table a, b`) is free only when every table is new.
- `only (t)` and `U&"t"` are read as names. A `U&` name is never new and matches the call of any function made here. An `alter table` whose table name cannot be
  read is red (`drop-or-rename`).

### Reason

`-- unsafe-ok(<rule>): <reason>` covers that one rule for that one statement. It stands on a line of its own, in the
unbroken run of `--` lines that ends directly above the line where the statement starts, and that statement is the first on its
line. Several rules need several lines. Every other comment with `unsafe-ok` is an error: empty reason, unknown rule, wrong
place, or a rule the statement does not break.

## Routes and error codes

n/a — no API route, permission or error code; only a check in the kit.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/check-migrations.mjs` — `migratieVormRegels` (pure function over `{ naam, sql }[]`), `tokenStatements`, and `volgorde` for
  the template exemption with `templateOntbreekt`.
- `test/rails/check-migrations-vorm.test.ts` — literal messages, both sides per rule, the generator output.
- `test/rails/template-repo-check-migrations.test.ts` — an app repo with and without a template ref, the CLI with a redirected fetch.

## Reuse and UX

- Existing components: `lexPostgres`, `upDeel`, `ouderToegevoegd`, `inTemplate`, `isTemplate`. New: `scripts/kit/migration-safety.mjs` with one export,
  `migrationSafetyLines(files)`, `files: { naam, sql }[]`, returning `string[]`; it reads statements with `scripts/kit/migration-statements.mjs` and the actions of `alter table` with `scripts/kit/migration-columns.mjs`. It imports nothing from `check-migrations.mjs` (no cycle).
- States, focus order and keyboard: n/a, no screen.
- All visible text verbatim. A rule: `db/migrations/<file>:<line>: <what>; allowed: <safe form>, or a reason directly above the
  statement: -- unsafe-ok(<rule>): <reason> (R-DB-07)`, with `<rule>` filled in.

| Rule | `<what>` | `<safe form>` |
|---|---|---|
| `index` | `create index without concurrently blocks every write to an existing table until the index is built` | `create index concurrently as the only statement of its own migration, which starts with -- migrate:up transaction:false (Postgres refuses it with 25001 in any other form)` |
| `constraint` | `this constraint makes Postgres check every row of an existing table while writes wait` | `check or foreign key: add constraint … not valid, and validate constraint in a later migration; unique or primary key: create unique index concurrently in its own migration, then add constraint … using index; exclude has no safe form and needs a reason; on a new column: add the column first, without the constraint` |
| `drop-or-rename` | `dropping or renaming a column or table, also through cascade, loses data or breaks the version that still runs` | `add the new one, move code and rows, and drop the old one in a later release with a reason` |
| `backfill` | `changing existing rows in the same migration as a schema change, also a policy, trigger or RLS action, holds its locks until the last row is done` | `the row change in a migration of its own, with the policy it needs in an earlier one (R-DB-08)` |
| `column-type` | `changing a column type can rewrite the whole table while nobody can read it` | `add a new column, copy the rows in a migration of its own, and drop the old column in a later release with a reason` |
| `not-null` | `set not null reads the whole table while nobody can use it` | `add constraint … check (<column> is not null) not valid, validate constraint in a later migration, then set not null with a reason that names that constraint` |
| `empty-table` | `truncate, or delete without where, removes every row` | `delete with a where, in a migration of its own` |
| `dynamic-sql` | `do, prepare, execute, or a call of a function made here that runs create, alter, drop, truncate or execute, hides SQL from this check` | `the statements written out in the migration` |
| `column-rewrite` | `this new column makes Postgres rewrite the whole table while nobody can read it, or this check cannot tell` | `add the column without a default, then alter column … set default, and fill the existing rows in a migration of its own; free defaults are a literal, now() and current_timestamp; serial and generated need a reason` |

- A bad reason: `db/migrations/<file>:<line>: this unsafe-ok covers nothing; allowed: -- unsafe-ok(<rule>): <reason> directly above a
  statement that breaks that rule, with <rule> one of index, constraint, drop-or-rename, backfill, column-type, not-null, empty-table,
  dynamic-sql, column-rewrite (R-DB-07)`.
- Unreadable: `db/migrations/<file>:<line>: the check cannot read this migration; allowed: every quote and comment closed, and no mention
  of standard_conforming_strings or backslash_quote (R-DB-07)`. No reason lifts this.

## Acceptance criteria

"Red" is exactly the error of that rule on the line of the statement; "green" is an empty list. `t` is an existing table.

- **migration-safety/AC-1** — `create index i on t`, `create unique index`, an index without a name and `create index if not exists i on only t` are red
  (`index`); with `concurrently` green, also next to another statement. Test: `test/rails/migration-safety.test.ts`
- **migration-safety/AC-2** — On `t`, `add constraint … check` and `foreign key` are red (`constraint`), with `not valid` green; `unique` and `primary
  key` are red, also as `unique (a) using index tablespace x`, with `unique using index i` green; `exclude` is red. Test:
  `test/rails/migration-safety.test.ts`
- **migration-safety/AC-3** — `validate constraint` on `t` after `add constraint … not valid` or `add column` on `t` in the same file is red (`constraint`), also
  when one of them says `public.t`; alone, or after another `validate constraint`, it is green. Test: `test/rails/migration-safety.test.ts`
- **migration-safety/AC-4** — `alter table t add column` with an inline `check`, `unique` or `primary key`, or with `default 1 references p (id)`, also with `on
  delete set default` as the only `default`, is red (`constraint`), also written as `add a` and `add column if not exists a`; plain, `not null default 0` and `references p (id)` are green. Test:
  `test/rails/migration-safety.test.ts`
- **migration-safety/AC-5** — `drop table t`, `drop table if exists t`, and on `alter table t` or `alter table if exists only t`: `drop column a`, `drop column if exists
  a`, `drop a`, `rename to`, `rename column a to b`, `rename a to b` and `set schema` are red (`drop-or-rename`), also as the second action; `drop constraint`, `alter column a
  drop default`, `alter column a drop not null` and `rename constraint` are green, and so is `drop constraint c cascade`. Test: `test/rails/migration-safety.test.ts`
- **migration-safety/AC-6** — `drop schema s`, `alter schema s rename to z`, `drop owned by r` and `cascade` on `drop type`, `drop domain`, `drop
  extension` and `drop function` are red (`drop-or-rename`); `drop function f()` and `drop trigger g on t` without `cascade` are green. Test:
  `test/rails/migration-safety.test.ts`
- **migration-safety/AC-7** — `update t`, `insert into t select`, `merge into t`, `delete from t where` and `with x as (update t … returning id) select` are
  red (`backfill`) next to each kind of schema change, before or after it: `alter table t add column`, `alter table t enable row level security`, `create policy … on t`,
  `create trigger … on t`, `create table`. They are green alone and next to only a function, view, grant, comment or `create temp table`. The same row change after the list of a `with` is red too. Test:
  `test/rails/migration-safety.test.ts`
- **migration-safety/AC-8** — Next to a schema change these are green: `insert into t values`, also with a quoted column (`"userId"`) or `on conflict (id) do update set`, `select id from t for
  update` and `with x as (select id from t for update) select`. Test: `test/rails/migration-safety.test.ts`
- **migration-safety/AC-9** — Next to a schema change, `select app.fill()` is red (`backfill`) when this file makes `app.fill` with an `update` in its body, also with `create or replace`, when one
  side says `fill`, when the word is only in `for update`, and with a `begin atomic` body. It is green when the body only reads (`updated_at`, `created_at`), without a schema
  change, and when only `alter function`, `grant` or `revoke` names it. Test: `test/rails/migration-safety.test.ts`
- **migration-safety/AC-10** — Without a schema change, `select app.f()` is red (`dynamic-sql`) when this file makes `app.f` with `drop table t`, `alter table`, `create`, `truncate`
  or `execute` in its body, also with `create or replace` and when one side says `f`; making `app.f` without a call is green. Test: `test/rails/migration-safety.test.ts`
- **migration-safety/AC-11** — `alter table t alter column a type bigint` and `alter a set data type bigint` are red (`column-type`); `alter column a
  set default 1` is green. Test: `test/rails/migration-safety.test.ts`
- **migration-safety/AC-12** — `alter table t alter column a set not null` is red (`not-null`); `drop not null` is green. Test:
  `test/rails/migration-safety.test.ts`
- **migration-safety/AC-13** — `truncate t`, `truncate table only t`, `delete from t`, `delete from t returning (select 1 where true)` and `with x as (delete
  from t returning id) select id from x where true` are red (`empty-table`) without a schema change too; `delete from t where a = 1` alone is
  green. Test: `test/rails/migration-safety.test.ts`
- **migration-safety/AC-14** — `do $$ … $$`, `prepare` and `execute` are red (`dynamic-sql`). Test: `test/rails/migration-safety.test.ts`
- **migration-safety/AC-15** — On `t`, `add column` with `default gen_random_uuid()`, `clock_timestamp()`, `now() + interval '1 day'` or `app.f()`, with `serial`, `generated always as
  identity` or `generated always as (a + 1) stored` is red (`column-rewrite`), also as `add a bigserial` and `add column if not exists a bigserial`; every form under "Free default" is green, also before `not null`, with `'{}'::jsonb`, `'{}'::text[]`, `0::numeric(10,2)` and `'a'::app.kind`, and so is
  `alter column a set default gen_random_uuid()`. Test: `test/rails/migration-safety.test.ts`
- **migration-safety/AC-16** — After `create table n`, also `unlogged`, `temp`, `as` and quoted, every statement of rules 1 to 7 and 9 on `n` without `cascade` is
  green, also as `N` or `"n"`. Test: `test/rails/migration-safety.test.ts`
- **migration-safety/AC-17** — The same statements are red before the `create table n`, after `create table if not exists n`, after `drop table n`, on `"N"` or
  `public.n`, after `reset search_path`, and in `drop table n, t`. Test: `test/rails/migration-safety.test.ts`
- **migration-safety/AC-18** — After `create table app.n` and `alter table app.n rename to users`, `drop table app.users` is green; `drop table users` and `drop table app.n` are
  red. Test: `test/rails/migration-safety.test.ts`
- **migration-safety/AC-19** — Two files in one call share nothing: a table, function, schema change or reason in the first does not count in the
  second. Test: `test/rails/migration-safety.test.ts`
- **migration-safety/AC-20** — For each of the nine rules a statement that breaks it is green with `-- unsafe-ok(<rule>): <reason>` directly above, also with another
  `--` line between them. A statement that breaks two rules with one reason keeps the error of the other rule, and a next statement with the
  same rule stays red. Test: `test/rails/migration-safety.test.ts`
- **migration-safety/AC-21** — An `unsafe-ok` with an empty reason, an unknown rule, a rule the statement does not break, a blank line below it, in a
  `/* */` comment, behind code or inside the statement gives the bad-reason error on its line; a broken rule there stays red
  too. Test: `test/rails/migration-safety.test.ts`
- **migration-safety/AC-22** — An unterminated quote, comment or dollar quote, or a mention of `backslash_quote`, gives the unreadable error, also with an
  `unsafe-ok` in the file. Test: `test/rails/migration-safety.test.ts`
- **migration-safety/AC-23** — `drop table t` as text in a comment, a string, the body of a function that is not called or after `-- migrate:down` gives no
  error from `migrationSafetyLines`; under `-- migrate:up transaction:false` it is red as usual. Test: `test/rails/migration-safety.test.ts`
- **migration-safety/AC-24** — The messages are literally those under "Reuse and UX", one per rule plus the bad-reason and unreadable ones. Test:
  `test/rails/migration-safety.test.ts`
- **migration-safety/AC-25** — The migration that `pnpm new:resource` writes is green. Test: `test/rails/migration-safety.test.ts`
- **migration-safety/AC-26** — The committed `20261114120000_roles_register.sql`, given to `migrationSafetyLines`, has exactly one error: `constraint` on line
  152. Test: `test/rails/migration-safety.test.ts`
- **migration-safety/AC-27** — `migratieOordeel` is red on an added migration with `drop table t`. Test: `test/rails/migration-safety-added.test.ts`
- **migration-safety/AC-28** — `migratieOordeel` gives no error for that file when it is already in the comparison point, or when the comparison point has no
  migrations at all. Test: `test/rails/migration-safety-added.test.ts`
- **migration-safety/AC-29** — In an app, an added migration with an error, older or newer than the newest existing one, is green when the template ref has it
  with the same name and content, and red when the content differs. In the template itself it is red. Test:
  `test/rails/migration-safety-added.test.ts`
- **migration-safety/AC-30** — In an app without a readable template ref, an added migration with an error gives `templateOntbreekt: true` and keeps
  its errors; the CLI then fetches the template and is green when the file is unchanged there. A newer added migration without an error
  fetches nothing. Test: `test/rails/migration-safety-added.test.ts`
- **migration-safety/AC-31** — `files` in `.kit/starter.json` names `scripts/kit/migration-safety.mjs`. Test:
  `test/rails/migration-safety-added.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| `create index concurrently` in the default transaction or next to another statement | green here (AC-1); Postgres refuses it with 25001 on the first `pnpm db:migrate` and in CI | — |
| `-- migrate:up transaction:false` | same rules (AC-23): dbmate sends the section as one query, so Postgres still runs it as one transaction | — |
| A table made in an earlier added migration of the same PR | existing (AC-19) | — |
| A function that fills only a table made here, such as a register function, called in that file | red (`backfill`): the check does not read which table a body changes; a reason lifts it | — |
| A word of 4b or 8 in a comment or string in the body of a called function | red: the word counts; a reason lifts it | — |
| Later statements in a `begin atomic … end` body | split at `;`, so they count as top level: a possible false alarm | — |
| A new file that git does not track yet | not seen, as in the order rule; `git add` it first. CI sees the commit | — |

### Known limits

The check reads text, not an SQL tree, and does not know how full a table is. The best known forms that it does not see:

- `delete` without `where` in the body of a called function; a function made in an earlier migration, or only called by another function;
  `where true`; `explain analyze`; `copy`; a call in `create materialized view … as`; `set_config('search_path', …)`;
  a function made here that a trigger runs, that is renamed before the call, or that is called with a database name; a temporary table that hides an existing one after
  `discard temp` or `commit`.
- `drop extension` without `cascade`, which takes the tables of the extension along; an `update` or a `merge … then delete` in a migration of its own that wipes values.
- `add column` with a domain as its type (it can rewrite the table), a constraint on a domain, `alter column … set expression`, `create table … partition
  of` or `attach partition` on an existing parent, `attach partition` of an existing table to a new parent, `detach partition`, `reindex`, `cluster`, `set logged`, `set unlogged`, `set access method`, `set tablespace`, `lock table`, `create rule`; `validate constraint` after a policy or trigger statement.
- `add primary key using index` on a column that is not yet `not null` reads the whole table.
- An app made from the starter has no `.claude/gates.json`, so it counts as the template (`isTemplate`) and the exemption does not apply. Every kit migration of today
  passes in the version the app starts with; a later kit migration that breaks a rule carries its own reason. It would be stuck only when a later kit adds a rule
  that a kit migration it has not taken yet breaks. That belongs to ticket 58 (`.kit/owned.json` as the source of what is the kit's).

## Also affects

- `scripts/kit/gates.mjs`: the description of `check:migrations` adds "an added migration that locks or loses data in a filled database gives a
  reason (spec migration-safety)". The success line of `check-migrations.mjs` adds "no added migration that locks or loses data without a
  reason"; its head comment names the rule.
- `docs/framework.md` R-DB-07, after "expand/contract": "an added migration that locks or loses data in a filled database gives a reason in the
  file, `-- unsafe-ok(<rule>): <reason>` (`check:migrations`)". The same text literally in `.claude/rules/database.md` (mirror). "Enforced by" in §6 and "Built" in
  `.claude/rules/database.md` name the check. R-DB-08 stays as it is: it asks for a policy and a function and does not say in which migration.
- `docs/nieuwe-app.md`, the table "A red check during a template update": a row for this error on an own migration (safe form or reason) and on
  a template migration (`git fetch --no-tags template main`, never change it).
- `docs/template-changelog.d/`: a fragment, with under "Bij een update" that an app's own migration that is not merged yet can turn red.
- `docs/roadmap.md`, "Migrations without dynamic SQL in a `do` block": closes with rule 8, which refuses every `do` in an added migration, also with an
  `execute`; a written reason lifts it. `docs/template/specs/migratiepoorten.md`, "Known limits": the sentence on refusing `execute` in a `do` block points here. If the
  owner refuses OV-1, both stay as they are.
- `docs/plans/backlog/framework-refactor-tickets/58-kit-migrations-in-an-app.md`: a line that the exemption of this check follows `.kit/owned.json` too.
- `.kit/starter.json`: only the three modules in `files`; the class is there already (`scripts/**` is `kit`). `starter/package.json` and the starter CI already run
  `check:migrations`.
- `.kit/floor.json`: no titles. The floor list proves ten fixed outcomes (floor-list/AC-1), all about security, landing or agent limits; downtime and lost rows are none
  of them, and the migration tests already listed there guard RLS and committed migrations.
- Checks: `check:migrations`. Unchanged: `check:secdef`, `test:db`, `test/security/resources.ts`, permissions, `scripts/kit/templates/migratie.sql.tmpl`,
  `scripts/kit/migratie-volgorde.mjs`, `.claude/skills/migration/SKILL.md` (the message itself says what is allowed).
- Living specs: `migratiepoorten` and `template-update` keep their criteria. A safe form in two migrations takes two PRs where a PR holds at most
  one new migration (`docs/operations/agent-doorloop.md`).

## Out of scope

- Judging table size or whether a reason is good; a new tool such as squawk.
- Migrations already on `main`, and changing any of them.
- `add column … not null` without a default: Postgres itself refuses it on a filled table, and nothing is lost.

## Test plan

- The developer first stubs `migrationSafetyLines` with its final signature (returns `[]`), so that the tester's tests fail on an assertion. The green
  sides of the criteria, AC-8, AC-16, AC-25 and AC-28 pass on the stub: they guard against false alarms.
- `pnpm exec vitest run test/rails test/scripts/starter-manifest.test.ts`, then `pnpm check:migrations`, `pnpm typecheck`, `pnpm lint`, `pnpm ratchet`.
- Existing tests that drive `migratieOordeel` or the CLI add only `create table` or `select` migrations, so they stay green unchanged.
- Measured on Postgres 16 while writing: the lock of every policy, RLS, owner and trigger statement (`pg_locks`) and after `not valid`; which `add column` forms
  scan or rewrite the table (AC-4, AC-15); that `not valid` is refused on unique and exclude; that `drop function … cascade` and `drop domain … cascade`
  take columns along; 0 rows for an `update` under forced RLS.

## Open questions

- **OV-1** — Rule 8 goes beyond the plan card: may the check refuse every `do`, `prepare`, `execute` and hidden schema change in a called function without a
  reason? Without it, any other rule can be passed unseen. No committed migration does this. It replaces
  the owner's choice of 1 December 2026 not to refuse `execute` in a `do` block yet (`docs/roadmap.md`). Recommendation: yes; the owner's merge decides.
- **OV-2** — Rule 9 goes beyond the plan card: may the check refuse an `add column` that rewrites the table without a reason? It locks out readers as
  much as rule 5 does. No committed migration does this. Recommendation: yes; the owner's merge decides.
