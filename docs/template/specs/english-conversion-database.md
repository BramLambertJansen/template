---
status: voorstel
namespace: english-conversion-database
---

# English conversion: names and messages in the database

## Doel

Give the live database English names and messages (ADR 0116 point 8, ADR 0117, plan `docs/english-conversion.md`,
section "Database"): the column `app.roles.beheer`, the parameter `p_beheer`, the functions `has_counted_beheer` and
`roles_keep_one_beheer`, the 18 distinct Dutch `raise exception` messages (22 statements) and the 1 Dutch detail
(5 statements), without changing what a client sees, which SQLSTATE a statement raises or who may call what.

Owner decisions (2026-12-06): the column is renamed in place in the expand migration, the old function name
`has_counted_beheer` stays as a wrapper until the contract (ADR 0117 points 2 and 3); the TypeScript flag `beheer` of
`defineRoles` waits for phase 7 (ADR 0117 point 5).

Two parts, one PR each, owner-merged in this order:

| Part | Migration | Content |
|---|---|---|
| deel A, expand | `db/migrations/<ts>_english_database_expand.sql` (nieuw) | column rename, new functions and trigger, every message and detail in English, the wrapper, all consumers |
| deel B, contract | `db/migrations/<ts>_english_database_contract.sql` (nieuw) | wrapper gone, parameter `p_counts_as_admin` |

Route and classification: full route, risk work and critical work for both parts (R-WORK-04, R-WORK-05; roles model,
last-admin rule, `security definer`). A separate tester writes the pgTAP and integration tests before the developer;
the main session builds what lies on a gate path the developer may not write.

## Rollen en wie wat ziet

n.v.t. — no role, permission or policy changes; every function keeps its owner, grants and class in
`db/tests/functions.sql`, and the policies of `app.roles` (`roles_select_authenticated`, `roles_definer_*`) name no
renamed column.

## Datawijzigingen (met grants)

**Deel A, expand migration** (one transaction):

1. `alter table app.roles rename column beheer to counts_as_admin`. The CHECK `roles_check` follows the rename (same
   name); the table grants (`select` for `app_authenticated`; `select, insert, update, delete` for `app_definer`), RLS
   (enabled and forced) and the five policies stay as they are. No row changes.
2. `create function app.has_counted_admin() returns boolean`: the body of `has_counted_beheer` from
   `db/migrations/20261114120000_roles_register.sql`, reading `ro.counts_as_admin`; `language sql volatile security
   definer set search_path = ''`, owner `app_definer`, `revoke all … from public`; class `intern` in
   `db/tests/functions.sql`.
3. `create or replace function app.has_counted_beheer()`: wrapper, body `select app.has_counted_admin()`, same form,
   owner and grants as before; its row in `db/tests/functions.sql` stays until deel B.
4. `create function app.roles_keep_one_admin() returns trigger`: the body of `roles_keep_one_beheer` with
   `old.counts_as_admin`/`new.counts_as_admin` and `app.has_counted_admin()`; `security definer set search_path = ''`,
   owner `app_definer`, `revoke all … from public`; class `intern`. `drop trigger roles_keep_one_beheer on app.roles`,
   `create trigger roles_keep_one_admin after delete or update on app.roles for each row execute function
   app.roles_keep_one_admin()`, then `drop function app.roles_keep_one_beheer()`; its row in `db/tests/functions.sql`
   moves to the new name.
5. `create or replace` with the full `security definer` form (R-DB-09, `pnpm check:secdef`) and unchanged signature,
   owner and grants, for every other function below; each body is the live body from `db/schema.snapshot.sql` at
   `d6eeb06` with only these changes: the message, the detail, `beheer` → `counts_as_admin`, `has_counted_beheer()` →
   `has_counted_admin()`, and comments in the body in English. `app.register_role` keeps the parameter name `p_beheer`
   and writes `counts_as_admin`.

Messages (snapshot line at `d6eeb06`, SQLSTATE unchanged):

