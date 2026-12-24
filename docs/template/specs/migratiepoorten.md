---
status: approved # voorstel in deze PR; de merge door de eigenaar is het besluit (ADR 0046)
namespace: migratiepoorten
---

# Migration gates: static and runtime checks without a way around

## Goal

What the database rules promise (R-DB-05, R-DB-07, R-DB-08, R-DB-09, R-DB-14), the existing checks also enforce when a
migration or test goes around the check: via a new schema, a `-- migrate:down` section, a temporary `no force`, a
policy name in a comment, a search_path list or an unqualified name after a comma or `using`. Background: review
the removed review `2026-12-01-solidificeren` (git history) (WP4 and WP5), cross-checked findings with file and line.

This is a stricter check (risk work: RLS and data isolation, R-WORK-04); under R-PRIN-09 and ADR 0046 point 4 that needs
no ADR. Full route: this spec with spec review, a separate tester before the developer, independent review,
owner merge. All checks are hard right away.

## Roles and who sees what

- Tester: failing fixtures and tests in `test/rails/` (new fixture files; existing fixtures stay unchanged,
  R-ROLE-03) and a new pgTAP file `db/tests/migratiepoorten.sql` with probes.
- Developer: the scripts `scripts/kit/check-secdef.mjs`, `scripts/kit/check-migrations.mjs`,
  `scripts/kit/check-policies.mjs`; docs and rule texts. The template `scripts/kit/templates/migratie.sql.tmpl` stays
  unchanged.
- No role, grant or production right changes. Existing migrations and existing tests stay unchanged (R-DB-07, R-TEST-02).

## Data changes (with grants)

No migration, table, grant or policy. Only checks: static in `gate:fast` (check-secdef, check-migrations) and during
`pnpm test:db` (check-policies and pgTAP, all in a rolled-back transaction). Every existing migration in `db/migrations/`
stays green under every new rule; that is itself a criterion (AC-13).

### A — Runtime (pgTAP, `db/tests/migratiepoorten.sql`)

1. **Schema allowlist.** Every schema in `pg_namespace` except `pg_catalog`, `information_schema`, `pg_toast` and temporary
   schemas (`pg_temp_*`, `pg_toast_temp_*`) is `public`, `app`, `better_auth` or `tap`. A migration with
   `create schema billing` makes the invariant fail: otherwise every table and function in that schema escapes the invariants,
   which filter on `public` and `app`. The list is fixed in the template; an app that needs its own schema (e.g. for
   an extension) asks for an app ADR and a template change, not an app list (R-ARCH-01, R-ARCH-07). Probes in other
   pgTAP files (`security.sql`, `schrijfbaarheid.sql`) create schemas in their own rolled-back transaction and are
   therefore not visible.
2. **FK action to the account.** Every foreign key from `public` or `app` to `better_auth."user"` has `confdeltype` `c`
   (cascade) or `n` (set null), as R-DB-14 requires. `references better_auth."user" (id)` without `on delete` fails.
3. **Unique policy names.** A policy name occurs at most once across `public` and `app` together, so that one assert by name
   (R-DB-05) covers exactly one policy.

### B — Static, `pnpm check:migrations` (in `gate:fast`)

4. **No down.** After the down marker a migration contains only comments and whitespace (R-DB-07 "no down"). Applies
   to every file in `db/migrations/`. The check recognizes the marker as dbmate does (`downRegExp` in its
   `pkg/dbmate/migration.go`, the same in 2.36.0 and 2.39.0): at the start of the file or directly after `\n` a `--`,
   optional whitespace and `migrate:down`, then whitespace or the end of the file; also inside a string or body (dbmate
   splits there too). Whitespace is what Go calls `\s`: space, tab, `\n`, `\f` and `\r`, so the marker may continue on the
   next line and a no-break space does not count. The down section starts after the marker and its options, at the first
   `\n` or `\r`. Statements in it are an error; a comment ends at `\n` or `\r`, as in Postgres. A line that looks like
   the marker but is none for dbmate is itself an error: dbmate runs what follows as up, so every rule reads it as up too.
   It looks like the marker when it is `--` or more dashes, `migrate`, `:` and `down`, in upper or lower case, with any
   whitespace before and between them and any text after them; without the `:` only when nothing follows, so that
   `-- migrate down the old rows` stays a comment.
   A migration with `-- migrate:up transaction:false` and `no force row level security` fails: the exception of R-DB-17
   relies on the migration transaction.
