---
status: approved # #381
namespace: database-checks
---

# Catalogue checks for executable database operations

## Goal

Catch the two lessons from lesson ticket #328 automatically: a mandatory insert field without an available value, and an
`app_definer` delete that deletes nothing because of missing read visibility. In addition, the regression probes prove the
key derivation and status transition that a catalogue check cannot derive from domain prose.

This is new check functionality: the full workflow per ADR 0058. Per ADR 0046 point 4 a stricter check needs no
new ADR. This decision PR holds only this spec; implementation follows only after the owner merge on main.

## Roles and who sees what

- Tester: new catalogue checks, registrations and probes in one new pgTAP file `db/tests/schrijfbaarheid.sql`.
  Everything runs against the real migrated database inside a rolled-back test transaction.
- `app_authenticated`, `api_user`, `auth_service`, `app_definer`: the insert check uses their **effective** privileges.
  Only `app_definer` falls under the new delete check. The checks change no roles or production privileges.
- Architect and reviewer: judge the domain meaning and the probe content; a policy name, test name or reason proves no behaviour.

## Data changes (with grants)

No migration, production table, changed grant or changed policy. Only temporary test objects and test data in the
test transaction. Existing migrations, tests, `scripts/kit/check-policies.mjs` and its name check stay unchanged.

### I — A source for every mandatory insert field

Discover tables (`pg_class.relkind` `r`/`p`) in `public` and `app` via the migrated catalogue. For every named role with
any effective table or column privilege `INSERT`, the invariant checks every non-dropped user column with
`pg_attribute.attnotnull`. There is structurally a source if at least one of these holds:

- the role has effective `INSERT` on that column;
- the column has a default in `pg_attrdef`;
- `attidentity` is filled;
- `attgenerated` is filled.

Use `has_any_column_privilege`/`has_column_privilege`, so that table grants, column grants, `PUBLIC` and actually
inherited privileges count; a membership for which only `SET ROLE` is allowed does not count as an inherited privilege.
A table without an effective insert privilege for these roles gives no insert obligation. Nullable columns fall outside I.
This check does not look at `UPDATE` to excuse a missing insert source: a later change cannot repair a failed insert.
A default, identity or generated expression is a source, not proof that the value is valid or not null.

A missing source is red, except when the catalogue shows an enabled `BEFORE INSERT FOR EACH ROW` trigger
and an **executed insert probe** proves the missing source. A trigger on its own never gives an exemption.
The test registration binds table, role and missing column to input values and a reason; no free SQL to skip the invariant.
A test helper builds a real `INSERT` from the registered columns, executes it under the registered role and demands
exactly one inserted row. The present `NOT NULL` constraint then proves that the missing column got a value.
A trigger that skips the insert, a disabled trigger, a trigger for another event, an error or zero rows
is red. Only registering a path/test name/reason is red. An invalid, duplicate or no longer needed source registration is red.
There is no attempt to interpret trigger bodies.

The executor switches role exclusively transaction-bound, per the existing pgTAP test pattern; no new
database connection, session-wide role switch or actor setting outside the existing test facilities.

### D — Read visibility for deletes by app_definer

Discover via `pg_class` and `pg_policy` every table in `public`/`app` with RLS enabled and forced, effective `DELETE` for
`app_definer`, and at least one applicable permissive `DELETE` or `ALL` policy. The proposed project convention is:
such a table also has at least one applicable **permissive `SELECT` or `ALL` policy**. This is a conservative rail,
not a universal PostgreSQL rule; see OV-2.

A policy is applicable for `PUBLIC` (`polroles` contains zero), the role itself or a role whose privileges `app_definer`
actually inherits (`pg_has_role(..., 'USAGE')`). `ALL` counts on both sides; restrictive policies alone give no
access and so do not satisfy it. Restrictive policies keep applying in the real execution. Do not compare policy names or
SQL strings and do not try to prove a logical implication between predicates.

