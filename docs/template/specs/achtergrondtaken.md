---
status: approved # voorstel | goedgekeurd | vervallen — alleen de eigenaar zet goedgekeurd; gebouwd volgt uit de AC-dekking (ADR 0104)
namespace: jobs
model: opus
modelreden: new database role and security definer functions app.purge_expired and app.retention_targets (ADR 0046 point 18), concurrency via advisory locks and the stop order (point 18), and changes in src/core (db, auth, new folder jobs; point 18)
---

# Background jobs: retention catalog, role `app_jobs`, runner and purging

Do not omit a heading; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

Elaboration of [ADR 0050](../adr/0050-achtergrondtaken-en-mail-outbox.md) (leading; was ADR 0020, section Build order, steps 5 to 8), and of
[ADR 0051](../adr/0051-audit-log-en-avg.md) point 14 (retention catalog); roadmap ST-03 (and the retention catalog part of ST-05). Steps 1 to 4 were
built in #128 (spec [audit-log](audit-log.md)): `app.request_id()` and `app.audit_log` are in `db/schema.snapshot.sql:207` and `:403`.
Step 9 (mail outbox) is in the spec [mail-outbox](mail-outbox.md) and waits for all four parts of this spec.

**Deviations from the ADRs: processed.** The deviations from ADR 0018, 0020, 0021 and 0022 that this spec recorded on 2026-10-19
(`withJob({ name, key }, work, options?)` with the waiting variant, the longest rate-limit window of 60 s, `app.retention_targets()`
instead of `select` on `app.retention`, `delete` within the retention period returns 0 rows under FORCE RLS) have been, since the consolidation of
2026-10-21, in the accepted ADRs [0050](../adr/0050-achtergrondtaken-en-mail-outbox.md) points 1–3 and 5,
[0051](../adr/0051-audit-log-en-avg.md) points 5 and 14, and the owner decision on readiness (OV-C4, 2026-11-11) in
[0049](../adr/0049-readiness-en-productie-image.md) point 3. A separate amending ADR before part C is therefore no longer needed
(revision 2026-11-26, see "Open questions").

## Goal

Every table in `public` and `app` has a recorded retention period, and a runner in the API process purges expired rows (app tables
as `app_jobs`, `better_auth` as `auth_service`), in batches under an advisory lock, without the runner making connections itself.

## Part PRs

Part A is built (#209 et seq.). Parts B, C and D come together in one PR (revision 2026-11-26): the amending ADR is withdrawn (see
above), C builds on B and D on C, and each part keeps its own acceptance criteria.

| Part | ADR 0020 step | Content | Waits for | ACs |
|---|---|---|---|---|
| **A — retention catalog** | 5 | migration `app.retention`, `app.retention_cutoff(regclass)`, a row per existing table, delete policy and row trigger on `app.audit_log`, restrictive delete policy on `app.rate_limits`, invariant, generator template | — (audit log is built) | AC-1 to AC-10 |
| **B — role `app_jobs`** | 6 | `db/init/01-roles.sql`, migration with `usage`, mandatory env `JOBS_DATABASE_URL` with demo password, class `job` in the function catalog, invariants, runbook for all roles, framework §6 | A | AC-11 to AC-18 |
| **C — runner** | 7 | `src/core/api/jobs/` (registry, `startJobs`, `runJobsOnce`), `withJob()` (try and waiting variant) and `checkJobsDatabase()` in `src/core/api/db`, startup check and stop order in `runServer`/`composeServer` (`src/core/api/server.ts`, `src/core/api/server/compose.ts`), export lists | B | AC-19 to AC-29, AC-44; one stop deadline (review 2026-12-01): AC-46 to AC-48 |
| **D — purging** | 8 | migration `app.purge_expired` and `app.retention_targets` (class `job`), `purgeExpired()` in `src/core/api/auth`, `AUTH_RATE_LIMIT_WINDOW_SECONDS` and `AUTH_RATE_LIMIT_KEEP_SECONDS`, the two core jobs | A, C | AC-30 to AC-43 |

## Roles and who sees what

| Role / connection | `app.retention` | `app.purge_expired`, `app.retention_targets` | purge `better_auth` |
|---|---|---|---|
| `user`, `admin` (`app_authenticated` via `api_user`) | nothing | no `execute` | no |
| `app_definer` (security definer functions) | `select` (policy `retention_definer_select`) | is the owner; deletes only what the delete policy of the table allows | no |
| `app_jobs` (new, part B) | no table right; reads via `app.retention_targets()` | only `execute` on functions of class `job` | no |
| `auth_service` (pool of Better Auth) | nothing | no `execute` | yes, only via `purgeExpired()` in `src/core/api/auth` (ADR 0041) |
| `app_migrator` | owner; rows via migrations | owner of the tables; member of `app_definer` (`db/init/01-roles.sql:34`) | — |

`app_jobs` has no rights on tables (in `public`, `app` and `better_auth`), no `TRUNCATE`, `REFERENCES` or `TRIGGER`, and no
`execute` on functions of class `client`, `intern` or `auth`.

## Data changes (with grants)

### Part A — migration `…_retention.sql`

**Table `app.retention`** (ADR 0051 point 14), RLS `enable` and `force`:

| Column | Type | Rule |
|---|---|---|
| `table_name` | `regclass primary key` | |
| `time_column` | `text` | null only if `keep` is null |
| `keep` | `interval` | null = as long as the account exists; otherwise CHECK `keep >= interval '0'` |
| `purger` | `text not null` | CHECK `purger in ('app', 'auth')` |
| `reason` | `text not null` | CHECK `length(trim(reason)) > 0` |

- Grants: only `select` to `app_definer`. Nothing to `app_authenticated`, `api_user`, `auth_service`, `app_jobs`, `PUBLIC`.
- Policy `retention_definer_select` — `for select to app_definer using (true)`.
- **`app.retention_cutoff(p_table regclass) returns timestamptz`** — `language plpgsql stable`, security definer of `app_definer`,
  `set search_path = ''`, no overload: `pg_catalog.now() - keep`; `'-infinity'` if `keep` is null; a table without a row →
  `raise exception … using errcode = '22023'`. `execute` only to `app_definer`. Function catalog: class `intern`, reason
  "gelezen door policies en triggers met een termijn".
- **Rows** (one source for the registry; `app` = purged by `app.purge_expired`, `auth` = by `purgeExpired()`):

| `table_name` | `time_column` | `keep` | `purger` | Source |
|---|---|---|---|---|
| `app.retention` | null | null | `app` | "configuratie" (ADR 0051 point 14) |
| `public.user_roles` | null | null | `app` | disappears with the account (cascade) |
| `app.audit_log` | `at` | `1 year` | `app` | ADR 0051 point 6 |
| `app.rate_limits` | `window_start` | `60 seconds` (= `RATE_LIMIT_WINDOW_SECONDS`) | `app` | spec rate-limit, line 40; OV-A1 |
| `better_auth.session` | `createdAt` | `7 days` (= `SESSION_ABSOLUTE_SECONDS`) | `auth` | ADR 0041 |
| `better_auth.verification` | `expiresAt` | `0 seconds` | `auth` | the validity is already in `expiresAt` |
| `better_auth."rateLimit"` | `lastRequest` (epoch ms, `bigint`) | `60 seconds` (= `AUTH_RATE_LIMIT_KEEP_SECONDS`, part D; longest window of Better Auth) | `auth` | OV-A3, OV-A4 |
| `better_auth."user"`, `account`, `"twoFactor"` | null | null | `auth` | with the account; OV-A3 |