5. **No RLS off.** `disable row level security` always fails. `no force row level security` fails, except on
   `app.retention` in exactly the shape of the exception in R-DB-17: `alter table app.retention no force row level security;`,
   then only `insert into app.retention [(<kolom>, …)] values (<waarde>, …)[, (…)]` statements whose values are only
   literals (`'…'`, `null`, `interval '…'`), then `alter table app.retention force row level security;`, in the same
   migration, in that order and without a comment between the first and the last of them (issue #1304, owner decision
   option 2). So no `on conflict`, `select`, `returning`, function call, cast or escape string (`E'…'`): an upsert or a
   function could change an existing retention period inside the window. A backslash in such an insert also fails
   (fail-closed, also inside a string). Outside the window, `no force` and `disable row level security` count as tokens
   and as text in a string or body. The check reads the window from the original
   text with its own lexer that follows the Postgres lexer for comments (nested `/* */`, a `--` comment that ends at
   `\n` or `\r`), strings (`''`, `E'…'` with backslash escapes, a string continued after a newline as in
   `e'x'` newline `'…'`), quoted names, names with `$` (`t$a$`) and dollar quotes; it does not lean on the statement scanner
   of check-secdef, which differs from Postgres there. A migration that sets `standard_conforming_strings` or
   `backslash_quote`, or that the lexer cannot read to the end, fails if it contains `force` (with the R-DB-17 message),
   else if it contains `disable` (with the R-DB-05 message). Upper case, extra
   whitespace and quotes around `"app"` and `"retention"` do not change the verdict.

### C — Static, `pnpm check:secdef` (in `gate:fast`)

6. **Only the up section counts.** Per migration the parser reads only the text before the down marker (same recognition
   as rule 4). A
   `drop function` or `drop view` after it no longer hides a missing owner.
7. **Search_path read in full.** The value after `set search_path =`/`to` is read to the end of the list; only
   exactly `''` is allowed. `set search_path = '', public` fails.
8. **No search_path afterwards.** `alter function|procedure|routine <bekende security definer-functie> … set search_path …`
   (also `= ''`: the value belongs in the definition), `alter … <die functie> … reset search_path` and `alter … <die functie> … reset
   all` fail. A standalone `reset search_path;` at the top level stays allowed: R-DB-13 requires it after the
   `better_auth` tables (`db/migrations/20261009190858_better_auth.sql`, `20261012200000_account_blocking.sql`).
9. **Also after a comma and using.** In a security definer function every table in a comma list after `from` and the table after
   `using` (in `delete … using` and `merge … using`) is checked for a schema, as the first name after `from` is now.

### D — Static, `check-policies` (in `pnpm test:db`)

10. **Only real asserts count.** A policy name counts only as a string literal `'<naam>: …'` in code, read per
    statement (a description on a continuation line counts). Removed before the search: line comments (`--` to the end of the line,
    also after code on the same line) and block comments (`/* … */`). A string literal does not count if the statement calls the function
    `pass`, `skip`, `todo` or `diag` (a fixed exclusion list; every other call, also with a `pg_temp` helper
    as an argument as in `db/tests/files.sql`, counts). A string inside a `$$` body or a `do` block does not count.
    `pgTapStatements` currently returns whole lines without removing comments; the developer adds the removal and keeps the
    existing export and `test/rails/check-policies.test.ts` green.

## Routes and error codes