The internal catalogue helpers for effective privileges and policy applicability accept a target role parameter for
tests; the real D gate always uses the fixed target role `app_definer` (I uses the four roles above). The probes
use existing memberships: `app_migrator` inherits `app_definer` (`INHERIT`), but has `app_authenticated` only
available via `SET`; `api_user` too has `app_authenticated` only via `SET`. No new cluster roles or
membership mutations. This helper parameter does not change the role of the actual insert/delete executor.

The presence of a SELECT policy proves no row visibility. Therefore **every discovered D table** has an
executed delete probe in the same test file. The registration holds the table, exact filter columns and test values for
sample rows, with **per row** the expected outcome: deleted or protected. At least one row must be expected to
be deleted. The helper builds **one** real `DELETE ... WHERE` that selects all sample rows, for example
`id IN (:eersteId, :tweedeId)`. For rows declared protected, the RLS policy must exclude them, not the WHERE filter.
Execution happens as `app_definer`, with RLS enabled and forced. Effective `SELECT` privileges on all read filter columns
are checked separately. The combined rowcount equals the number of rows expected to be deleted and is
at least one. Observation proves per row: expected deleted means absent, expected protected means present
unchanged. Only a successful SQL call or a rowcount of zero does not suffice. A missing registration, a missing
row or a probe that was not executed is red.

For domain policy that protects rows, at least one protected boundary case is mandatory, next to the positive row;
`app.audit_log` and the specific RLS regression probe always have both. For deliberately full delete access, such as
a valid permissive `ALL using (true)` for a queue, all registered rows may be expected to be
deleted. That case too must really be executed and checked for all expected deletions;
the structural presence of an ALL policy alone does not suffice. The tester takes the expected outcomes from the
approved resource spec; the owner review judges this oracle and the sample rows. The helper does not derive domain policy or
predicate implications itself.

Inspect all sample rows before and after the delete as owner `app_migrator` with the existing test transaction form from
`db/tests/audit_log.sql:635`: only in an observation savepoint temporarily `NO FORCE`, then `ROLLBACK TO SAVEPOINT`
before any next operation. The savepoint after the delete begins only after that delete, so that the observation does not
roll back its result. The observation reads the known identifiers and stored values without the hiding
policies under test; a SELECT under the same restricted role is no independent proof that a row was deleted. Assert before
the delete and after every observation that FORCE is restored. Reset the role to owner `app_migrator` before every
observation; the separate observation savepoint before the delete is also rolled back before the executor switches to
`app_definer`. Run no mutation or other check while FORCE is off for observation. Change no
production privilege, policy or permanent RLS setting to make the tested operation succeed.

`app.audit_log` is the existing positive case: create an expired row and a row still to be kept, with known identifiers
and timestamps, before and after the cutoff respectively. Build `WHERE id IN (:oudId, :nieuwId) AND at IN (:oudAt, :nieuwAt)`;
**both** rows satisfy it. Check SELECT privileges on both `id` and `at`. The expired row disappears, the new one
stays unchanged; keeping that new row can thus not be explained by the WHERE filter.

An applicable `SELECT using (false)` or a restrictive policy that hides the positive row must also turn the
behaviour probe red, although the structural check rightly finds a present SELECT policy. The visibility of
all possible rows stays resource-specific; the probe proves its concrete boundary cases.