| Function | Line | Dutch | English | SQLSTATE |
|---|---|---|---|---|
| `app.assert_roles_registered()` | 56 | `registreer eerst rol %` | `register role % first` | P0001 |
| `app.audit(…)` | 111 | `voorbehouden actie of doeltype` | `reserved action or target type` | 22023 |
| `app.audit_account_action(…)` | 136 | `onbekende accountactie` | `unknown account action` | 22023 |
| `app.claim_file_deletions(…)` | 191 | `limit buiten 1 … 100` | `limit outside 1 … 100` | 22023 |
| `app.claim_file_deletions(…)` | 194 | `minimale leeftijd buiten 0 … 900 seconden` | `minimum age outside 0 … 900 seconds` | 22023 |
| `app.claim_mail(…)` | 227 | `ongeldige parameter` | `invalid parameter` | 22023 |
| `app.claim_one_time_use(…)` | 272 | `ongeldige sleutel` | `invalid key` | 22023 |
| `app.claim_one_time_use(…)` | 275 | `ongeldige geldigheid` | `invalid ttl` | 22023 |
| `app.consume_rate_limit(…)` | 309 | `ongeldige rate limit` | `invalid rate limit` | 22023 |
| `app.enqueue_mail(…)` | 416 | `onbekende mailsoort` | `unknown mail kind` | 22023 |
| `app.integration_enabled(…)` | 567 | `ongeldige koppelingsnaam` | `invalid integration name` | 22023 |
| `app.mark_mail_failed(…)` | 607 | `ongeldige parameter` | `invalid parameter` | 22023 |
| `app.mark_mail_failed(…)` | 610 | `onbekende foutcode` | `unknown error code` | 23514 |
| `app.purge_expired(…)` | 668 | `tabel % staat niet in app.retention` | `table % is not in app.retention` | 22023 |
| `app.purge_expired(…)` | 671 | `tabel % wordt niet door app.purge_expired opgeruimd` | `table % is not purged by app.purge_expired` | 22023 |
| `app.purge_expired(…)` | 675 | `tabel % is gepartitioneerd` | `table % is partitioned` | 22023 |
| `app.purge_expired(…)` | 678 | `batch buiten 1 … 1000` | `batch outside 1 … 1000` | 22023 |
| `app.register_role(…)` | 705 | `ongeldige rol` | `invalid role` | 22023 |
| `app.retention_cutoff(…)` | 739 | `tabel % staat niet in app.retention` | `table % is not in app.retention` | 22023 |
| `app.set_integration_enabled(…)` | 930 | `ongeldige koppelingsnaam` | `invalid integration name` | 22023 |
| `app.set_integration_enabled(…)` | 933 | `ongeldige stand` | `invalid state` | 22023 |
| `app.unregister_role(…)` | 966 | `ongeldige rol` | `invalid role` | 22023 |

Detail `De laatste beheerder kan niet weg.` → `The last admin cannot be removed.`, message `LAST_ADMIN` unchanged, in
`app.delete_account` (377, no SQLSTATE: P0001), `app.roles_keep_one_beheer` → `app.roles_keep_one_admin` (789, P0001),
`app.set_account_blocked` (852), `app.set_account_deactivated` (904) and `app.user_roles_keep_one_admin` (988, P0001).
The column or `has_counted_beheer()` is also named in `app.is_mfa_admin()` (590) and `app.user_roles_keep_one_admin()`
(985–987). In total 22 functions change; `audit log is append-only` (155, 172) and the upper-case codes are English
already and stay.

**Deel B, contract migration:** `drop function app.has_counted_beheer()`; `drop function app.register_role(text,
boolean)` and `create function app.register_role(p_name text, p_counts_as_admin boolean) returns void` with the deel A
body (parameter renamed), `security definer set search_path = ''`, owner `app_definer`, `revoke all … from public`; the
row `app.has_counted_beheer()` leaves `db/tests/functions.sql`.

Both parts: `pnpm db:generate` (or `--van-pr <nr>` in the cloud) regenerates `db/schema.snapshot.sql` and
`src/api/db/schema.ts`; no committed migration changes (R-DB-07).

## Routes en foutcodes

n.v.t. — no route or error code changes. `translateDatabaseError` (`src/core/api/errors.ts:72-83`) turns a `P0001`
message into a code only when it is upper case (`RAISED_CODE`, `src/core/api/errors.ts:49`); the one lower-case `P0001`
message (`register role % first`) stays untranslated, as its Dutch form did.

## Koppeling

n.v.t. — no external service.

## Kopieer de vorm van

- `db/migrations/20261114120000_roles_register.sql`: the bodies of `has_counted_beheer`, `roles_keep_one_beheer` and
  `register_role`, and the form `security definer set search_path = ''` with `alter function … owner to app_definer`
  and `revoke all … from public`.
- `db/migrations/20261201130000_delete_account.sql`: `create or replace` of a live function in a later migration.
- `db/tests/roles.sql`: the catalog checks of owner, `prosecdef` and `proconfig` and the trigger definition
  (lines 288-313), reused for the new names.

## Hergebruik en UX

n.v.t. — no UI; the text a user sees comes from the error code, not from the database message.

## Acceptatiecriteria

