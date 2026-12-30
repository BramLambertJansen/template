---
status: approved
namespace: audit
model: opus
modelreden: new security definer functions and changes to app.assign_role and app.set_account_blocked (ADR 0046 point 18), and changes in src/core (withUser, route kit; point 18)
---

# Audit log of admin actions

Do not omit a heading; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

Elaboration of [ADR 0051](../adr/0051-audit-log-en-avg.md) (leading) for ADR 0020, section
Build order, steps 2 to 4; roadmap ST-04, audit part. Step 1 (requestId from the server) was built in #83:
`src/core/api/http/create-app.ts:155` uses `requestId({ headerName: '' })` (no `X-Request-Id` from the client), tested in
`src/core/api/http/create-app.test.ts:38`.

## Goal

Every admin action on an account (assign role, invite, reinvite, block, unblock) leaves, in the same transaction, an
immutable row in `app.audit_log`, with actor, database role and the server-generated `requestId`, and an app can register its
own actions without changing core.

## Part PRs

The spec is built in three PRs, in this order; each part has its own acceptance criteria and work continues only once the previous one is merged.

| Part | ADR 0020 step | Content | ACs |
|---|---|---|---|
| **A — requestId in the database** | 2 | migration `app.request_id()`; `withUser()` and the test kit set `app.request_id` | AC-1 to AC-4 |
| **B — table and writers** | 3 | migration `app.audit_log`, guard trigger, policies, grants, `app.audit`, `app.audit_account_action`, row in `app.assign_role` and `app.set_account_blocked`; pgTAP, catalog, invariant | AC-5 to AC-21 |
| **C — routes and `ctx.audit`** | 4 | `defineAuditActions`, `ctx.audit`, `src/shared/audit.ts`, invite and reinvite write their row; integration tests | AC-22 to AC-31 |

## Roles and who sees what

| Role / connection | Read `app.audit_log` | Write |
|---|---|---|
| `user` (`app_authenticated`) | nothing (0 rows) | only via `ctx.audit` of a route they have access to (app actions, `actor_id` = themselves) |
| `admin` without MFA (session `password`) | nothing (0 rows) | nothing: `can()` already gives `MFA_REQUIRED`, the functions 42501 |
| `admin` with MFA | all rows (policy `audit_log_select_admin`), still without a screen (ADR 0051 point 7) | indirectly via the account routes and `app.assign_role`/`app.set_account_blocked` |
| `app_definer` (security definer functions) | all rows (`audit_log_definer_select`) | `insert` (`audit_log_definer_insert`) |
| `app_migrator` (scripts: seed, `pnpm admin:create`) | as a member of `app_definer` | via `app.assign_role` without an actor: row with `actor_id` null and `db_role` `app_migrator`; `admin:create --reset-mfa` and `account:recover` via `app.audit_second_factor_reset` (`core.account.reset_mfa`, spec [accountbeheer](accountbeheer.md), AC-34 to AC-37). As owner and member of `app_definer` it can also insert directly or disable triggers (ADR 0051 Context, point 5): visible through `db_role`, guarded by the invariant and review of migrations |
| `api_user`, `auth_service` | no privileges | no privileges |
| `app_jobs` | does not exist yet (ADR 0020 step 6) | — ; the negative tests for this role come in that step |

Nobody can change or delete a row: `update`, `delete` and `truncate` fail for every role, including the owner with ordinary DML
(see "Out of scope" for deleting after the retention period).

## Data changes (with grants)

### Part A — migration `…_request_id.sql`

- **`app.request_id() returns text`** — `language sql stable`, no security definer, owner `app_migrator` (like
  `app.current_user_id()`): `nullif(current_setting('app.request_id', true), '')`. `revoke all … from public`; `execute` only to
  `app_definer` (the writing functions). Function catalog: class `intern`, reason "alleen gelezen door security definer-functies van
  de audit log" (OV-A1).
- **`withUser()`** (`src/core/api/db/with-user.ts`): `enterActor` sets `app.request_id` in the same `set_config` call as `app.user_id`
  and `app.session_strength`, with `is_local = true`. Applies to the rate-limit transaction and the route transaction.