- **`app.audit_log`** (spec audit-log, "Out of scope", OV-B1 there): policy `audit_log_definer_delete` — `for delete to app_definer using
  (at < (select app.retention_cutoff('app.audit_log')))`; grant `delete` to `app_definer`; trigger `audit_log_no_delete` (statement)
  is dropped and becomes `audit_log_delete_expired_only` (`before delete … for each row`, function `app.audit_log_guard_delete()`, owner
  `app_definer`, no security definer, class `intern`, reason "triggerfunctie van app.audit_log"): refuses with 42501 every row with
  `at >= app.retention_cutoff('app.audit_log')`. `update` and `truncate` stay refused at all times. The audit invariant in
  `db/tests/invariants.sql` changes in three places: the policy allowlist (`:139`, `:142`) becomes the four of ADR 0051 point 5, the grant allowlist
  (`:151`–`:152`) gets `('app_definer', 'DELETE')`, the trigger allowlist (`:163`) the new name.
  **Note:** `app_migrator` is owner and member of `app_definer`; under FORCE RLS it falls under `audit_log_definer_delete`, so a
  `delete` of a row within the retention period returns 0 rows (the policy filters before the trigger). The trigger is the boundary for whoever bypasses RLS
  (owner after `no force row level security`).
- **`app.rate_limits`**: policy `rate_limits_definer_delete_expired` — `as restrictive for delete to app_definer using (window_start <
  (select app.retention_cutoff('app.rate_limits')))`, next to the existing permissive `rate_limits_definer_all` (`db/schema.snapshot.sql:782`),
  which stays unchanged for `app.consume_rate_limit`.
- **Invariant "retention catalogue"** (`db/tests/invariants.sql`), with a deliberate error per rule:
  1. every table (`relkind in ('r', 'p')`) in `public` and `app` has a row, except `public.schema_migrations`;
  2. no row refers to a table that does not exist;
  3. `purger = 'app'`: table in `public` or `app`; `purger = 'auth'`: table in `better_auth`;
  4. `purger = 'app'` and `keep` not null: `time_column` is a column of type `timestamptz`, `app_definer` has `select` and `delete`,
     and every permissive delete policy `to app_definer` calls `app.retention_cutoff`, or there is a restrictive delete policy that does;
  5. `app.audit_log` has `keep >= interval '1 year'` (spec audit-log, "Out of scope").
- **Generator** (`scripts/kit/templates/migration.sql.tmpl`): `insert into app.retention values ('public.__tabel__', null, null, 'app',
  'verdwijnt met het account (owner_id, on delete cascade)')` (OV-A5).

### Part B — role `app_jobs`

- **`db/init/01-roles.sql`**: `create role app_jobs login noinherit password 'app_jobs';`, `alter role app_jobs set statement_timeout = '5s'`
  and `idle_in_transaction_session_timeout = '10s'` (OV-B3); `connect` added to the `grant connect` line (`:30`).
  `db/init` runs only on an empty container: an existing local database gets the role only after recreating the volume
  or by hand (note "Bij een update").
- **Migration `…_app_jobs.sql`**: `grant usage on schema app to app_jobs`. No table grants. The migration fails if the role does not exist:
  in every environment the runbook first.
- **Runbook** `docs/operations/rollen.md` (new): all roles from `db/init/01-roles.sql` per environment with real secrets, attributes,
  timeouts and `connect` (OV-B2); fills in the reference in framework §6 (`:182`).
- **Env** (`src/core/api/env.ts`): `JOBS_DATABASE_URL` mandatory (postgres URL, like `DATABASE_URL`, OV-B1); `'app_jobs'` in
  `DEMO_DB_PASSWORDS` and in the loop of `checkSecrets`; `Env.jobsDatabaseUrl`. Demo value in `.env.example` and
  `db/test.env` (`postgres://app_jobs:app_jobs@…`), passed on in `compose.yaml` (runner env) and in `scripts/check-image.sh` (see AC-17).
  The workflows in `.github/` set no database URLs (the runner reads `db/test.env`); nothing changes there.
- **Function catalog** (`db/tests/functions.sql`): class `job` added (CHECK on the class); `verkeerde_grants` also looks at
  `app_jobs`: `job` → executable for `app_jobs` and for no API role; `client`, `intern` and `auth` → not for `app_jobs`.
- **Role attributes** (`db/tests/role_attributes.sql`): the role lists and the message about who may log in get `app_jobs`.
- **Invariants** (`db/tests/invariants.sql`): `app_jobs` in `verboden_rechten` (`:22`); new: `app_jobs` has no table or
  column right in `public`, `app` and `better_auth`, no `usage` on `better_auth`, and the role attributes `noinherit`, no superuser,
  `createrole`, `createdb`, `bypassrls`, member of no role.

### Part C — runner (no migration)

- **`src/core/api/db`**: `withJob({ name, key }, work, options?)` (new `with-job.ts`) on its own pool as `app_jobs` (`createPool`,
  `src/core/api/db/pool.ts`, gets `application_name` and size as an optional parameter; for jobs `jobs`, size 2, smaller than the
  API pool of 5). One transaction, first `current_user = session_user = 'app_jobs'` (otherwise refuse and discard the connection), then the
  lock in two-key form (`JOB_LOCK_NAMESPACE`, `key`):
  - by default `pg_catalog.pg_try_advisory_xact_lock(…)`: `false` → rollback, `work` does not run, result `{ ran: false }`;
  - with `{ wait: true }` `pg_catalog.pg_advisory_xact_lock(…)`: waits, bounded by the `statement_timeout` of `app_jobs` (5 s); expired →
    error (57014), transaction rolled back;
  - lock acquired → `work(tx)` with Drizzle `tx`, commit, `{ ran: true, value }`.
  No `set_config` of an actor: `app.current_user_id()` is null, so every function of class `client` refuses. Errors pass through
  untranslated (a job has no client; the runner logs only the error class). `closeDatabase()` also closes this pool
  (`src/core/api/db/index.ts`). After `closeDatabase()` every `withJob` fails.
- **Startup check** (ADR 0049 point 3, OV-C4 decided (b) and (c)): `checkJobsDatabase()` in `src/core/api/db/index.ts` takes one
  connection from the pool of `withJob`, checks `select session_user` = `app_jobs` and returns it; a refused login, an
  unreachable database or a URL with the credentials of another role fails. `composeServer` calls it before `startServer`; if it fails,
  the server does not start and the process stops (the error of `runServer` goes to the top-level `await` in `src/api/server.ts`).
  Readiness (`pingDatabase()`, `GET /api/ready`) does not change: one ping as `api_user`. A later failed round gives a log line (AC-26).
- **Export list** of `src/core/api/db` (`index.ts`): `withUser()`, `withJob()`, `checkJobsDatabase()`, `pingDatabase()`,
  `closeDatabase()` (plus `audit.ts`, `integration-switch.ts`, `testing.ts`). `withJob`, `checkJobsDatabase`, `pingDatabase` and
  `closeDatabase` only from `src/core/api/server.ts` (lint rule `no-restricted-imports`, as now for `pingDatabase`).