For a delete that reads target columns, for example in `WHERE`, PostgreSQL requires the matching SELECT privileges and
SELECT/ALL policies. A pure delete without such a column read can be valid without a SELECT policy. The documentation
also describes the combination of permissive and restrictive policies:
[CREATE POLICY, PostgreSQL 17](https://www.postgresql.org/docs/17/sql-createpolicy.html),
[DELETE, PostgreSQL 17](https://www.postgresql.org/docs/17/sql-delete.html).

### Domain regression of the file lesson

An isolated file-shaped probe table proves the whole operation under `app_authenticated`: the database chooses `id`,
`storage_key` is generated from that id, `status` gets `pending` without an insert grant, and a permitted update makes the row
`ready`. Assert on the actually stored key, initial status, final status and exactly one changed row.
Do not add a write grant on `id` or `storage_key` to get the probe green. This temporary case builds no
file feature and does not change the approved spec `bestandsopslag`.

A default cannot read another column of the same row; a generated column can, and is computed after BEFORE
triggers. This supports the distinction between both sources, without analysing arbitrary expressions:
[Generated Columns, PostgreSQL 17](https://www.postgresql.org/docs/17/ddl-generated-columns.html).

## Routes and error codes

n/a — only tests; no route, permission, public contract or error code. Diagnostics name at least the check (`I`/`D`),
`schema.tabel`, role and missing column or policy kind. Errors during probe execution also name the operation.

## Integration

n/a — no external service; the checks run as pgTAP against the local migrated database.

## Copy the shape of

- `db/tests/user_roles.sql` — pgTAP against real roles and policies, named in `docs/gouden-pad.md:102`.
- `db/tests/accounts.sql` — effective column privileges and row visibility, named in `docs/gouden-pad.md:102`.

## Reuse and UX

- Existing components: n/a — no UI; Button, Form and the other kit components are not touched.
- States per screen, visible UI text, focus and keyboard: n/a — no screen or interaction.
- Reuse the catalogue-plus-probe pattern from `db/tests/security.sql` and the actual role execution from
  `db/tests/audit_log.sql`; the existing C1–C3 tests and their approved criteria stay the same.
- One source registration in the new test file; only for executable probes, not as a general exception list.

## Acceptance criteria

- **database-checks/AC-1** — A table on which an involved role has INSERT, with a NOT NULL column without an insert privilege,
  default, identity or generated source, makes I red with table, role and column; a nullable column and a table without
  an insert privilege do not give this error. An UPDATE privilege on that column does not repair the error.
  Test: `db/tests/schrijfbaarheid.sql`
- **database-checks/AC-2** — The same case with, respectively, an effective column privilege, table privilege, default, identity and
  generated source passes I. Probes prove `PUBLIC` and inherited privileges; a membership available only with SET
  gives no false positive privilege. Use the helpers for that with the existing memberships of app_migrator
  and api_user; no new cluster roles or memberships. Test: `db/tests/schrijfbaarheid.sql`
- **database-checks/AC-3** — A BEFORE INSERT ROW trigger without a registration does not make the missing source green;
  a registered insert that creates exactly one row with the mandatory value does. Remove the assignment from the
  trigger, disable the trigger or let it skip the row: the matching check turns red. Only adding a reason or
  reference cannot lift the error. Test: `db/tests/schrijfbaarheid.sql`
- **database-checks/AC-4** — The file-shaped probe passes if the database creates the id and key, the status is pending by default
  and the authorized status update gives one ready row. Without a status default, I fails as well as the real insert; with
  a missing update grant the status update fails; a wrong key derivation fails on the stored key.
  A default that yields NULL is not presented as a valid execution: the real insert fails.
  Test: `db/tests/schrijfbaarheid.sql`
- **database-checks/AC-5** — A FORCE RLS table with an applicable permissive DELETE policy and an effective delete grant
  for app_definer but without an applicable permissive SELECT/ALL policy makes D red. A SELECT grant alone or
  only a restrictive SELECT policy does not change that outcome. Good SELECT and ALL variants pass the structure check.
  Test: `db/tests/schrijfbaarheid.sql`
- **database-checks/AC-6** — D recognizes policies for PUBLIC and actually inherited roles; a policy only for a
  non-applicable role does not count. All sample rows satisfy the same WHERE built by the helper; the real
  delete under app_definer with FORCE hits exactly the registered positive count. Observation as owner
  proves per row the expected absence or unchanged presence, also when a SELECT policy hides them from
  app_definer. FORCE is restored before the delete and after every observation. A SELECT grant on a read
  filter column is missing: red on the privilege. Test: `db/tests/schrijfbaarheid.sql`
- **database-checks/AC-7** — With a present SELECT policy that hides the positive row, or a restrictive policy that
  does so, the structural check stays green but the mandatory behaviour probe turns red on zero deleted rows.
  The existing app.audit_log case and the specific regression probe always hold an expired and a protected
  row that both match the WHERE: rowcount one, expired row gone, protected row unchanged. A missing probe is red.
  Test: `db/tests/schrijfbaarheid.sql`
- **database-checks/AC-8** — Every new catalogue query has, in the same file, a deliberately wrong and a good
  probe, plus proof that cleaning up restores the initial situation. All new tests run via the existing pnpm test:db;
  no mocked database/API, skip, todo, change of existing tests or new dependency.
  Test: `db/tests/schrijfbaarheid.sql`
- **database-checks/AC-9** — A valid permissive ALL policy with `using (true)` for app_definer passes D with a
  real probe: two sample rows match the WHERE and are both registered as to be deleted; rowcount two and
  observation confirms that both are gone. No protected row is demanded that the approved domain policy does not
  know. An additional restrictive SELECT policy with `using (false)` blocks this execution and makes the probe red.
  Test: `db/tests/schrijfbaarheid.sql`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| BEFORE trigger present but fills only another field | No automatic source; the real insert probe fails | n/a |
| Default or generated expression fails or yields NULL | Structural source present; the real probe proves the failure | n/a |
| INSERT ... RETURNING needs additional read privileges | Use it only where the existing grants allow it; do not widen privileges for the test | n/a |
| Only a restrictive DELETE policy | No D candidate that grants access; no general claim that the delete is executable | n/a |
| Deliberately full delete permission via a permissive ALL policy | The real probe may delete all rows; expected outcome per row, no artificial protected row | n/a |
| Valid blind DELETE without a column read | PostgreSQL can allow it; the proposed conservative project rail rejects it (OV-2) | n/a |
| Partitioning or inheritance | The catalogue checks ordinary and partitioned tables; proof only for the concretely addressed relation, no claim about all child expressions | n/a |
| Trigger can change data depending on the actor | A concrete actor/probe proves only that case; resource tests cover the other domain boundaries | n/a |

## Also affects

- Build PR: new `db/tests/schrijfbaarheid.sql`, the relevant user doc and `CHANGELOG.md`; no change to existing
  tests/helpers, migrations, hooks, env files, package scripts or generated files.
- `pnpm test:db` and the full mandatory CI keep applying. `check:migrations` and `check:secdef` stay unchanged;
  no new migration, production function or permission, so no new permission test per forbidden role.
- `test/security/resources.ts` stays unchanged: the temporary probe table is no app resource or registered route.
- In the build PR the main session links the trigger #328 to the existing roadmap working agreements, with owner approval;
  this decision PR changes no roadmap or status of another spec.

## Out of scope

- Parsing SQL or prose in unbuilt specs; the catalogue cannot check a migration that is not yet built.
- Changing the existing policy name check, proving all positive resource operations generically, understanding arbitrary
  SQL/trigger bodies or testing policy predicates for logical equivalence.
- Building or repairing the RLS/role model, production grants or file storage; no new ADR or dependency.

## Test plan

1. After the owner merge a separate tester writes the new file with the AC references and real probes; red must
   come from the substantive assertions. The builder then completes the catalogue functions within the same new test code.
2. Run the I and D variants in isolation inside the rolled-back transaction, including the broken status update,
   key derivation, trigger and non-overlapping SELECT policy. No wrong probe may pollute the rest of the suite.
3. Run `pnpm test:db` via the existing runner, or `pnpm pr:verify <nr> --watch` for CI evidence; collect the full
   mandatory CI on the right commit and let a separate reviewer check the route, catalogue semantics and probe content.
4. This spec PR needs documentation checks and an independent spec review. There is no execution yet of the
   proposed database checks; the current analysis rests on reading the source and the existing facts output.

## Open questions

- **OV-1** — How to deal with mandatory columns filled by BEFORE triggers? Recommendation: exclusively the limited
  source registration with an actually executed insert built by the helper and exactly one inserted row;
  no trigger detection as an automatic exemption. The owner merge accepts or rejects this approach.
- **OV-2** — Apply the D convention to a legitimate blind DELETE too? Recommendation: yes, within this bounded
  app_definer rail without an exception bypass, so that a later WHERE/RETURNING addition does not silently hit zero rows.
  This is a proposed stricter project convention and not a decision already taken or a PostgreSQL requirement. If the owner
  wants to allow such deletes, the scope must be explicitly revised before implementation; no automatic widening of privileges.