n/a — no API route, permission or error code; only checks in the kit.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/check-secdef.mjs` — `statements()`/`verwerk()` and the fixtures in `test/rails/fixtures/secdef/` with one file per
  violation and a good one.
- `db/tests/security.sql` — C1 with a catalogue function in `pg_temp`, an empty result as evidence and per rule a probe that
  is caught, within `begin; … rollback;`.
- `scripts/kit/check-policies.mjs` — `pgTapStatements`/`scanRegel` as the basis for reading per statement.

## Reuse and UX

- Existing components: the three scripts and their error lines `<bestand>:<regel>: <wat> ; <wat je doet>` (same shape as now).
- Every new message names the file, the line, the violated norm and the allowed shape, so that an agent does not have to guess.
  The tester records examples of the literal text; shape: `db/migrations/x.sql:7: SQL after -- migrate:down; allowed:
  only comments and whitespace, because a migration has no down (R-DB-07)`.
- States: n/a (no screen).

## Acceptance criteria

- **migratiepoorten/AC-1** — Given the migrated database, then the schema invariant returns an empty list; after
  `create schema invariant_probe_schema` within the test transaction it names exactly that schema. Test:
  `db/tests/migratiepoorten.sql`
- **migratiepoorten/AC-2** — Given the migrated database, then every FK from `public`/`app` to `better_auth."user"` has
  `on delete cascade` or `set null`; a probe table with `references better_auth."user" (id)` without `on delete` is
  caught, with `on delete set null` it is not. Test: `db/tests/migratiepoorten.sql`
- **migratiepoorten/AC-3** — Given the migrated database, then every policy name in `public` and `app` is unique; a second
  probe table with a policy with the same name as an existing one is caught. Test: `db/tests/migratiepoorten.sql`
- **migratiepoorten/AC-4** — A migration with `drop function`, `create table` or another statement after `-- migrate:down` fails
  in check-migrations with file, line and R-DB-07, also with the marker `--migrate:down` without a space; a down section with
  only comments and whitespace is green; `-- migrate:up transaction:false` together with `no force row level security` fails.
  Test:
  `test/rails/check-migrations-vorm.test.ts`
- **migratiepoorten/AC-5** — `alter table public.x disable row level security` fails; `alter table public.x no force row level
  security` fails, also when followed by `force`; `no force` on `app.retention` followed by anything other than inserts into
  `app.retention` of the `values` form with only literals, or without a closing `force`, fails, also when the insert has
  `on conflict … do update`, `on conflict do nothing`, `returning`, a function call, an escape string (`E'\''`), a `$`
  in a name (`t$a$`) or a quoted name with a quote, or is `insert … select`, and also with a comment inside the window,
  including a nested comment (`/* /* */ … */`) that hides an upsert or the closing `force`; the exact R-DB-17 shape
  (also in upper case, with extra whitespace, a column list, several rows and comments outside the window) is green.
  Test: `test/rails/check-migrations-vorm.test.ts`, `test/rails/check-migrations-venster.test.ts`
- **migratiepoorten/AC-6** — A security definer function without `owner to app_definer` with `drop function` in the
  down section fails in check-secdef on the missing owner (the down section does not count). Test:
  `test/rails/check-secdef-poorten.test.ts`
- **migratiepoorten/AC-7** — `set search_path = '', public` in a security definer function fails; `set search_path = ''`
  is green. Test: `test/rails/check-secdef-poorten.test.ts`
- **migratiepoorten/AC-8** — After a good security definer function, `alter function <die functie> set search_path =
  public`, `… set search_path = ''`, `… reset search_path` and `… reset all` fail; `alter function … owner to app_definer` and a
  standalone `reset search_path;` at the top level stay green. Test:
  `test/rails/check-secdef-poorten.test.ts`
- **migratiepoorten/AC-9** — In a security definer function `from public.a, foo`, `delete from public.a using foo` and
  `merge into public.a using foo on …` fail on the unqualified `foo`; with `public.foo` they are green. Test:
  `test/rails/check-secdef-poorten.test.ts`
- **migratiepoorten/AC-10** — For check-policies the name does not count in `-- 'p_select_own: later'`, not in `/* 'p: x' */`,
  not after code on the same line (`select ok(true, 'a: x'); -- 'p: y'`), not in `pass('p: x')`, `skip('p: x', 1)`,
  `todo('p: x', 1)` or `diag('p: x')`, not inside a `$$` body; in `ok(true, 'p: x')`, `is(…, 'p: x')`,
  `results_eq(…, 'p: x')` and a description on a continuation line it does. Test: `test/rails/check-policies-poorten.test.ts`
- **migratiepoorten/AC-11** — The migration that `pnpm new:resource` writes (unchanged template) passes the new rules of
  check-migrations and check-secdef. Test: `test/rails/check-migrations-vorm.test.ts`
- **migratiepoorten/AC-12** — Every error message of a new rule names file and line, the norm (R-id) and the allowed
  shape. Test: `test/rails/check-migrations-vorm.test.ts`
- **migratiepoorten/AC-13** — All existing migrations in `db/migrations/` are green under the new rules of
  check-migrations and check-secdef. Test: `test/rails/check-migrations-vorm.test.ts`
- **migratiepoorten/AC-14** (risk) — The down marker is what dbmate takes for one. `-- migrate:downx`, `-- migrate:down:`,
  the marker with a no-break space before or after `migrate:down`, the marker after a lone `\r` or U+2028, and the marker
  indented, in upper case, with three dashes, with a space around the colon or without the colon are no marker:
  check-migrations fails on that line, and the text after it still counts as up: a security definer function there without
  an owner fails in check-secdef and `disable row level security` there fails in check-migrations with the R-DB-05 message.
  With a space, a tab, an option, `\r\n` or the end of the file after `migrate:down`, and with `--` and `migrate:down` on two
  lines, it is the marker: a statement after it, also after a lone `\r` in a comment, fails on its own line as SQL
  after the marker, and without one it is green. Test: `test/rails/down-marker.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| `-- migrate:down` is missing | no down section; green | — |