- **`src/core/api/jobs/`** (no import of `pg`, `.dependency-cruiser.mjs` still applies):
  - `JOB_LOCK_NAMESPACE` (one fixed `int4`, `lock.ts`; also read by `with-job.ts` and `purge.ts` in auth) and job numbers 1–99 for core,
    from 100 for the app (OV-C2): `CORE_JOB_KEYS` with `purgeAuth = 1` and `purge = 2`.
  - `JobDefinition` = `{ name, key, intervalSeconds?, run(deps) }`; `deps` = `{ withJob, signal, log }` (`signal`: an `AbortSignal` that
    `stop()` aborts; a job starts no new batch after the abort; `log`: the `JobLog` of the runner, since spec `mail-outbox`
    part B, so that a job logs through the same logger as the runner). `validateJobs({ core, app })` throws on a duplicate number, a
    core job outside 1–99, an app job below 100 or above 2³¹−1 (`int4` of the lock), or a non-integer number.
  - `startJobs({ core, app, withJob, log? })` → `{ stop }`: a loop of its own per job; the first round immediately (OV-C1), then
    `intervalSeconds` (default `JOBS_INTERVAL_SECONDS = 60`, `src/core/shared/limits.ts`) after the end of the previous round, so per
    process a job never runs twice at the same time. `stop()` aborts `signal` (no new round and no new batch), wakes
    waiting loops and waits until the running batch is done.
  - `runJobsOnce({ core, app, withJob, log? })`: every job exactly one round, in parallel, waits until all are done (ADR 0050 point 7; the template
    ships no adapter).
  - An error in a job is logged as a JSON line (`writeJsonLine`, `src/core/api/obs/request-log.ts`): `{ job, outcome: 'error',
    durationMs, errorClass }` with `errorClass` the class and, for database errors, the SQLSTATE; never `message`, SQL or address. A successful
    round logs nothing (no noise per minute). The error does not stop the process.
  - `coreJobs({ purgeExpired })` supplies the two core jobs of part D.
- **Wiring** (`runServer` in `src/core/api/server.ts` passes the parts, `composeServer` in `src/core/api/server/compose.ts` wires them):
  `ServerConfig` gets an optional field `jobs` (the jobs of the app). `start()`: `checkJobsDatabase()` → `startServer` → `startJobs`.
- **Stopping** (one deadline; finding `shutdown-timeout-applied-twice`, review 2026-12-01): on the signal one deadline of
  `SHUTDOWN_TIMEOUT_MS` starts for the whole stop (`startServer`, `src/core/api/http/serve.ts`). At the same time the drain starts (no new
  connections, running requests finish) and `onStopping`: `jobs.stop()` (no new round or batch; waits for the running batch).
  `onStopped` closes `closeDatabase()` and `auth.closePool()` and starts as soon as the drain has finished and `onStopping` has finished (succeeded or
  failed), or at the latest at the deadline: an `onStopping` that hangs (an SMTP send, an unreachable database) does not hold up the stop
  longer than the deadline. `onStopped` is always called exactly once, also when no time is left, and gets the
  remaining time until the deadline (`closeWithin(max(0, rest))`). At the deadline running connections are cut; with that the drain has
  finished. Closing counts as successful if `onStopped` has finished within the remaining time; with remaining time 0 that is only an
  `onStopped` that finishes immediately (without I/O), so with real pools a request that hangs until the deadline ends in the deadline error.
  That error is `resources not closed within <n> ms`, with `<n>` = `shutdownTimeoutMs` (the whole deadline, not the remaining time); a
  hanging batch rolls back when the process ends. Error precedence: if `onStopping` fails, `stop()` returns that error (after `onStopped`);
  otherwise, if the deadline has passed, the deadline error; otherwise the error of `onStopped`. `stop()` is idempotent: a second signal starts no second
  deadline and does not call `onStopping` and `onStopped` again. `onStopping` is optional in `ServeOptions`; without it the
  order stays drain → `onStopped`. `composeServer` reads `runner.jobs` only when stopping (the runner starts after `startServer`), and
  `onStopped` does not stop the jobs itself.
- **Extension point**: an app registers its own jobs with `jobs` in the `runServer` call of `src/api/server.ts`, without changing
  core (core test, R-ARCH-02).

### Part D — migration `…_purge_expired.sql`, `purgeExpired()` and limits

- **`app.retention_targets() returns setof regclass`** — security definer of `app_definer`, `set search_path = ''`, `stable`, no
  overload; class `job`, `execute` only to `app_jobs`. Returns the tables with `purger = 'app'` and `keep` not null, sorted by name (OV-A6).
- **`app.purge_expired(p_table regclass, p_batch integer) returns integer`** — security definer of `app_definer`, `set search_path = ''`,
  no overload; class `job`, `execute` only to `app_jobs`. In this order: no row in `app.retention` → 22023; `purger <> 'app'`
  → 22023; a partitioned table (`relkind 'p'`, `ctid` is per partition) → 22023; `p_batch` outside `1 … 1000`
  (`MAX_PURGE_BATCH`) → 22023; `keep` null → `0`; otherwise it deletes at most `p_batch` rows with
  `<time_column> < app.retention_cutoff(p_table)` (dynamic SQL with `format('%s', p_table)` and `%I` for the column; with an empty
  `search_path` the table name always has a schema) and returns the count. The delete policy of the table is the second boundary.
- **`purgeExpired()`** in `src/core/api/auth` (new `purge.ts`, export via `src/core/api/auth/index.ts`), as `auth_service` on the pool of
  Better Auth (`createAuth` in `src/core/api/auth/auth.ts`, as `auth.purgeExpired`). Per table batches of `MAX_PURGE_BATCH`, at most
  `MAX_PURGE_BATCHES_PER_ROUND` per table, each batch its own transaction with the same lock form (`JOB_LOCK_NAMESPACE`, job number
  `CORE_JOB_KEYS.purgeAuth`; lock taken → skip that table until the next round, no error). A batch deletes via
  `ctid in (select ctid … limit $1)`: `session` with `"expiresAt" < now()` **or**
  `"createdAt" < now() - SESSION_ABSOLUTE_SECONDS` (with "stay signed in" switched off also every session with that mark, spec
  [stay-signed-in](stay-signed-in.md)); `verification` with `"expiresAt" < now()`; `"rateLimit"` with
  `"lastRequest" < epoch-ms(now()) - AUTH_RATE_LIMIT_KEEP_SECONDS * 1000`. Retention periods from `limits.ts`, not from `app.retention`.
- **Registry**: two core jobs, `core.purge_auth` (calls `purgeExpired()`) and `core.purge`: per table from `app.retention_targets()` a series of `withJob` +
  `app.purge_expired`, until a batch returns fewer than `MAX_PURGE_BATCH` or `MAX_PURGE_BATCHES_PER_ROUND` is reached. If `withJob` returns
  `{ ran: false }` (another instance holds the lock), `core.purge` stops for that table and continues with the next; no error, the
  rest follows in the next round. For this every table has the same job key of `core.purge` (one batch at a time across all instances).
- **`src/core/shared/limits.ts`**: `MAX_PURGE_BATCH = 1000`, `MAX_PURGE_BATCHES_PER_ROUND = 100` (OV-D1), and for Better Auth (OV-A4):
  - `AUTH_RATE_LIMIT_WINDOW_SECONDS = 10`: the default window, set explicitly in `src/core/api/auth/options.ts` (`rateLimit`, now `:256`)
    (`rateLimit: { enabled: true, storage: 'database', window: AUTH_RATE_LIMIT_WINDOW_SECONDS }`); equal to the current default
    (`better-auth/dist/context/create-context.mjs:174`), so no change in behavior;
  - `AUTH_RATE_LIMIT_KEEP_SECONDS = 60`: the purge period = the longest window that Better Auth 1.7.31 uses (the same in 1.7.7). Besides the default window
    Better Auth has fixed rules: 10 s for `/sign-in*`, `/sign-up*`, `/change-password*`, `/change-email*` and **60 s** for
    `/request-password-reset`, `/send-verification-email`, `/forget-password*` and two `/email-otp/…` paths
    (`better-auth/dist/api/rate-limiter/index.mjs:305`–`:318`); the two-factor plugin uses 10 s. `/request-password-reset` and
    `/send-verification-email` are in `DISABLED_PATHS` (`src/core/api/auth/options.ts:59`, `:74`) and get a 404 before the rate limit
    (`better-auth/dist/api/index.mjs:171`), but `/forget-password*` and `/email-otp/*` do not, and the rate limit runs before routing
    (`:175`): an anonymous request on those paths creates a row with a 60 s window. Better Auth purges by itself with the same longest window
    (`rate-limiter/index.mjs:82`, `:187`–`:195`).
  Equality tests against the bound in `app.purge_expired` and the rows in `app.retention`.
