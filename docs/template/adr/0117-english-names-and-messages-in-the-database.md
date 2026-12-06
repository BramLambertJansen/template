# 0117 — English names and messages in the database

Status: voorgesteld

Herziet [0116](0116-english-as-repository-language.md) point 8 (how the column is renamed: in place in the expand
migration, not with two columns side by side). Thresholds: risk class A2 (R-WORK-06: a migration on the existing table
`app.roles` (a column rename, no row changes), the roles model behind RLS and the last-admin rule, and 22 `security definer` functions) and risk
class A4 (point 8 of an accepted ADR changes). Trigger: plan [`docs/english-conversion.md`](../../english-conversion.md),
section "Database"; owner decisions of 2026-12-06 (the column is renamed in place with a wrapper for the old function
name `has_counted_beheer`; the TypeScript flag `beheer` waits for phase 7). The merge by the owner is the decision. Spec:
[`english-conversion-database`](../specs/english-conversion-database.md).

## Context

ADR 0116 point 8 asks for English names and messages in the live database functions, in a new migration, expand then
contract. On `main` at `d6eeb06` (2026-12-06) `db/schema.snapshot.sql` still has, unchanged since the count at `1a38f66`:

- the column `app.roles.beheer` (with the CHECK `roles_check` on it), the parameter `p_beheer` of
  `app.register_role(text, boolean)`, the function `app.has_counted_beheer()` and the trigger function and trigger
  `app.roles_keep_one_beheer()` on `app.roles`;
- 18 distinct Dutch `raise exception` messages in 22 statements, and 1 distinct Dutch detail
  (`De laatste beheerder kan niet weg.`) in 5 statements, spread over 20 functions in schema `app`; with the functions that
  name the column or `has_counted_beheer`, 22 functions change
  (the list is in the spec, "Datawijzigingen").

Who reads these names today:

- No production code reads the column. `src/api/db/schema.ts:113` (generated, the Drizzle table `appRoles`) is used
  nowhere; `src/core/api/db/test-transaction.ts:107` (the testkit) and the test harnesses
  (`test/auth/role-register-harness.ts:75`, `test/auth/roles-races.int.test.ts:81`, `test/auth/roles-register.int.test.ts:36`)
  read it with SQL. `app.register_role` is called with positional arguments everywhere
  (`test/auth/role-register-harness.ts:55`, `test/auth/roles-races.int.test.ts:59`, the migrations).
- No code reads a message text: the API translates only an upper-case `P0001` message into an error code
  (`RAISED_CODE` in `src/core/api/errors.ts:49`) and never logs a message or detail (R-SEC-02). The only test that pins
  a Dutch message is `db/tests/roles.sql:709` (rollenregister/AC-17); the rollenregister spec quotes it (AC-17).
- No app exists yet (ADR 0116 point 11).

Postgres binds the column in a function body when the function runs, not when it is created, so a renamed column breaks
every function that still names it; and an input parameter cannot be renamed with `create or replace`, only by
dropping and recreating the function.

## Decision

1. **Target names** are the frozen glossary terms (`docs/glossary.md`): column `app.roles.counts_as_admin`, parameter
   `p_counts_as_admin`, functions `app.has_counted_admin()` and `app.roles_keep_one_admin()`, trigger
   `roles_keep_one_admin`. The messages get the English texts of the spec table; every statement keeps its SQLSTATE,
   and no message becomes an upper-case code, so the error a client sees does not change.
2. **Expand migration** (one new migration, one transaction):
   - renames the column in place (`alter table app.roles rename column beheer to counts_as_admin`); the CHECK, the
     grants and the RLS policies follow, the rows stay as they are;
   - recreates, with `create or replace` and the full `security definer` form (R-DB-09), every function that names the
     column or holds a Dutch message, with the English message, the English detail
     `The last admin cannot be removed.` and English comments in the body;
   - creates `app.has_counted_admin()` and `app.roles_keep_one_admin()`, replaces the trigger `roles_keep_one_beheer` by
     `roles_keep_one_admin` (same timing, `after update or delete for each row`, no `WHEN`) and drops the old trigger
     function, which nothing can call directly;
   - keeps `app.has_counted_beheer()` as a wrapper that returns `app.has_counted_admin()`, with the same owner and
     grants; and keeps the parameter name `p_beheer`.
3. **Contract migration** (a later PR, after the expand PR is merged and `main` is green; before phase 9): drops the
   wrapper `app.has_counted_beheer()` and drops and recreates `app.register_role(p_name text, p_counts_as_admin boolean)`
   with its owner, `revoke all … from public` and the same body. A caller that names the parameter breaks here and only
   here; every caller in the repository is positional.
4. **Consumers move with the expand PR:** the testkit, the test harnesses, pgTAP (`db/tests/roles.sql`,
   `db/tests/functies.sql` and the others that name the old names), the regenerated `db/schema.snapshot.sql` and
   `src/api/db/schema.ts`, and the docs that name the old SQL names (framework rule text, `.claude/rules/core.md`,
   `docs/gouden-pad.md`, the rollenregister spec). R-ids do not change here.
5. **Not here:** the TypeScript flag `beheer` of `defineRoles` (`RoleRule`, `roles.isBeheer`, `RoleRow` in
   `src/core/shared/roles.ts`) keeps its name until phase 7 renames identifiers through the rename map; the code that
   compares register and rows maps the column to it. Committed migrations never change (R-DB-07).
6. **Route:** full route, risk work and critical work (R-WORK-04, R-WORK-05): spec review, a separate tester before the
   developer, pgTAP per changed function and policy test by name, `check:secdef`, `check:migrations`, `test:db`,
   `check:snapshot`, owner merge.

## Alternatives

- **Two columns kept equal by a sync trigger until the contract** (ADR 0116 point 8 to the letter): two sources for the
  admin flag under the last-admin rule for a whole phase, and a new trigger on a security table, to protect readers that
  do not exist.
- **One migration without a contract step:** removes `has_counted_beheer` and renames `p_beheer` at the same moment as
  the column, so nothing old keeps working for even one release; the cost of the wrapper is small.
- **Keep the Dutch names and translate only the messages:** leaves Dutch identifiers in the schema after phase 9,
  against ADR 0116 point 1.

## Consequences

- During the deploy of the expand migration, an older API build that read `app.roles.beheer` would fail; none does (see
  Context), and a new app is born after the contract.
- Between expand and contract the database has one old name, the wrapper `app.has_counted_beheer()`, and the old
  parameter name `p_beheer`.
- The detail text is not shown to a user and not logged (R-SEC-02); changing it changes no client.
- Plan section "Database" gets two boxes, expand and contract.