| `-- migrate:downx` | no marker, as in dbmate (rule 4); fails, and what follows is read as up | — |
| A line `-- migrate:down` in a string or function body | counts as a marker, as in dbmate (rule 4); the rest of the body is then after the marker and fails | — |
| `no force` on `app.retention` in a migration that creates no table | allowed as long as the shape is exact; the reviewer checks the purpose (R-DB-17) | — |
| Insert into `app.retention` inside the `no force` window with `on conflict` (`do update` or `do nothing`), `select`, `returning`, a function call, a cast or an escape string | fails with the R-DB-17 message: only literals (`'…'`, `null`, `interval '…'`) | — |
| A comment between `no force` and `force` on `app.retention` (line or block, also nested) | fails with the R-DB-17 message; a comment before or after the window stays allowed | — |
| A migration with the exception that sets `standard_conforming_strings` or `backslash_quote`, or that the lexer cannot read to the end | fails with the R-DB-17 message (fail-closed) | — |
| Temporary schema of a session (`pg_temp_3`) during pgTAP | outside the allowlist check | — |
| Policy with the same name in `better_auth` | outside AC-3 (only `public` and `app`) | — |

## Also affects

- `scripts/kit/gates.mjs`: the description of `check:migrations` and `check:secdef` names the new rules (facts `gates`).
- `docs/framework.md` §6 names the checks in the line "Enforced by"; `.claude/rules/database.md` names them under
  "Built". The text of R-DB-05, R-DB-07, R-DB-08 and R-DB-14 itself does not change (no shrink, the mirror stays literal).