- **Testability of the 60 s** (the rules are not exported): (1) a unit test requires the installed `better-auth` to be exactly `1.7.31`
  (`package.json`), with the reference to `rate-limiter/index.mjs:305`–`:318` in the test; on an update it fails and the retention period must
  be determined again; (2) an integration test: four anonymous requests on `/api/auth/forget-password/x` within 60 s give `429` on the fourth,
  also when `purgeExpired()` runs between the third and the fourth (purging does not shorten a running window). If during the build a rule
  turns out to be longer than 60 s, the developer stops and asks (fill in no other value).

## Routes and error codes

n/a — no routes, permissions or error codes. Database errors of a job do not go to a client: they are logged. 22023 and 42501
from the functions are errors in the server code.

## Integration

n/a — no external service; the jobs run in the own process against the own database.

## Copy the shape of

n/a — parts A to D are built; the shape is in the files that "Also affects" and the test plan name.

## Reuse and UX

- **Existing components:** n/a — no screen; the facts (`node scripts/kit/facts.mjs`) name no component for background jobs.
- **Reuse in API and database:** `createPool`/`ignoreIdleErrors` (`src/core/api/db/pool.ts`), `closeWithin` and `onStopped`
  (`src/core/api/http/serve.ts`), `writeJsonLine` (`src/core/api/obs/request-log.ts`) for the job log, the pattern of `withUser()`
  (`current_user = session_user`, error translation), the policy `to app_definer` approach of `app.rate_limits`, the invariants
  (`db/tests/invariants.sql`), the function catalog (`db/tests/functions.sql`), `check-policies` and `check:secdef`.
- **States per screen:** n/a — no screen.
- **All visible text verbatim:** n/a — no UI text; log lines are not UI.
- **Focus order and keyboard:** n/a — no screen.

## Acceptance criteria

### Part A — retention catalog

- **jobs/AC-1** — `app.retention` has RLS enabled and forced, the columns and CHECKs from part A, only `select` for `app_definer` and
  policy `retention_definer_select`; `app_authenticated`, `api_user` and `auth_service` have no right (`has_table_privilege` false). Test: `db/tests/retention.sql`
- **jobs/AC-2** — `retention_definer_select: …` — as `app_definer` all rows are visible; as `app_authenticated` `select` fails with 42501. Test: `db/tests/retention.sql`
- **jobs/AC-3** — The catalog contains exactly the rows from the table in part A, with that `time_column`, `keep` and `purger`. Test: `db/tests/retention.sql`
- **jobs/AC-4** — Invariant rule 1: a new table in `app` without a row is caught; rule 2: a row for a deleted table;
  rule 3: `purger = 'auth'` on a table in `app`; rule 4: `purger = 'app'` with a `time_column` of type `date`, and a table with a
  permissive delete policy `to app_definer` without `app.retention_cutoff` and without a restrictive policy; rule 5: `app.audit_log` with
  `keep = '11 months'` (each in a rolled-back transaction). Test: `db/tests/invariants.sql`
- **jobs/AC-5** — `app.retention_cutoff('app.audit_log')` = `now() - 1 year`; for `public.user_roles` `-infinity`; for a table without a row 22023. Test: `db/tests/retention.sql`
- **jobs/AC-6** — `audit_log_definer_delete: …` — as `app_definer` `delete` deletes a row with `at` older than 1 year; a row from
  today stays: `delete` as `app_definer` and as `app_migrator` (member of `app_definer`, under FORCE RLS) affects 0 rows. Test: `db/tests/audit_log.sql`
- **jobs/AC-7** — `audit_log_delete_expired_only`: in a rolled-back transaction, after `alter table app.audit_log no force row level security`
  as owner (`app_migrator`), a `delete` of a row from today fails with 42501 (trigger) and it succeeds for a row of 366 days.
  `update` and `truncate` still fail for every role (audit/AC-10 stays green); the audit invariant requires exactly four policies and catches
  a fifth, and catches a `delete` grant to a role other than `app_definer`. Test: `db/tests/audit_log.sql`, `db/tests/invariants.sql`
- **jobs/AC-8** — `rate_limits_definer_delete_expired: …` — as `app_definer` `delete` deletes a row with `window_start` of 61 s ago
  and leaves a row of 30 s ago; `app.consume_rate_limit` works unchanged (rate-limit tests green). Test: `db/tests/rate_limits.sql`
- **jobs/AC-9** — Integration: in `app.retention` `keep` of `app.rate_limits` equals `RATE_LIMIT_WINDOW_SECONDS`, that of
  `better_auth.session` equals `SESSION_ABSOLUTE_SECONDS`, and that of `better_auth.verification` is `interval '0'` with `time_column` `expiresAt`
  (`extract(epoch from keep)` compared with the constants). The row for `"rateLimit"` is tested by AC-35 (part D). Test: `test/data-path/retention-limits.int.test.ts`
- **jobs/AC-10** — `pnpm new:resource` creates a migration with the row from part A in `app.retention`; the generated migration passes the
  invariant (generator test, `test/rails/new-resource.test.ts`); `pnpm check:snapshot` green. Test: `test/rails/new-resource.test.ts`

### Part B — role `app_jobs`

- **jobs/AC-11** — Role `app_jobs` exists locally and in the runner: `login`, `noinherit`, no superuser, `createrole`, `createdb` or
  `bypassrls`, member of no role; `statement_timeout = 5s` and `idle_in_transaction_session_timeout = 10s`. Test: `db/tests/app_jobs.sql`
- **jobs/AC-12** — `app_jobs` has `connect` and `usage` on `app`, no table or column right at all in `public`, `app` and `better_auth`, and
  no `usage` on `better_auth`; the invariant catches a deliberate `grant select on app.audit_log to app_jobs`. Test: `db/tests/app_jobs.sql`
- **jobs/AC-13** — Function catalog: a function of class `job` that `app_jobs` may not execute, a `job` function that
  `app_authenticated` may execute, and a `client` or `auth` function that `app_jobs` may execute are each caught. Test: `db/tests/functions.sql`
- **jobs/AC-14** — As `app_jobs`, `select app.current_user_id()`, `select app.assign_role(…)` and `select * from app.audit_log` fail with
  42501. Test: `db/tests/app_jobs.sql`
- **jobs/AC-15** — Env: without `JOBS_DATABASE_URL` (or empty) `env()` refuses with a message for that variable; a non-postgres URL
  fails. Test: `src/core/api/env-jobs.test.ts`
- **jobs/AC-16** — Env, outside `local`/`test`: `JOBS_DATABASE_URL` with password `app_jobs`, empty or equal to the user name fails
  (`DEMO_DB_PASSWORDS`, one test per rule); with `APP_ENV=local` the demo value succeeds. Test: `src/core/api/env-jobs.test.ts`
- **jobs/AC-17** — `scripts/check-image.sh` (sidecar: the pinned image from the `FROM` line of `db/docker/Dockerfile`, pull with a timeout
  as for Playwright, its own non-internal bridge, `POSTGRES_USER=app_jobs` with a random password): with an unreachable `JOBS_DATABASE_URL` the image stops at startup with an exit code ≠ 0
  (startup check, AC-44); with `JOBS_DATABASE_URL` pointing to its own Postgres container (role `app_jobs`) it starts and readiness gives 503
  without the API database (existing behavior), and the other checks of the script still apply. Test: `test/scripts/check-image-inputs.test.ts`
- **jobs/AC-18** — `docs/operations/rollen.md` exists and names every role from `db/init/01-roles.sql` with the same attributes and
  timeouts. Test: `test/docs/roles-runbook.test.ts`

### Part C — runner

- **jobs/AC-19** — `withJob` runs `work` in one transaction as `app_jobs` (`current_user` and `session_user` = `app_jobs`) and commits.
  Test: `test/jobs/with-job.int.test.ts`