- **Type**: `WithUserOptions.requestId: string`, mandatory (OV-A2). An empty string → `Error('withUser: empty requestId')`, just like an
  empty `userId` (`checkActor`). `createApp` passes `c.get('requestId')` (`src/core/api/http/create-app.ts:99`).
- **Test kit** (`src/core/api/db/test-transaction.ts`): `asUser`/`withUser` gets an optional `requestId`; without the option a
  `crypto.randomUUID()` per call.
- No table, no grant on a table, no new role.

### Part B — migration `…_audit_log.sql`

**Table `app.audit_log`** (ADR 0051 point 1), RLS `enable` and `force`:

| Column | Type | Rule |
|---|---|---|
| `id` | `bigint generated always as identity primary key` | |
| `at` | `timestamptz not null default pg_catalog.now()` | |
| `actor_id` | `text` | null = script or job; no foreign key (ADR 0051 point 13) |
| `db_role` | `text not null default session_user` | |
| `action` | `text not null` | CHECK `action ~ '^[a-z]+(\.[a-z_]+)+$'` |
| `target_type` | `text` | CHECK `target_type ~ '^[a-z_]+$'` |
| `target_id` | `text` | CHECK `target_id ~ '^[A-Za-z0-9_.:-]{1,128}$'`; no foreign key |
| `request_id` | `text` | filled by the functions from `app.request_id()` |
| `details` | `jsonb not null default '{}'` | CHECK `jsonb_typeof(details) = 'object'` and `octet_length(details::text) <= 2048` (OV-B4, OV-B5) |

Index: `(target_type, target_id, at)` and `(actor_id, at)` for the later export and the later screen (ADR 0022 step 11, ADR 0051 point 7).

**Grants** (ADR 0051 point 5; only these):
- `app_definer`: `select`, and `insert` on the columns `actor_id, action, target_type, target_id, request_id, details` (OV-B2: column grant,
  so that `id`, `at` and `db_role` always get their default); **no** `delete` in part B (OV-B1).
- `app_authenticated`: `select`.
- Nothing to `api_user`, `auth_service` or `PUBLIC`.

**Policies** (part B; the policy allowlist in the invariant is exactly these three, OV-B1):
- `audit_log_definer_insert` — `for insert to app_definer with check (true)`;
- `audit_log_select_admin` — `for select to app_authenticated using ((select app.is_mfa_admin()))`;
- `audit_log_definer_select` — `for select to app_definer using (true)`.

**Guard trigger** (ADR 0051 point 5): trigger function `app.audit_log_guard() returns trigger`, owner `app_definer`, no security
definer, `set search_path = ''`, `raise exception 'audit log is append-only' using errcode = '42501'`. Triggers
`audit_log_no_update` (`before update … for each statement`), `audit_log_no_delete` (`before delete … for each statement`) and
`audit_log_no_truncate` (`before truncate … for each statement`). Statement level, so that an `update`/`delete` that touches 0 rows
because of RLS (the owner under FORCE RLS) also fails visibly. Function catalog: class `intern`, reason "triggerfunctie van app.audit_log".

**`app.audit(p_action text, p_target_type text, p_target_id text, p_details jsonb) returns void`** — security definer, owner
`app_definer`, `set search_path = ''`, fully qualified, no overload; `execute` only to `app_authenticated`; class `client`.
In this order:
1. `app.current_user_id()` is null → 42501;
2. `p_action` starts with `core.` or `p_target_type = 'account'` → `raise exception … using errcode = '22023'`;
3. insert with `actor_id = app.current_user_id()`, `request_id = app.request_id()`; the CHECKs guard pattern and size (23514).

**`app.audit_account_action(p_action text, p_target_id text) returns void`** — same properties, class `client`:
1. not `app.is_mfa_admin()` → 42501;
2. `p_action` not in (`core.account.invite`, `core.account.reinvite`, `core.account.revoke`, `core.account.reset_link`) → 22023;
3. insert with `actor_id = app.current_user_id()`, `target_type = 'account'`, `target_id = p_target_id`, `details = '{}'`,
   `request_id = app.request_id()`.