- `.claude/skills/migration/SKILL.md` does not name the new messages; the scripts say themselves what is allowed.
- Existing tests and fixtures stay unchanged; new cases go into new files. Exception (issue #1304, option 2): the
  fixture `retention-exact-hoofdletters.sql` has comments inside the window, so its expectation in
  `test/rails/check-migrations-vorm.test.ts` becomes a refusal; the literal R-DB-17 message changes in both test copies.

## Known limits

The static checks read text, not an SQL tree. They become stricter than on `main`, but do not catch everything:

- Rule 5 searches for the forbidden phrases in the statement text including strings (also `execute '…'`, `format(…)` and a nested
  dollar quote) and is therefore fail-closed for text; a phrase assembled from pieces (`'disable row ' || 'level
  security'`) it does not see. Spec migration-safety (rule 8) refuses every `do` and `execute` in an added migration
  without a written reason. The runtime invariant (RLS on and forced in the end state) keeps applying.
- The window lexer of rule 5 follows the Postgres lexer only for what can end a token (comments, also ending at `\r`;
  strings, also continued after a newline; quoted names, names, dollar quotes); outside the window it only looks for
  `no force` and `disable row level security`. Such a phrase that the statement scanner does not see (hidden behind an
  escape string or a nested comment earlier in the migration) it does catch; a phrase assembled from pieces in dynamic
  SQL it does not (see above). It assumes `standard_conforming_strings` is on: Postgres reads that setting when it starts
  reading the migration, so a `set` in the same migration changes nothing; a role or database default set elsewhere is
  outside this check.
- Rule 9 sees a next name in a comma list after a plain table name; after a function call, a subquery or
  `join … on` the list stops, and after `using` only the first name counts. Because every security definer function runs on
  `search_path ''`, an unqualified name there still fails at execution.

## Out of scope

- Restricting `scripts/db-migrate.sh` to `up`/`status`/`wait` (low risk; `pnpm db:migrate` already passes `up` explicitly).
- A column list in the retention line of `migratie.sql.tmpl`: it would break or silently weaken the existing tests `test/rails/new-resource.test.ts:165`
  and `test/rails/privacyregister.test.ts:11` (parser on `insert into app.retention values`). That
  needs its own proposal with the owner's approval of those test changes.
- Converting existing migrations to a column list in the retention line (R-DB-07).
- The shared git base and the policy without `origin/main` (WP11 from the review).

## Test plan

- Test surface, fixed so that tester and developer choose the same: check-migrations exports a pure function
  `migratieVormRegels(bestanden)` with `bestanden: { naam, sql }[]` that returns error lines, with new fixtures in a
  new directory `migrations-vorm` under `test/rails/fixtures`; check-secdef keeps using `secdefRegels([{ naam, sql }])`,
  with new fixtures in a new directory `secdef-poorten` next to it; check-policies keeps using `policiesZonderTest(policies,
  sources)`.
- Tester before the developer: every new test fails on `main` on an assertion (fixtures and probes), except AC-11 and AC-13:
  they guard that the generator output and the real migrations stay green, and fail on `main` only because
  `migratieVormRegels` does not exist yet. AC-12 tests the literal messages that the tester records in the tests of AC-4 and AC-5.
- Developer: `pnpm exec vitest run test/rails`, `pnpm check:migrations`, `pnpm check:secdef`, `pnpm ratchet`.
- `test/datapad/policies.int.test.ts` runs check-policies on the real pgTAP sources and must stay green unchanged
  (no existing policy assert may drop out after rule 10).
- `pnpm test:db` (pgTAP and check-policies) runs in the runner; in a cloud session the cage does not start, and then the
  CI outcome on the head SHA applies (`pnpm pr:verify <nr>`).

## Open questions

- **OV-1 ✅ decided** — One new pgTAP file instead of extending `invarianten.sql`/`security.sql`: those stay
  unchanged and the new rules can be found as a group.
- **OV-2 ✅ decided** — The static FORCE and down rules belong to `check:migrations` (shape of a migration), not to
  `check:secdef` (security definer and views).
- **OV-3 ✅ decided** — Unique policy names (AC-3) instead of matching on `<tabel>.<naam>`, because it does not require changing
  any existing test and a name is then unambiguous; there are no duplicate names now.