- **jobs/AC-20** — Try variant: two concurrent `withJob` calls with the same job: exactly one runs `work`, the other gets
  `{ ran: false }` without waiting (race test with two connections); with different job numbers both run. Test: `test/jobs/with-job.int.test.ts`
- **jobs/AC-21** — Waiting variant (`{ wait: true }`): while another transaction holds the lock of the same job, the call waits and
  runs `work` as soon as that one commits (`{ ran: true }`); if the other holds the lock longer than the `statement_timeout`, the call fails
  (57014) and nothing is committed. Test: `test/jobs/with-job.int.test.ts`
- **jobs/AC-22** — The lock is the two-key form and does not collide with `hashtext('public.user_roles:last_admin')`: a `withJob` proceeds
  while another transaction holds the last-admin lock. Test: `test/jobs/with-job.int.test.ts`
- **jobs/AC-23** — An error in `work` rolls the transaction back and releases the lock; the next `withJob` of the same job runs.
  Test: `test/jobs/with-job.int.test.ts`
- **jobs/AC-24** — `startJobs` with a duplicate job number, a core job with number ≥ 100, an app job with number < 100 or > 2³¹−1, or
  a non-integer number throws at startup.
  Test: `src/core/api/jobs/runner.test.ts`
- **jobs/AC-25** — A job that takes longer than the interval does not start again in the same process before it is done; the first round
  starts directly after `startJobs`. Test: `src/core/api/jobs/runner.test.ts`
- **jobs/AC-26** — A job that throws is logged with job name and outcome without the database error message or address, and the next
  round runs; the process does not stop (no unhandled rejection). Test: `src/core/api/jobs/runner.test.ts`
- **jobs/AC-27** — Stopping: with a batch running, that batch commits (the effect is visible after the stop), no new round
  and no new batch starts (`drainBatches` stops on the signal: `stoppedBy: 'stopped'`), and only after that are the pools closed; a `withUser` or `withJob` after the stop fails. Test: `test/jobs/shutdown.int.test.ts`
- **jobs/AC-28** — `runJobsOnce()` runs every registered job exactly one round and waits until all are done.
  Test: `src/core/api/jobs/runner.test.ts`
- **jobs/AC-29** — A fixture app registers its own job without changing `src/core`; it runs via `startJobs` and `runJobsOnce`,
  and via the field `jobs` of `ServerConfig` in `composeServer`. Test: `src/core/api/server/compose-jobs.test.ts`
- **jobs/AC-44** — Startup check (ADR 0049 point 3): `checkJobsDatabase()` succeeds with `JOBS_DATABASE_URL`, and fails on a refused
  login (password with one character added) and on a URL with the credentials of `api_user` (`session_user` ≠ `app_jobs`). `composeServer`
  calls it before `startServer`: if it fails, the server does not start and `start()` returns the error; readiness stays one ping as
  `api_user`. Test: `test/jobs/startup-check.int.test.ts`, `src/core/api/server/compose-jobs.test.ts`
- **jobs/AC-45** — Withdrawn by ADR 0049 (point 3, owner decision 2026-11-11: readiness does not depend on the jobs connection). Was:
  `pingAll` and a second readiness ping as `app_jobs`.
- **jobs/AC-46** — One deadline (`shutdownTimeoutMs` T, in the test at least 200 ms): if a request is held until after the deadline and
  closing the resources hangs, `stop()` fails with `resources not closed within T ms` within T + 100 ms after `stop()`, not
  after 2T. If the request is released at T/2 and closing hangs, `stop()` also fails within T + 100 ms, not after 1.5T. A request that
  runs until after the deadline while closing succeeds: `onStopped` is called once and `stop()` succeeds.
  Test: `src/core/api/http/serve-deadline.test.ts`
- **jobs/AC-47** — `onStopping` starts on `stop()`, while a request is still running; `onStopped` starts only when the drain and `onStopping`
  have both finished (an `onStopping` that fails early still makes `onStopped` wait for the drain). If `onStopping` fails, `onStopped`
  still runs and `stop()` returns the error of `onStopping`. An `onStopping` that never ends: `stop()` has
  finished within T + 100 ms with the deadline error and `onStopped` has been called once. A second `stop()` does not call `onStopping` and `onStopped`
  again and does not move the deadline. Without `onStopping`, `onStopped` starts after the drain, as before.
  Test: `src/core/api/http/serve-deadline.test.ts`
- **jobs/AC-48** — `composeServer` passes `jobs.stop()` as `onStopping` and the closing of `closeDatabase()` and `auth.closePool()` as
  `onStopped` to `startServer`; `onStopped` does not call `jobs.stop()`, and the pools close only after `jobs.stop()` has
  finished. Test: `src/core/api/server/compose-jobs.test.ts`

### Part D — purging

- **jobs/AC-30** — `app.retention_targets()` as `app_jobs` returns exactly the tables with `purger = 'app'` and `keep` not null,
  sorted by name (now `app.audit_log`, `app.one_time_use`, `app.rate_limits`; `app.one_time_use` came after part A); not executable for `app_authenticated`, `api_user` and `auth_service` (42501); catalog: class
  `job`. Test: `db/tests/purge_expired.sql`
- **jobs/AC-31** — `app.purge_expired('app.audit_log', n)` as `app_jobs` deletes only rows older than 1 year, at most `n` per call,
  and returns the count; rows 364 days old stay. Test: `db/tests/purge_expired.sql`
- **jobs/AC-32** — `app.purge_expired` refuses with 22023: a table without a row in `app.retention`, `better_auth.session` (`purger = 'auth'`),
  a partitioned table, `p_batch` 0 and 1001; for `public.user_roles` (`keep` null) it returns 0 and deletes nothing. Test: `db/tests/purge_expired.sql`
- **jobs/AC-33** — `app.purge_expired` is not executable for `app_authenticated`, `api_user` and `auth_service` (42501); catalog: class
  `job`. Test: `db/tests/purge_expired.sql`
- **jobs/AC-34** — `purgeExpired()` deletes a session with `expiresAt` in the past, and a session with `createdAt` 7 days and 1 minute
  ago and `expiresAt` in the future; a session of 6 days with `expiresAt` in the future stays (roadmap ST-03, **Done when**);
  verifications with `expiresAt` in the past disappear and a valid verification (invitation link) stays. Test: `test/jobs/purge-auth.int.test.ts`
- **jobs/AC-35** — `purgeExpired()` deletes `"rateLimit"` rows with `lastRequest` of 61 s ago and leaves a row of 59 s ago;
  the row in `app.retention` for `"rateLimit"` has `keep` equal to `AUTH_RATE_LIMIT_KEEP_SECONDS` (60). Test: `test/jobs/purge-auth.int.test.ts`
- **jobs/AC-36** — Better Auth uses `AUTH_RATE_LIMIT_WINDOW_SECONDS` as `rateLimit.window`; the installed `better-auth` is exactly
  `1.7.31` (the version for which 60 s is the longest window; the windows are equal to those of 1.7.7); and four anonymous requests on `/api/auth/forget-password/x` within 60 s give
  `429` on the fourth, also with a `purgeExpired()` between the third and the fourth. Test: `src/core/api/auth/purge.test.ts`, `test/jobs/purge-auth.int.test.ts`
- **jobs/AC-37** — `purgeExpired()` works in batches of 1000: with 1001 expired sessions there are no expired sessions left after one call
  and the report counts 1001 (two batches; the unit tests the batch behavior itself); with `MAX_PURGE_BATCHES_PER_ROUND` × 1000 + 1 expired rows one round stops after 100 batches (unit with fake batches).
  Test: `test/jobs/purge-auth.int.test.ts`, `src/core/api/jobs/drain.test.ts`