**`app.assign_role`** (`create or replace`, same signature, owner and grants): reads the current role before the write (order and lock: spec [rollenregister](rollenregister.md), "Admin check around the lock"); after the write,
only on a real change (OV-B3), a row `core.role.assign`, `target_type` `account`, `target_id` = `p_user_id`, `details`
`{"role": <nieuw>, "previous": <oud>}` (`previous` omitted for a new account, OV-B3), `actor_id` = `app.current_user_id()`
(null for a script), `request_id` = `app.request_id()`.

**`app.set_account_blocked`** (`create or replace`, same signature, owner and grants; ADR 0043 point 15): row
`core.account.block` or `core.account.unblock` respectively, `target_type` `account`, `details` `{}`, **only on a real change**: not
if the account was already blocked (blocking) or was not blocked (unblocking). When blocking, after the `LAST_ADMIN` check,
so that a refused action never writes a row (otherwise the rollback also cleans it up).

### Part C — no migration

- **`src/core/shared/audit.ts`**: `defineAuditActions(map)` (pattern of `defineErrorCodes`). Per action `{ target: string, details: z.ZodObject }`.
  Refuses on creation (throws, so at startup): a key outside `^[a-z]+(\.[a-z_]+)+$`, a key that starts with `core.`, a
  `target` outside `^[a-z_]+$` or equal to `account`. `details` is parsed strictly (an unknown key fails).
- **`src/shared/audit.ts`** (app): `export const auditActions = defineAuditActions({})`; the template registers no app actions.
- **Route kit** (`src/core/api/route/kit.ts`): `createRouteKit({ permissions, audit })`; `RouteContext.audit(action, targetId, details)`,
  typed on the keys of `audit` and the `z.input` of their `details`. Runtime: unknown action → `Error`; parse `details` with zod
  (error → `ZodError`); then `select app.audit($1, $2, $3, $4::jsonb)` in its own `tx` with the `target` from the registration.
- **`src/api/kit.ts`**: passes `auditActions`.

## Routes and error codes

No new routes, permissions or error codes. Existing routes get an audit row:

| Method | Path | Permission | Error codes | Audit row |
|---|---|---|---|---|
| POST | `/api/accounts/invite` | `accounts:invite` | unchanged | `core.account.invite` + `core.role.assign`, both in `beforeMail` (part C; `core.role.assign` already from part B via `app.assign_role`) |
| POST | `/api/accounts/:id/reinvite` | `accounts:invite` | unchanged | `core.account.reinvite`, before the call to the service (part C) |
| POST | `/api/accounts/:id/block` | `accounts:manage` | unchanged | `core.account.block`, by the function (part B) |
| POST | `/api/accounts/:id/unblock` | `accounts:manage` | unchanged | `core.account.unblock`, by the function (part B) |
| DELETE | `/api/accounts/:id/invitation` | `accounts:invite` | — | `core.account.revoke`; built (spec accountbeheer-uitbreiding, AC-15) |
| POST | `/api/accounts/:id/reset-link` | `accounts:manage` | — | `core.account.reset_link`; built (spec accountbeheer-uitbreiding, AC-16) |