- **english-conversion-database/AC-1** — After deel A, `app.roles` has the column `counts_as_admin boolean not null` and
  no column `beheer`; updating `admin` to `counts_as_admin = false` or `user` to `true` violates `roles_check`; the rows
  `user` (false) and `admin` (true) are present. Toets: `db/tests/english_database.sql` (nieuw)
- **english-conversion-database/AC-2** — After deel A, `app.has_counted_admin()` and `app.roles_keep_one_admin()` exist
  with owner `app_definer`, `prosecdef` true and `search_path=""`, no `execute` for `public` or `app_authenticated`; the
  trigger `roles_keep_one_admin` on `app.roles` is `AFTER DELETE OR UPDATE … FOR EACH ROW` without a `WHEN` clause, and
  neither the trigger nor the function `roles_keep_one_beheer` exists. Toets: `db/tests/english_database.sql` (nieuw)
- **english-conversion-database/AC-3** — After deel A, `app.has_counted_beheer()` returns the same value as
  `app.has_counted_admin()` with and without a countable admin, and keeps owner `app_definer`, `prosecdef` and no
  `execute` for `app_authenticated`. Toets: `db/tests/english_database.sql` (nieuw)
- **english-conversion-database/AC-4** — No function in schema `app` or `public` has a `prosrc` that contains any of
  the 18 Dutch messages or the Dutch detail of "Datawijzigingen"; each function in the message table holds its English
  message followed by its SQLSTATE as listed, and each of the five `LAST_ADMIN` statements holds the English detail.
  Toets: `db/tests/english_database.sql` (nieuw)
- **english-conversion-database/AC-5** — Blocking, deactivating or deleting the last countable admin, demoting it to
  `user`, and `app.register_role('eigenaar', false)` while only `eigenaar` has countable holders, each fail with
  `P0001`, message `LAST_ADMIN` and detail `The last admin cannot be removed.`, and roll back. Toets:
  `test/auth/english-database.int.test.ts` (nieuw)
- **english-conversion-database/AC-6** — After deel A, calling a function with input that hits a translated statement
  raises the English message with the unchanged SQLSTATE, one per SQLSTATE: `app.register_role('user', true)` → `22023`
  `invalid role`; `app.mark_mail_failed` with an unknown error code → `23514` `unknown error code`;
  `app.assert_roles_registered()` with a role row `baas` outside `app.roles` (FK dropped in the rolled-back
  transaction) → `P0001` `register role baas first`. Toets: `db/tests/english_database.sql` (nieuw)
- **english-conversion-database/AC-7** — After deel A, the tracked files under `src/`, `scripts/`, `db/tests/` and
  `test/`, and the docs `docs/framework.md`, `.claude/rules/core.md`, `docs/golden-path.md`,
  `docs/template/specs/rollenregister.md` and `docs/template/specs/privacy.md`, name neither `roles_keep_one_beheer`
  nor the SQL column `beheer` of `app.roles` (`ro.beheer`, `r.beheer`, `select beheer`, `select name, beheer`,
  `roles (name, beheer)`) nor a Dutch message of the table as a whole quoted string (`'…'`, `%` standing for one word);
  `has_counted_beheer` occurs there only in `db/tests/english_database.sql` (AC-3) and `db/tests/functions.sql`. Excepted
  on purpose: `test/scripts/fixtures/english-conversion/` (fixtures that test Dutch, R-CODE-10) and
  `test/rails/check-secdef.test.ts:190-192` (quotes the committed migration `20261114120000_roles_register.sql`), and
  the two test files of this spec, which list the old names and messages to prove their absence.
  Toets: `test/db/english-database-consumers.test.ts` (nieuw)
- **english-conversion-database/AC-8** — After deel B, `app.has_counted_beheer()` does not exist; `app.register_role`
  has the argument names `p_name, p_counts_as_admin`, owner `app_definer`, `prosecdef`, `search_path=""` and no
  `execute` for `public`; `select app.register_role('planner', false)` succeeds positionally. Toets:
  `db/tests/english_database.sql` (nieuw)

## Randgevallen

| Situatie | Gedrag | Foutcode |
|---|---|---|
| An older API build reads `app.roles.beheer` during the deploy of deel A | fails; no production code reads it (`src/api/db/schema.ts:113` unused, readers are the testkit and tests) | — |
| A caller names the argument `p_beheer => …` after deel B | fails with an unknown-argument error; all callers in the repository are positional | — |
| The last-admin lock is taken in the old trigger and the new one | not possible: deel A drops the old trigger in the same transaction that creates the new one | — |
| `register role % first` reaches the API | stays `INTERNAL_ERROR`, as before (lower case, not a code) | `INTERNAL_ERROR` |
| A future migration (the admin overviews of spec `beheeroverzichten`, or an app) names `has_counted_beheer` | works until deel B; deel B's PR greps for callers first (AC-7) | — |