- **jobs/AC-38** — Two concurrent `purgeExpired()` calls: per batch one runs, and a call that finds the lock held leaves that
  table to the next round (part D); together with a next call that gets the lock they delete every expired row exactly once and no valid row. Test: `test/jobs/purge-auth.int.test.ts`
- **jobs/AC-39** — The job `core.purge` gets its tables from `app.retention_targets()`; after one round there are in `app.audit_log`,
  `app.one_time_use` and `app.rate_limits` no rows older than their retention period, and a table that a fixture adds to `app.retention` is purged too.
  Test: `test/jobs/purge.int.test.ts`
- **jobs/AC-40** — `MAX_PURGE_BATCH` in `limits.ts` equals the bound in `app.purge_expired`: an integration test calls the function as
  `app_jobs` with `MAX_PURGE_BATCH` (succeeds) and `MAX_PURGE_BATCH + 1` (22023). Test: `test/jobs/purge.int.test.ts`
- **jobs/AC-41** — `keep` of `better_auth."rateLimit"` in `app.retention` equals `AUTH_RATE_LIMIT_KEEP_SECONDS` (integration), and the
  rows from AC-9 stay green. Test: `test/data-path/retention-limits.int.test.ts`
- **jobs/AC-42** — `pnpm check:secdef` and `pnpm check:snapshot` green; the two new functions are in the function catalog as `job`; part D
  adds no policy. Test: `db/tests/functions.sql`