Error translation (existing, `src/core/api/errors.ts:67`): 42501 → `FORBIDDEN`; 22023 and 23514 are not translated → `INTERNAL_ERROR`
(an error in the server code, not in the client's input, and that way it ends up in the server log). A `ZodError` or unknown action in
`ctx.audit` → `INTERNAL_ERROR`. In all cases the transaction rolls back, so the action itself does too.

## Integration

n/a — no external service.

## Copy the shape of

n/a — the shapes this spec takes over are listed per item under "Reuse and UX" (the registration pattern of the error codes and the policies and functions of the rate limits and blocking).

## Reuse and UX

- **Existing components:** n/a — this spec has no screen (ADR 0051 point 7). A later `/admin/audit` gets its own spec on the
  list pattern (spec `lijstpagina`) with `PageHeader`, `ListToolbar`, `AsyncView`, `Table` (`TableHeader`, `TableBody`, `TableRow`,
  `TableHead`, `TableCell`) and `Notice`, from the facts.
- **Reuse in the API and database:** `withUser()`/`enterActor` (set_config, one place), `createRouteKit`/`defineRoute`, the
  registration pattern of `defineErrorCodes` for `defineAuditActions`, `translateDatabaseError`, the test kit `beginTestDb`, the
  function catalog (`db/tests/functions.sql`), the invariants (`db/tests/invariants.sql`), `check-policies` and `check:secdef`.
  Policies and functions follow the pattern of `app.rate_limits`/`app.consume_rate_limit` and `app.set_account_blocked`.
- **States per screen:** n/a — no screen; the visible behavior of the account routes does not change.
- **All visible text verbatim:** n/a — no new UI text and no new error code. (For the later screen: "verwijderd account" for an
  actor or target without a row in `app.accounts`, ADR 0051 point 7.)
- **Focus order and keyboard:** n/a — no screen.

## Acceptance criteria

### Part A — requestId in the database

- **audit/AC-1** — Given `withUser(actor, work, { requestId: R })`, when `work` reads `app.request_id()` (as `app_definer`, in a test in
  `src/core/api/db`, where `current_setting` is allowed), then the value is R; and via `createApp` R is the `X-Request-Id` header of the response. Test: `test/data-path/request-id.int.test.ts`
- **audit/AC-2** — Given a request with header `X-Request-Id: vervalst-door-client`, then `app.request_id()` in the transaction is not
  `vervalst-door-client` and equals the `X-Request-Id` of the response and `requestId` in the request log. Test: `test/data-path/request-id.int.test.ts`
- **audit/AC-3** — Given two consecutive `withUser` calls on the same pool connection with requestId R1 and R2, then the second sees R2, and
  after the commit `current_setting('app.request_id', true)` on that connection gives an empty value (is_local). Test: `test/data-path/request-id.int.test.ts`
- **audit/AC-4** — `withUser` with an empty `requestId` throws before a connection is taken; without `requestId` the call does not compile
  (type test). Test: `src/core/api/db/with-user.request-id.test.ts`

### Part B — table and writers

- **audit/AC-5** — Changed by ADR 0103 point 3 (the retention period from `db/migrations/20261019120000_retention.sql` adds a fourth
  policy): `app.audit_log` has RLS enabled and forced, the columns and CHECKs from "Data changes", and exactly the grants and the four
  policies (the three from part B plus `audit_log_definer_delete`); the invariant fails with a deliberate extra policy, an extra grant
  (e.g. `update` to `app_definer`) and a disabled guard trigger (check in a rolled-back transaction). Was: "exactly the
  grants and the three policies from part B". Test: `db/tests/audit_log.sql`
- **audit/AC-6** — `audit_log_definer_insert: …` — as `app_definer` an insert succeeds; as `app_authenticated` it fails with 42501. Test: `db/tests/audit_log.sql`
- **audit/AC-7** — `audit_log_select_admin: …` — an admin with MFA sees all rows; an admin with session `password` sees 0 rows; a `user`
  sees 0 rows, not even those with themselves as actor or target. Test: `db/tests/audit_log.sql`
- **audit/AC-8** — `audit_log_definer_select: …` — as `app_definer` all rows are visible. Test: `db/tests/audit_log.sql`
- **audit/AC-9** — `insert`, `update`, `delete` and `truncate` fail for `app_authenticated`; `api_user` and `auth_service` have no
  privilege at all on the table (`has_table_privilege` false for all four). Test: `db/tests/audit_log.sql`
- **audit/AC-10** — Changed by ADR 0103 point 3 (the retention period lets `app_definer` delete rows older than one year):
  `update` and `truncate` fail with 42501 as `app_definer` and as `app_migrator` (owner), even when the `where` touches 0 rows; `delete`
  touches only rows older than the retention period. Was: "`update`, `delete` and `truncate` fail with 42501 as `app_definer` and as
  `app_migrator` (owner), even when the `where` touches 0 rows." Test: `db/tests/audit_log.sql`, `db/tests/retention.sql`
- **audit/AC-11** — `app.assign_role` by an admin with MFA (role `user` → `admin`) writes exactly one row: `action` `core.role.assign`,
  `actor_id` = the admin, `db_role` = `session_user` of the test, `target_type` `account`, `target_id` = the account, `details`
  `{"role":"admin","previous":"user"}`, `request_id` = the `app.request_id` that was set. Test: `db/tests/audit_log.sql`
- **audit/AC-12** — `app.assign_role` as `app_migrator` without an actor writes a row with `actor_id` null and `db_role` `app_migrator`. Test: `db/tests/audit_log.sql`
- **audit/AC-13** — `app.assign_role` that fails (`LAST_ADMIN` from the trigger) leaves no row. Test: `db/tests/audit_log.sql`
- **audit/AC-14** — `app.set_account_blocked(id, true)` writes one row `core.account.block`; calling it again writes no second one;
  `(id, false)` writes one `core.account.unblock`; unblocking an account that is not blocked writes nothing. Test: `db/tests/audit_log.sql`
- **audit/AC-15** — Blocking that fails with `LAST_ADMIN`, `OWN_ACCOUNT`, `ACCOUNT_INVITED`, `NOT_FOUND` or 42501 leaves no row. Test: `db/tests/audit_log.sql`
- **audit/AC-16** — `app.audit` refuses: actor null (42501); `action` `core.x.y` (22023); `target_type` `account` (22023); `target_id` with
  `@` or a space or of 129 characters (23514); `details` not an object (23514); `details` of 2049 bytes (23514). `details` of exactly
  2048 bytes and `target_id` of 128 characters succeed. Test: `db/tests/audit_log.sql`
- **audit/AC-17** — `app.audit` always sets `actor_id` to `app.current_user_id()`; a `user` cannot choose another actor through any parameter. Test: `db/tests/audit_log.sql`
- **audit/AC-18** — `app.audit_account_action` refuses a `user` and an admin without MFA (42501) and an action outside the four (22023), and
  for an admin with MFA writes `target_type` `account` and `details` `{}`. Test: `db/tests/audit_log.sql`
- **audit/AC-19** — Function catalog: `app.audit` and `app.audit_account_action` `client`; `app.audit_log_guard()` and `app.request_id()`
  `intern`; all security definer functions owned by `app_definer` with an empty `search_path` (existing invariant). Process part withdrawn
  by ADR 0103. Was: "`pnpm check:secdef` green". Test: `db/tests/functions.sql`
- **audit/AC-20** — An action that fails after the row was written (in the test: `app.audit` followed by an error in the same transaction)
  leaves no row after the rollback. Test: `db/tests/audit_log.sql`
- **audit/AC-21** — Withdrawn by ADR 0103 (process evidence is not an acceptance criterion). Was: `pnpm check:snapshot` green with the new `db/schema.snapshot.sql` and `src/api/db/schema.ts`; `check-policies` finds
  an assert by name for every policy.

### Part C — routes and `ctx.audit`

- **audit/AC-22** — `POST /api/accounts/invite` by an admin with MFA writes `core.account.invite` and `core.role.assign` with `target_id` =
  the `id` from the response, `actor_id` = the admin and `request_id` = the `X-Request-Id` of the response. Test: `test/api/accounts-audit.int.test.ts`
- **audit/AC-23** — `POST /api/accounts/invite` with an existing email address (`ALREADY_EXISTS`) writes no row. Test: `test/api/accounts-audit.int.test.ts`
- **audit/AC-24** — `POST /api/accounts/:id/reinvite` writes one `core.account.reinvite`; with an unknown ID (`NOT_FOUND`) or an active
  account (`ALREADY_ACTIVE`) no row. Test: `test/api/accounts-audit.int.test.ts`
- **audit/AC-25** — `POST /api/accounts/:id/block` and `/unblock` write through the route exactly the rows from AC-14, with the `request_id` of the
  response; a refused block (`LAST_ADMIN`, `OWN_ACCOUNT`) none. Test: `test/api/accounts-audit.int.test.ts`
- **audit/AC-26** — An `X-Request-Id` from the client ends up in none of the audit rows of AC-22 to AC-25. Test: `test/api/accounts-audit.int.test.ts`
- **audit/AC-27** — `user` and admin without MFA on each of these routes: `FORBIDDEN` or `MFA_REQUIRED` respectively, no row. Test: `test/api/accounts-audit.int.test.ts`
- **audit/AC-28** — `defineAuditActions` throws on a key `core.x.y`, a key outside the pattern, `target` `account` and a `target`
  outside the pattern (unit). Test: `src/core/shared/audit.test.ts`
- **audit/AC-29** — `ctx.audit` with an unregistered action does not compile (type test) and throws at runtime; with `details` that do not fit the
  schema or contain an extra key, the route fails with `INTERNAL_ERROR` and there is no row and no effect of the route. Test: `src/core/api/route/audit.test.ts`
- **audit/AC-30** — A fixture app registers an action (e.g. `note.archive`, target `note`) without changing `src/core`; `ctx.audit`
  writes a row with the actor of the session and the `request_id` of the response (test in core, as for error codes; `.claude/rules/core.md`). Test: `test/audit/ctx-audit.int.test.ts`
- **audit/AC-31** — The route that calls `ctx.audit` and then fails leaves no row. Test: `test/audit/ctx-audit.int.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Invite: `auth_service` creates the account (own connection, already committed), then the commit of the route fails | account exists without a role and without an audit row; visible in the request log with status 500 (ADR 0051 point 9, accepted) | `INTERNAL_ERROR` |
| Invite: `beforeMail` fails (role or audit row) | `inviteUser` deletes the account again; role and row roll back | that of the error |
| Invite: sending mail fails after `beforeMail` | withdrawn with the mail outbox (spec `mail-outbox`, part B): the route no longer sends mail; an SMTP error puts the outbox row into backoff, role and row stay | — (200) |
| Reinvite: service succeeds (own connection), commit of the route fails | withdrawn with the mail outbox (part B): the old tokens are gone before the commit, no mail goes out and no row or audit row is created; the admin invites again | `INTERNAL_ERROR` |
| Blocking an account that is already blocked | no change, no row (ADR 0043 point 15) | — (200) |
| Assigning a role equal to the current one (e.g. `admin:create` on an existing admin) | see OV-B3 | — |
| Account deleted later (ADR 0051, out of scope) | rows stay with the old ID; no foreign key | — |
| `app_migrator` inserts a row directly with a made-up `actor_id` | possible (acknowledged, ADR 0051 point 5); `db_role` = `app_migrator` gives it away; migrations are a protected path | — |
| `app_migrator` disables the guard trigger (`alter table … disable trigger`) | possible as owner; the invariant in pgTAP (`pnpm test:db`) fails for every migration that leaves it that way | — |
| Request without a database (`/api/health`, CSRF refusal) | no transaction, no row | — |
| GET route (read only) | `app.request_id` is set as well; writing is not possible (read only) and does not happen | — |
| Script without a request (seed, `admin:create`) | `request_id` null | — |

## Also affects

- `src/core/api/db/with-user.ts`, `types.ts`, `test-transaction.ts`; `src/core/api/http/create-app.ts`; `src/core/api/route/kit.ts`;
  new `src/core/shared/audit.ts` — protected path `src/core/`, owner approval.
- `src/api/kit.ts` (protected), new `src/shared/audit.ts`, `src/core/api/account/actions.ts` (protected).
- `src/core/shared/limits.ts`: `MAX_AUDIT_DETAILS_BYTES = 2048` and `MAX_AUDIT_TARGET_ID_LENGTH = 128`, with a reference to the CHECK in
  the migration (one source in TypeScript; the pgTAP test AC-16 proves the limit in the database).
- `db/tests/functions.sql` and `db/tests/invariants.sql`: rows added in the same PR as the migration (catalog, allowlist); new
  `db/tests/audit_log.sql`. Existing asserts in `db/tests/user_roles.sql` and `db/tests/account_blocking.sql` keep applying; if they count
  rows or plan a fixed number, the PR names the change with a reason.
- `db/schema.snapshot.sql`, `src/api/db/schema.ts` — generated.
- `docs/framework.md` §6: paragraph audit log (append-only, policy allowlist, invariant, `app.request_id`) — protected, owner approval
  (ADR 0021 Consequences). §12 no longer contains a row "Audit log".
- `.claude/rules/api.md`: `ctx.audit` and the audit row for core actions — protected.
- `docs/specs/accountbeheer-uitbreiding.md:158`: the sentence "Daarover is nog geen besluit" is dropped; reference to this spec.
- `docs/roadmap.md` ST-04 (update the state per part), `CHANGELOG.md`.

## Out of scope

- **Retention period and cleanup** (ADR 0020 steps 5 and 8, ADR 0051): `app.retention`, `app.retention_cutoff(regclass)`, the row for
  `app.audit_log` (1 year), the pgTAP requirement `keep ≥ 1 jaar`, `app.purge_expired`. **Relation to this spec:** in part B nobody can
  delete a row: no `delete` grant, no delete policy, and the guard trigger `audit_log_no_delete` always fails. Step 5 adds in
  one migration: the policy `audit_log_definer_delete` (`using (at < app.retention_cutoff('app.audit_log'))`), `delete` to
  `app_definer`, and replaces `audit_log_no_delete` with a row trigger that refuses only a row within the period; the policy allowlist
  in the invariant then grows to the four of ADR 0051 point 5 (OV-B1).
  **Period and size until step 5:** until then the table grows without cleanup; that is deliberate and small (one row per admin action, `details`
  ≤ 2 KB). The period is not an env setting: it is in `app.retention` and changes with a migration, so that it is reviewable and has one
  source for export and the privacy register. An app may extend it; shortening it below 1 year requires a change to the pgTAP requirement and so
  review by the owner.
- **Role `app_jobs`**, the runner, the mail outbox (ADR 0020 steps 6, 7, 9) and with them the test "mail fails later, row stays" (ADR 0021 Tests).
- **Export and deletion** (ADR 0051, ADR 0020 steps 11 and 12), including `core.account.delete` and the definer function that reads a
  user's rows.
- **Screen `/admin/audit`** (ADR 0051 point 7): its own spec.
- **Read actions, login, failed attempts**, export to external immutable storage (ADR 0051 point 8).
- The revoke and reset-link routes themselves (spec `accountbeheer-uitbreiding`); only their audit row is here (OV-C1).

## Open questions

- **OV-A1 — Class of `app.request_id()`.** `intern`, only `execute` to `app_definer`, or `client` (also readable by
  `app_authenticated`). Recommendation: `intern`; nothing in the API needs to read it.
- **OV-A2 — `requestId` mandatory in `withUser`.** Mandatory (every caller must pass it, core tests and fixtures change along) or
  optional (a row without `request_id` is possible). Recommendation: mandatory; the test kit creates one itself.
- **OV-B1 — Policy allowlist before the retention catalog.** ADR 0021 point 6 names "exactly" four policies, of which
  `audit_log_definer_delete` uses `app.retention_cutoff`, which only exists in step 5. (a) In part B three policies, no `delete` grant,
  delete always refused; step 5 adds the fourth. (b) Already now an `app.retention_cutoff` with a fixed period. Recommendation: (a); (b)
  fills in a period before the catalog is decided. (a) temporarily departs from the letter of the ADR: approval requested.
- **OV-B2 — Column grant for insert.** ADR 0021 says `insert` to `app_definer`. A column grant without `id`, `at` and `db_role` prevents
  a (future) definer function from forging the time or database role. Recommendation: column grant.
- **OV-B3 — Row on an unchanged role and shape of `details`.** Does `app.assign_role` write a row when the role stays the same
  (`admin:create` on an existing admin, upsert)? And omit `previous` or `null` for a new account? Recommendation: only on a real
  change (like blocking, ADR 0043), and omit `previous`.
- **OV-B4 — Guard the content of `details` in the database.** ADR 0021 leaves the content to zod per action. Extra: a CHECK that every
  string value in `details` follows the pattern of `target_id` (no `@`, no space), via `jsonb_path_exists`; then a definer function
  of an app also keeps an email address or free text out of it. Recommendation: add it, with flat objects (no nested objects or
  arrays). Without approval: only object and size, as in the ADR.
- **OV-B5 — Measuring "2 KB".** `octet_length(details::text) <= 2048` (bytes of the text form) or `pg_column_size`. Recommendation:
  `octet_length(details::text)`; deterministic and equal to what the API measures.
- **OV-C1 — Revoke and reset link.** Those routes did not exist yet at the time; built since (spec accountbeheer-uitbreiding). (a) This spec only records that they call `app.audit_account_action` with
  `core.account.revoke`/`core.account.reset_link` before the service, and the PR that builds them adds the row and the tests; (b)
  part C waits for those routes. Recommendation: (a); the allowlist in the function already contains the four actions.
- **OV-C2 — Calling `app.audit_account_action` from the route.** (a) Directly with `tx.execute(sql\`select app.audit_account_action(…)\`)`,
  like `app.assign_role` now; (b) a typed helper in core. Recommendation: (a); no new core API, the allowlist and AC-22/AC-24 catch a
  typo.

## Test plan

Evidence matrix (tester writes red before the developer; for the migrations one `pnpm test:db` run, ADR 0046 point 23).

| Evidence | Kind | Place | AC |
|---|---|---|---|
| requestId from the server in the transaction, also with a forged header | integration | `src/core/api/db/with-user.int.test.ts` (withdrawn) or `src/core/api/http/*.int.test.ts` | AC-1, AC-2 |
| is_local: no leak to the next transaction on the same connection | integration (leak test, direct and via the pooler) | extend the existing data-path leak test | AC-3 |
| empty/missing requestId | unit + type test | `src/core/api/db/with-user.test.ts` | AC-4 |
| invariant: RLS, grants, exactly four policies (since the retention period, ADR 0103), triggers enabled, with a deliberate error | pgTAP | `db/tests/invariants.sql`, `db/tests/audit_log.sql` | AC-5 |
| per policy an assert by name (`audit_log_definer_insert: …`, `audit_log_select_admin: …`, `audit_log_definer_select: …`) | pgTAP | `db/tests/audit_log.sql` | AC-6 to AC-8 |
| negative test per forbidden role: `app_authenticated` (insert/update/delete/truncate), `api_user` and `auth_service` (privileges), `app_definer` and `app_migrator` (update/truncate; delete only after the retention period) | pgTAP | `db/tests/audit_log.sql`, `db/tests/retention.sql` | AC-9, AC-10 |
| reader forbidden: `user`, admin without MFA | pgTAP | `db/tests/audit_log.sql` | AC-7 |
| `app.assign_role` writes one row with actor, `db_role`, `request_id`; script without an actor | pgTAP | `db/tests/audit_log.sql` | AC-11, AC-12 |
| rollback with action: `LAST_ADMIN` on assign_role and blocking, other refusals, error after writing | pgTAP | `db/tests/audit_log.sql` | AC-13, AC-15, AC-20 |
| only on a real change (blocking/unblocking) | pgTAP | `db/tests/audit_log.sql` | AC-14 |
| allowlist failures: `app.audit` (`core.*`, `account`, pattern, size, actor null), `app.audit_account_action` (action outside the four, `user`, no MFA) | pgTAP | `db/tests/audit_log.sql` | AC-16 to AC-18 |
| function catalog and security definer | pgTAP | `db/tests/functions.sql` | AC-19 |
| invite/reinvite/block/unblock write their row with the `request_id` of the response; failure leaves nothing | integration (real database, test kit) | `src/api/routes/accounts.int.test.ts` (withdrawn) | AC-22 to AC-25 |
| forged `X-Request-Id` does not end up in the row | integration | same | AC-26 |
| forbidden role per route, no row | integration | same | AC-27 |
| `defineAuditActions` refuses `core.*`, `account`, patterns | unit | `src/core/shared/audit.test.ts` | AC-28 |
| `ctx.audit`: unregistered action (type test with `expectTypeOf`), zod error, extra key → `INTERNAL_ERROR` and no effect | unit + integration | `src/core/api/route/*.test.ts`, fixture app | AC-29, AC-31 |
| app registers its own action without changing core | integration with fixture | `src/core/api/route/*.int.test.ts` | AC-30 |

Gates per part: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm ratchet`, `pnpm test:unit`, `pnpm check:migrations`
(A, B), `pnpm check:secdef` (B), `pnpm test:db` and `pnpm check:snapshot` (A, B, C). Not in this spec: the negative tests for
`app_jobs` (step 6) and `keep ≥ 1 jaar` (step 5).