## Raakt ook

- `pnpm check:migrations`, `pnpm check:secdef`, `pnpm test:db` (pgTAP, check-policies, the function catalog
  `db/tests/functions.sql`), `pnpm check:snapshot`; `test/security/resources.ts` unchanged (no new resource).
- Tests that name the old names and move with deel A: `db/tests/roles.sql` (column, `has_counted_beheer`, the trigger,
  line 709 pins `registreer eerst rol baas`), `db/tests/functions.sql`,
  `src/core/api/db/test-transaction.ts:107`, `test/auth/role-register-harness.ts:75` and `:82`,
  `test/auth/roles-races.int.test.ts:81` and `:198`, `test/auth/roles-register.int.test.ts:36` (maps
  `counts_as_admin` to the `beheer` key of `RoleRow`), and the comments `db/tests/delete_account.sql:53` and
  `test/api/account-delete.int.test.ts:422`. Changed assertions are in the PR with the reason (R-TEST-02).
- Deliberately unchanged: `test/rails/check-secdef.test.ts:190-192` (quotes a committed migration), the fixtures under
  `test/scripts/fixtures/english-conversion/`, and the accepted ADRs 0052 (line 5) and 0092 (point 5), which name
  `has_counted_beheer` as history and are translated in phase 4.
- Docs that name the SQL names, changed in deel A without touching an R-id: rule text of R-ARCH-03, R-AUTH-03, R-AUTH-07
  and R-PRIV-02 in `docs/framework.md` and their mirror in `.claude/rules/core.md`; `docs/golden-path.md:209-235`;
  spec `rollenregister` (AC-8, AC-10, AC-11, AC-17 and the design lines that name `has_counted_beheer`,
  `roles_keep_one_beheer` and the column; changed AC text, same ids and tests); spec `privacy` (line 84).
- Plan `docs/english-conversion.md`, section "Database": one box per part.
- `.kit/rename-map.json`: entries for the four SQL names when deel A builds, if the map lists SQL identifiers by then.

## Buiten scope

- The TypeScript flag `beheer` (`RoleRule`, `roles.isBeheer`, `RoleRow`, `defineRoles({ x: { beheer } })`): phase 7.
- Dutch comments in committed migrations and in the snapshot header lines that dbmate writes: committed migrations never
  change (R-DB-07).
- Dutch descriptions in pgTAP files and SQL comments outside the recreated function bodies: phases 5 and 6.
- Error codes (`LAST_ADMIN`, `FORBIDDEN`, …) and `audit log is append-only`: English already.

## Testplan

- Tester first (risk work): `db/tests/english_database.sql` red before the migration (AC-1 to AC-4, AC-6), integration test
  AC-5 red on the Dutch detail, the static scan AC-7 red on the current consumers; the developer then writes the
  migration and moves the consumers.
- The existing LAST_ADMIN suites stay green unchanged in behavior: `db/tests/roles.sql` (rollenregister/AC-7, AC-8,
  AC-16, AC-17), `db/tests/user_roles.sql`, `test/auth/roles-races.int.test.ts`, `test/api/account-blocking.int.test.ts`,
  `test/api/account-lifecycle.int.test.ts`, `db/tests/delete_account.sql`.
- In the cloud: commit the migration, wait for the red `gate:slow (check:snapshot)`, then `pnpm db:generate --van-pr
  <nr>`; evidence `pnpm pr:verify <nr>` on the head SHA.
- Comments in the recreated function bodies become English with the body (ADR 0116 point 2); the review checks them,
  no AC does.
- Deel B: AC-8 added to the same pgTAP file, and the AC-3 asserts and the `has_counted_beheer` row of
  `db/tests/functions.sql` removed with the wrapper; `test:db` and `check:snapshot` green.

## Open vragen

- **OV-1** — Timing of deel B. Aanbeveling: the PR right after deel A is merged and `main` is green, so the plan box
  closes before the API contract PRs; at the latest before phase 9.
- **OV-2** — English message wording (table in "Datawijzigingen"). Aanbeveling: as listed; `invalid ttl` for
  `ongeldige geldigheid` names the parameter `p_ttl_seconds` of `claim_one_time_use`, `state` for `stand` (an
  integration switch), and `integration` for `koppeling` follows the glossary. The owner merge approves the table.