- **jobs/AC-43** — If another transaction holds the lock of `core.purge`, `core.purge` gets `{ ran: false }` for that table, skips
  it without error or error log and continues with the next table; the next round still purges the skipped table.
  Test: `test/jobs/purge.int.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Two API instances, the same job | one per batch; the other skips (`{ ran: false }`) | — |
| `core.purge` fails on one table (22023, 57014, 42501) | the other tables continue in the same round; then the job throws the first error and the runner logs it | — |
| `core.purge` gets `{ ran: false }` for a table | skip that table, continue with the next; next round again; no error (AC-43) | — |
| Anonymous request on `/api/auth/forget-password*` or `/api/auth/email-otp/*` | row in `"rateLimit"` with a 60 s window; purged only after 60 s | — |
| Waiting variant and the lock stays taken | waits until the `statement_timeout` (5 s), then error and rollback; logged | — |
| Process crashes in the middle of a batch | transaction rolls back, lock expires with the connection; next round does it again (idempotent) | — |
| Database unreachable | job fails, logged; next round again; readiness gives 503 (ADR 0049) | — |
| Only `app_jobs` cannot connect at startup (wrong `JOBS_DATABASE_URL`, password not rotated) | startup check fails, the server does not start, the process stops (AC-44, ADR 0049 point 3) | — |
| Only `app_jobs` cannot connect later (outage, connection limit of the role) | job fails, logged per round; readiness stays 200 (ADR 0049 point 3); next round again | — |
| `JOBS_DATABASE_URL` with the credentials of another role | startup check fails on `session_user`, the process stops; `withJob` also refuses on the role check (AC-19, AC-44) | — |
| SIGTERM during a batch | runner finishes the batch and starts nothing new, at the same time as running requests finish; then pools closed; all together at most `SHUTDOWN_TIMEOUT_MS`, then aborted (rollback) (AC-46, AC-47) | — |
| Migration adds a table without a row in `app.retention` | `pnpm test:db` fails on the invariant | — |
| App shortens the retention period of the audit log below 1 year | invariant rule 5 fails; requires review by the owner | — |
| Row in `app.retention` for a table that later disappears | invariant rule 2 fails until the row is gone | — |
| `app.purge_expired` on a table with `keep` null | 0, nothing deleted | — |
| `app_migrator` or `app_definer` deletes an audit row within the retention period | 0 rows (policy under FORCE RLS); without FORCE (owner) the trigger refuses with 42501 | — |
| Owner turns off FORCE RLS and the trigger | possible as owner (as in ADR 0051 point 5); the invariant (`pnpm test:db`) fails for every migration that leaves it behind | — |
| Session older than 7 days that is still in use | `getSession()` already refuses it (ADR 0041); purging deletes it | — |
| `statement_timeout` during a batch of 1000 | batch rolls back, logged; next round again | — |
| More expired rows than 100 × 1000 | the rest follows in the next round | — |
| Existing local database without role `app_jobs` | migration `…_app_jobs.sql` fails; recreate the volume or create the role by hand (note "Bij een update") | — |
| Host that scales to zero | runner does not run; adapter in `deploy/<host>/` calls `runJobsOnce()` (outside this spec) | — |

## Also affects

Protected paths (framework §10; owner approval needed, label `gate-wijziging` with approval from an approver):

- **Part A:** `db/tests/invariants.sql` (new invariant; audit allowlists for policies `:139`/`:142`, grants `:151`–`:152` with
  `('app_definer', 'DELETE')` and triggers `:163`; `plan()` changes), `db/tests/audit_log.sql` (the assert on `audit_log_no_delete`, `:180`,
  changes along: existing test, with the reason in the PR), `db/tests/functions.sql` (`app.retention_cutoff(regclass)` and
  `app.audit_log_guard_delete()`, both `intern`), new `db/tests/retention.sql`, `db/tests/rate_limits.sql` (new policy assert);
  `scripts/kit/templates/migration.sql.tmpl` and `test/rails/new-resource.test.ts`; `docs/framework.md` §6 (bullet retention catalog; "append-only"
  in the bullet audit log, `:215`, becomes "append-only, behalve verwijderen na de termijn") and `.claude/rules/database.md:43` (same).
- **Part B:** `db/init/01-roles.sql`; `.env.example`; `db/test.env`; `compose.yaml`; `scripts/check-image.sh`; `src/core/api/env.ts`
  (+ tests); `db/tests/functions.sql`, `db/tests/invariants.sql`, `db/tests/role_attributes.sql`; `docs/framework.md` §6 (role list `:180`, timeouts `:184`,
  "Systeemjobs krijgen een aparte rol" `:176`, runbook `:182`, function catalog `:210`). Not protected: `docs/operations/rollen.md` (new),
  a changelog fragment in `docs/template-changelog.d/` with a note for an update: add `JOBS_DATABASE_URL` to your own `.env.local` (an existing
  checkout does not start otherwise), and create role `app_jobs` locally or recreate the database volume.
- **Amending ADR:** withdrawn (revision 2026-11-26): the deviations are in ADR 0049, 0050 and 0051.
- **Part C:** `src/core/api/db/{index,pool}.ts` and new `with-job.ts`, new `src/core/api/jobs/`; `src/core/shared/limits.ts`
  (`JOBS_INTERVAL_SECONDS`); `src/core/api/server.ts` and `src/core/api/server/compose.ts` (startup check, `startJobs`, stop order,
  field `jobs`); the lint rule `no-restricted-imports` (`eslint.config.js`) and the message of `db-alleen-via-index`
  (`.dependency-cruiser.mjs`) for the new exports; the export list of `src/core/api/db` in `AGENTS.md` (section
  Layers), `docs/framework.md` (R-LAYER-06) and `.claude/rules/database.md`. Readiness does not change (OV-C4).
- **Part D:** `src/core/api/auth/` (new `purge.ts`, `auth.ts`, `options.ts`), `src/core/shared/limits.ts` (`MAX_PURGE_BATCH`,
  `MAX_PURGE_BATCHES_PER_ROUND`, `AUTH_RATE_LIMIT_WINDOW_SECONDS`, `AUTH_RATE_LIMIT_KEEP_SECONDS`), `db/tests/functions.sql` (`app.purge_expired(regclass, integer)` and
  `app.retention_targets()`, both `job`), new `db/tests/purge_expired.sql`.
- **One stop deadline (AC-46 to AC-48, review 2026-12-01):** `src/core/api/http/serve.ts` (`onStopping` in `ServeOptions`, one
  deadline, comment on `shutdownTimeoutMs` and `onStopped`), `src/core/api/server/compose.ts` (`onStopping`, comment at the
  start), `src/core/api/env.ts` (comment on `SHUTDOWN_TIMEOUT_MS`: for the whole stop), new
  `src/core/api/http/serve-deadline.test.ts`, the two rewritten tests in `src/core/api/server/compose-jobs.test.ts` (test plan), the
  comment with the options of `startServer` in `src/core/api/server/compose.test.ts`. Not protected, but included:
  `docs/operations/achtergrondtaken.md` (SIGTERM: at the same time as the drain, one deadline), `docs/operations/mail-outbox.md` (the
  closing falls within the same deadline; a hanging send rolls back), and a changelog fragment (`ServeOptions` gets an
  optional field; behavior: at most once `SHUTDOWN_TIMEOUT_MS` instead of twice).

Not protected, but included: `db/schema.snapshot.sql` and `src/api/db/schema.ts` (generated, `pnpm db:generate`), `db/ids.json` if
a new column requires it, `CHANGELOG.md`, `docs/roadmap.md` ST-03/ST-05 (state per part; checkmark only with approval),
`docs/specs/rate-limit.md:40` (purging is now decided).

## Out of scope

- Mail outbox, `app.enqueue_mail` and the worker: spec [mail-outbox](mail-outbox.md) (ADR 0020 step 9).
- FK invariant (step 10), export (step 11), deletion (step 12) and the privacy template (step 13): ADR 0051, own specs.
- An adapter in `deploy/<host>/` and the exception in framework §3 (ADR 0050 point 7): with the provider ADR of an app.
- Rows for the client errors table: come with that table (ADR 0051 point 14).
- Indexes on `better_auth` for purging (OV-D2): only after measurement.
- A screen or metric for jobs (ST-10).

## Open questions

**Owner decision 2026-11-11 on OV-C4:** readiness does not depend on the jobs connection; chosen are (b) and (c) as OV-C4
describes them below: one connection as `app_jobs` before `startServer` (if it fails, the process stops) and a log line per failed
round (ADR 0049 point 3). With that jobs/AC-45 and the deviation from ADR 0018 are withdrawn, and jobs/AC-44 applies only to the startup check.
The revision of 2026-11-26 has converted the body, the ACs, the edge cases, "Also affects" and the test plan accordingly.

**Revision 2026-11-26 (main session, under the owner's mandate of 2026-11-26 "jij maakt de keuzes"; for assessment at the
merge):** paths and line numbers updated to today's code (`runServer`/`composeServer` in `src/core/api/server.ts` and
`src/core/api/server/compose.ts` instead of `src/api/server.ts`); the amending ADR is withdrawn (ADR 0049–0051 contain the deviations);
B, C and D in one PR; the startup check is called `checkJobsDatabase()` and is in the export list; `scripts/check-image.sh` gets its own
Postgres container for `app_jobs` (otherwise the image stops because of the startup check); a successful round logs nothing; every AC names its test.
The choices and their alternatives are in the build PR under "Besluiten zonder eigenaar".

**Spec change 2026-10-19 after Codex review on #209:** the readiness with the jobs connection (part C, OV-C4, jobs/AC-44 and AC-45, the deviation
from ADR 0018 and two edge cases) is an adjustment by the architect/main session for assessment by the owner with the merge; no
owner decision, except that the owner asked to take up the Codex reviews. For OV-C4, (a) applies at merge; the owner can choose (b)
or (c) in the PR, then AC-45 and the deviation from ADR 0018 are withdrawn.

- **OV-C4 — Readiness and the jobs connection (decided on 2026-11-11: (b) and (c), see above).** Codex review on #209: `src/api/server.ts:41` gives only
  `pingDatabase` (pool of `DATABASE_URL`) to readiness; the pool of `withJob` is lazy, so on an error that affects only `app_jobs`
  readiness stays 200 and inviting keeps succeeding while every mail stays stuck. (a) `pingDatabase()` also checks `app_jobs` (proposal in
  part C): an instance without a working jobs connection gets no traffic, but an outage that affects only `app_jobs` then takes **all**
  instances out of rotation, also for routes that need no job; (b) a separate check at startup (one connection as `app_jobs`
  before `startServer`; fails → process stops): catches wrong credentials at rollout, not a later outage; (c) only a log line per
  failed round (existing, AC-26) and alerting (ST-10). Proposal: (a); if the owner chooses (b) or (c), AC-45 and the deviation
  from ADR 0018 are withdrawn, and AC-44 remains only for the startup check (b).

**Owner decision, 2026-10-19 (in the session, origin: instruction "neem aanbevelingen over"):** all questions below have been answered
with the recommendation or, where a question names only a proposal (OV-C3), with that proposal. The alternatives remain as the origin
of the choice. This decision gives no approval for the protected paths from "Also affects"; that follows separately. The chosen values are in the body.

- **OV-A1 — Retention period of `app.rate_limits`.** A row is meaningless after `RATE_LIMIT_WINDOW_SECONDS` (60 s): the next request starts
  afresh anyway (`db/schema.snapshot.sql:162`). Options: (a) `keep` = the window; (b) a longer period (e.g. 1 day); (c) `keep` null,
  no purging (grows to users × categories). Recommendation: (a), with an equality test against `limits.ts`.
- **OV-A2 — Delete policy on `app.rate_limits`.** `rate_limits_definer_all` (`using (true)`, for all commands) makes a
  retention-period policy pointless, because permissive policies add up. (a) an `as restrictive` policy `rate_limits_definer_delete_expired` for delete
  with the retention period added; (b) split `rate_limits_definer_all` into select/insert/update and a separate delete policy. Recommendation: (a); no
  change to what `app.consume_rate_limit` needs. Invariant rule 4 then also counts a restrictive policy.
- **OV-A3 — Which `better_auth` tables in the catalog.** ADR 0022 names `session`, `verification` and `rateLimit`. Also `user`, `account`
  and `twoFactor` with `keep` null (one registry for all personal data)? And `"rateLimit"."lastRequest"` is `bigint` (epoch ms,
  `db/schema.snapshot.sql:462`), not `timestamptz`: rule 4 of the invariant therefore applies only to `purger = 'app'`. Recommendation: all six, and the
  type check only for `app`.
- **OV-A4 — Retention period of `better_auth."rateLimit"`.** ADR 0020 point 2 says "ouder dan het langste rate-limit-venster, uit `limits.ts`", but that
  window is not in `limits.ts`: Better Auth 1.7.7 uses its default (`rateLimit.window` 10 s,
  `better-auth/dist/context/create-context.mjs:173`) plus its own rules per path. Moreover, Better Auth 1.7.7 itself purges rows older than
  the longest window seen (`better-auth/dist/api/rate-limiter/index.mjs:174`), but only when there is traffic. Options: (a) a constant
  `AUTH_RATE_LIMIT_WINDOW_SECONDS` in `limits.ts`, explicitly as `rateLimit.window` in `src/core/api/auth/options.ts:171`, and `purgeExpired()`
  purges after the longest window that Better Auth uses (test on the configured rules); (b) do not purge `"rateLimit"` (Better Auth
  does it) and only a row with a reason. Recommendation: (a); the ADR text "wordt nooit kleiner" (context) no longer holds for 1.7.7.
- **OV-A5 — Row in the generator template.** Which `keep` and `reason` does a new resource get? Recommendation: `keep` null, `purger` `app`,
  reason "verdwijnt met het account (owner_id, on delete cascade)"; an app changes that with its own migration.
- **OV-A6 — How `app_jobs` knows which tables it must purge.** ADR 0022 point 5 says "alleen `app_definer` en `app_jobs` lezen"
  `app.retention`; ADR 0020 point 4 gives `app_jobs` only `execute` on functions of class `job`. (a) a function
  `app.retention_targets() returns setof regclass` (class `job`: tables with `purger = 'app'` and `keep` not null); (b) `select` on
  `app.retention` to `app_jobs` with a policy. Recommendation: (a), because `app_jobs` then keeps no table right at all; ADR 0022 point 5 then gets a
  correction (procedure "Correcting an accepted ADR", `docs/operations/maintaining-skills.md`).
- **OV-B1 — `JOBS_DATABASE_URL` mandatory or optional.** Mandatory (like `DATABASE_URL`; no startup without it) or optional (without it no
  runner runs). Recommendation: mandatory; otherwise an API without purging and without mail goes unnoticed.
- **OV-B2 — Scope of the runbook.** Framework §6 (`:182`) refers to "het runbook" for the roles per environment, but it does not exist.
  Only `app_jobs`, or all roles from `db/init/01-roles.sql`? Recommendation: all roles.
- **OV-B3 — Timeouts of `app_jobs`.** Recommendation: equal to `api_user` (`statement_timeout = '5s'`, `idle_in_transaction_session_timeout = '10s'`).
- **OV-C1 — Interval.** ADR 0020 says "bijv. elke minuut". A fixed value in `limits.ts`, or per job? Does the first round run directly after
  startup or after one interval? Recommendation: `JOBS_INTERVAL_SECONDS = 60` as the default per job (the mail job chooses its own
  value in the spec mail-outbox), first round directly after startup.
- **OV-C2 — Lock namespace and job numbers.** Which fixed `int4` for `<namespace>`, and which range for core and app? Recommendation: one
  constant in `src/core/api/jobs/`, numbers 1–99 for core and from 100 for the app (like ADR numbers, `facts.mjs`).
- **OV-C3 — Shape of `withJob`.** ADR 0020 names `withJob(name, work)`. Proposal: `withJob({ name, key }, work)` with result
  `{ ran: false } | { ran: true, value }`, so that skipping is visible without an exception. Agreed?
- **OV-D1 — Batch size.** ADR 0020 says "bijv. 1000". Recommendation: `MAX_PURGE_BATCH = 1000` and at most 100 batches per table per round, so that
  a round stays bounded.
- **OV-D2 — Indexes on `better_auth`.** `session."expiresAt"`/`"createdAt"`, `verification."expiresAt"` and `"rateLimit"."lastRequest"` have no
  index (`db/schema.snapshot.sql:654`–`:682`); purging then becomes a full scan per batch. A migration with these indexes in schema
  `better_auth` (outside the SQL of `scripts/auth-schema.mjs`), or measure first? Recommendation: measure first; only with the first app with volume.

## Test plan

Evidence matrix (tester writes red before the developer; for a migration one `pnpm test:db` run, ADR 0046 point 23).

| Evidence | Kind | Place | AC |
|---|---|---|---|
| table, grants, policy by name (`retention_definer_select: …`), rows, cutoff | pgTAP + `check-policies` | `db/tests/retention.sql` | AC-1 to AC-3, AC-5 |
| invariant retention catalog, every rule with a deliberate error | pgTAP | `db/tests/invariants.sql` | AC-4 |
| `audit_log_definer_delete: …` (0 rows within the retention period, also as `app_migrator`), row trigger without FORCE in a rolled-back transaction, update/truncate closed, allowlists | pgTAP | `db/tests/audit_log.sql`, `db/tests/invariants.sql` | AC-6, AC-7 |
| `rate_limits_definer_delete_expired: …` | pgTAP | `db/tests/rate_limits.sql` | AC-8 |
| `app.retention` equal to `limits.ts` | integration | `test/data-path/retention-limits.int.test.ts` | AC-9, AC-35, AC-41 |
| generator creates row | unit | `test/rails/new-resource.test.ts` | AC-10 |
| role attributes, rights, `better_auth` closed, forbidden rights, deliberate grant | pgTAP | `db/tests/app_jobs.sql`, `db/tests/invariants.sql` | AC-11, AC-12 |
| class `job` in the catalog, with deliberate errors | pgTAP | `db/tests/functions.sql` | AC-13, AC-42 |
| `app_jobs` refused on client functions and tables | pgTAP | `db/tests/app_jobs.sql` | AC-14 |
| env schema `JOBS_DATABASE_URL` and demo password | unit | `src/core/api/env-jobs.test.ts` | AC-15, AC-16 |
| image stops without jobs connection, starts with its own Postgres | unit (docker stub) + CI job `image` | `test/scripts/check-image-inputs.test.ts`, `scripts/check-image.sh` | AC-17 |
| runbook names every role with attributes and timeouts | unit | `test/docs/roles-runbook.test.ts` | AC-18 |
| `withJob`: role, commit, try race, waiting variant with timeout, no collision with hashtext lock, rollback | integration (two connections) | `test/jobs/with-job.int.test.ts` | AC-19 to AC-23 |
| registry, number range, no overlap, error logged, `runJobsOnce` | unit (fake `withJob`, fake timers) | `src/core/api/jobs/runner.test.ts` | AC-24 to AC-26, AC-28 |
| fixture app with its own job; startup check before `startServer` | unit | `src/core/api/server/compose-jobs.test.ts` | AC-29, AC-44 |
| stop order with a running batch | integration | `test/jobs/shutdown.int.test.ts` | AC-27 |
| one stop deadline: hanging request, hanging close, hanging or failing `onStopping`, second `stop()` (real port, T ≥ 200 ms) | unit | `src/core/api/http/serve-deadline.test.ts` | AC-46, AC-47 |
| `jobs.stop()` in `onStopping`, pools in `onStopped`, order; the existing tests "jobs/AC-44: onStopped wacht eerst op de lopende taak (jobs.stop) en sluit dan pas de pools" and "jobs/AC-44: na onStopped start er geen nieuwe ronde meer" are rewritten to `onStopping` (behavior changes because of AC-48, R-TEST-02) | unit | `src/core/api/server/compose-jobs.test.ts` | AC-48 |
| `checkJobsDatabase()`: succeeds as `app_jobs`, fails on a refused login and on another role | integration | `test/jobs/startup-check.int.test.ts` | AC-44 |
| `app.retention_targets`, `app.purge_expired`: retention period, batch, refusals, rights | pgTAP | `db/tests/purge_expired.sql` | AC-30 to AC-33 |
| `MAX_PURGE_BATCH` equal to the bound; job `core.purge` via `app.retention_targets()`, skipping on `{ ran: false }` | integration | `test/jobs/purge.int.test.ts` | AC-39, AC-40, AC-43 |
| `purgeExpired()`: sessions (both rules), verifications, rateLimit, 1001 rows in two batches, race, held lock, 60 s rule after purging | integration | `test/jobs/purge-auth.int.test.ts` | AC-34 to AC-38 |
| round stops after `MAX_PURGE_BATCHES_PER_ROUND` batches | unit (fake batches) | `src/core/api/jobs/drain.test.ts` | AC-37 (unit part) |
| `rateLimit.window`, version pin `better-auth` 1.7.31 | unit | `src/core/api/auth/purge.test.ts` | AC-36 |
| `keep` of `"rateLimit"` equal to `AUTH_RATE_LIMIT_KEEP_SECONDS` | integration | `test/data-path/retention-limits.int.test.ts` | AC-41 |
| secdef, snapshot, policies | `pnpm check:secdef`, `pnpm check:snapshot`, `pnpm test:db` | — | AC-42 |

Gates per part: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm ratchet`, `pnpm test:unit`, `pnpm check:migrations` (A, B, D),
`pnpm check:secdef` (A, D), `pnpm test:db` and `pnpm check:snapshot` (all parts), `pnpm ui:check` (C: the server starts with the runner), CI
job `image` (B, C: `scripts/check-image.sh`).
