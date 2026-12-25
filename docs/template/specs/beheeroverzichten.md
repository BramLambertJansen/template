---
status: approved # voorstel | goedgekeurd | vervallen — architect of hoofdsessie zet de status in het voorstel, de merge door de eigenaar is het besluit (ADR 0046); gebouwd volgt uit de AC-dekking (ADR 0104)
namespace: beheer
model: opus
modelreden: new security definer functions and views of app_definer (ADR 0046 point 18), a change to the runner in src/core/api/jobs (concurrency across instances, advisory lock) and new permissions for an admin role
---

# Admin overviews: audit log, job runs and mail outbox

Elaboration of [ADR 0115](../adr/0115-beheeroverzichten-in-de-template.md) (leading), with [ADR 0050](../adr/0050-achtergrondtaken-en-mail-outbox.md)
points 1, 2, 4 and 5 and [ADR 0051](../adr/0051-audit-log-en-avg.md) points 1, 5, 7 and 14; roadmap ST-22. Risk work (roles, RLS, definer functions):
separate tester (R-WORK-04). Aligned with `main` of 2026-11-30 (`4aef5f5`).

## Goal

An admin with MFA sees in the admin area what has been recorded (audit log), which background jobs ran or failed and which mails
are in the queue, sent or failed, and can restart a stuck job or mail, without seeing an address, link, token,
SMTP text or payload.

## Part PRs

| Part | Content | Waits for | ACs |
|---|---|---|---|
| **A — audit log** | view `app.audit_entries`, index, permission `audit-log:read`, contract and route `GET /api/audit-log`, screen `/admin/audit` | — | AC-1 through AC-10, AC-47 |
| **B — job runs** | table `app.job_runs` with a row in `app.retention`, functions of class `job` and `client`, recording and requests in the runner, view `app.job_run_entries`, permissions `job-runs:read` and `job-runs:retry`, two routes, screen `/admin/taken` | — (independent of A) | AC-11 through AC-30 |
| **C — mail outbox** | view `app.mail_entries`, index, function `app.retry_mail`, permissions `mail-outbox:read` and `mail-outbox:retry`, two routes, screen `/admin/mail` | part B of spec [mail-outbox](mail-outbox.md) (worker and `CORE_JOB_KEYS.mail = 3`) | AC-31 through AC-46 |

Each part is its own PR with spec review up front (this spec), tester, developer and separate review (framework §8). Critical work (RLS,
roles, definer functions, `src/core/**`; part B also changes ADR 0051): every part PR states that and waits for the owner merge; in the
template no separate decision PR (R-WORK-05). Order according to
ADR 0115 point 7: A, B, C; A and B may run in parallel.

## Roles and who sees what

| Role | Audit log | Job runs | Mail outbox | Restart |
|---|---|---|---|---|
| `user` | `FORBIDDEN` | `FORBIDDEN` | `FORBIDDEN` | `FORBIDDEN` |
| admin without MFA | `MFA_REQUIRED` | `MFA_REQUIRED` | `MFA_REQUIRED` | `MFA_REQUIRED` |
| admin with MFA | all entries, with names | all runs | all rows, without `recipient` | job and mail (own permission per kind) |
| an app role with `beheer: true` | only if the app gives it the permission (`src/shared/permissions.ts`); the views require `app.is_mfa_admin()` | same | same | same |
| `app_definer` | owner of the views and functions; `select` on the source tables via policies `to app_definer` | same, plus `insert`/`update` on `app.job_runs` | same (existing grants, unchanged) | — |
| `app_jobs` | nothing | only `execute` on the new functions of class `job` | nothing new | — |
| `api_user`, `auth_service` | nothing | nothing | nothing | nothing |

Names (ADR 0051 point 7): the name comes from `better_auth."user"` at read time. An `actor_id` or target ID without a user shows
"Verwijderd account"; an entry without an actor (`actor_id` null: script or job) shows "Systeem". An email address appears nowhere.

## Data changes (with grants)

One migration per part, never change a committed one (R-DB-07); then `pnpm db:generate`. Every new function gets a line in
`db/tests/functies.sql` (class `client` or `job`); every new policy a pgTAP test by name.

### Part A — `…_audit_entries.sql`

- **Index** `audit_log_at_idx on app.audit_log (at, id)` for the newest/oldest sorting with a cursor; the existing indexes
  (`audit_log_actor_idx`, `audit_log_target_idx`, `db/schema.snapshot.sql:1398`, `:1405`) do not cover that order.
- **View `app.audit_entries`** (`security_barrier`, owner `app_definer`, shape of `app.accounts`, `db/schema.snapshot.sql:928`–`:962`):
  `id`, `at`, `actor_id`, `actor_name` (`u.name` via left join; null if `actor_id` is null or the user is gone), `actor_deleted`
  (`actor_id is not null and u.id is null`), `action`, `target_type`, `target_id`, `target_name` (only for `target_type = 'account'`,
  left join), `target_deleted`, `request_id`, `details`; `where (select app.is_mfa_admin())`. No `db_role` (internal) and no column
  with email.
- **Grants:** `select` on the view to `app_authenticated`. The view reads as `app_definer` via the existing policy
  `audit_log_definer_select` (`db/schema.snapshot.sql:1586`) and the existing allowlist of `app_definer` on `better_auth."user"`
  (`id`, `name`); if `name` falls outside that allowlist, the developer stops and asks (ADR 0014).
- **Existing policy `audit_log_select_admin`** (`to app_authenticated`, `db/schema.snapshot.sql:1593`) stays (decision OV-4).

### Part B — `…_job_runs.sql`

- **Table `app.job_runs`**, RLS enabled and forced:

  | Column | Type | Rule |
  |---|---|---|
  | `id` | `bigint generated always as identity` primary key | |
  | `job_name` | `text not null` | check `^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$` and `length <= 64` |
  | `started_at` | `timestamptz not null` | time of the runner at the start of the run |
  | `ended_at` | `timestamptz` | null = running (or hung) |
  | `outcome` | `text` | check in (`succeeded`, `skipped`, `failed`); null exactly when `ended_at` is null |
  | `processed` | `integer` | check `>= 0`; null if the job gives no count |
  | `batches_run`, `batches_skipped` | `integer not null default 0` | check `>= 0` |
  | `error_class` | `text` | check `^[A-Za-z][A-Za-z0-9_]{0,63}(:[0-9A-Z]{5})?$`; only for `outcome = 'failed'`; the runner normalizes beforehand (part B, runner) |
  | `stuck_after_seconds` | `integer not null` | check `between 60 and 86400` |
  | `requested` | `boolean not null default false` | the run started at the request of an admin |
  | `retry_requested_at`, `retry_taken_at` | `timestamptz` | `retry_taken_at` only if `retry_requested_at` is filled |

  Indexes: `job_runs_started_idx (started_at, id)`; `job_runs_retry_idx (job_name) where retry_requested_at is not null and retry_taken_at is null`.
- **Grants and policies** (`to app_definer`, no policy for `app_authenticated`, ADR 0115 point 2): `select`, `delete`, `insert` on the
  columns `job_name, started_at, processed, batches_run, batches_skipped, stuck_after_seconds, requested`, `update` on
  `ended_at, outcome, processed, batches_run, batches_skipped, error_class, retry_requested_at, retry_taken_at`. Policies
  `job_runs_definer_select`, `job_runs_definer_insert`, `job_runs_definer_update` (`using (true) with check (true)`) and
  `job_runs_definer_delete` with `using (started_at < (select app.retention_cutoff('app.job_runs')))` (ADR 0051 point 14).
- **Retention catalog:** `insert into app.retention values ('app.job_runs', 'started_at', interval '30 days', 'app', 'Taakrondes voor het beheeroverzicht (ADR 0115)')`
  (decision OV-2). `app.purge_expired` then cleans it up without a code change.
- **Functions of class `job`** (security definer, `set search_path = ''`, owner `app_definer`, `execute` only to `app_jobs`; R-DB-09):
  - `app.start_job_run(p_job_name text, p_started_at timestamptz, p_stuck_after_seconds integer, p_requested boolean) returns bigint`.
    No job key in the table: nothing reads it (requests go by name, the view does not show it).
  - `app.finish_job_run(p_id bigint, p_outcome text, p_processed integer, p_batches_run integer, p_batches_skipped integer, p_error_class text) returns void`:
    only sets a row with `ended_at is null`; otherwise nothing (no error).
  - `app.pending_job_retries() returns setof text`: the `job_name`s with an open request (`job_runs_retry_idx`).
  - `app.take_job_retry(p_job_name text) returns boolean`: sets `retry_taken_at = now()` on every open request row of that job; `true` if there
    was at least one.
- **Function of class `client`** `app.request_job_retry(p_id bigint) returns void` (security definer, `execute` to `app_authenticated`):
  1. no `app.is_mfa_admin()` → `raise exception 'FORBIDDEN' using errcode = '42501'`;
  2. `select … for update` on the row; no row → `raise exception 'NOT_FOUND'` (P0001);
  3. not restartable (see "Stuck") or already an open request on this row → `raise exception 'NOT_RETRYABLE'` (P0001);
  4. `retry_requested_at = now()`;
  5. audit entry `core.job.retry`, target type `job_run`, `target_id` = `p_id`, `details` `{"job": <job_name>}` (decision OV-6).
  A second request for the same job via another row is allowed: the runner picks up all open requests of a job at once.
- **View `app.job_run_entries`** (`security_barrier`, owner `app_definer`): all columns, plus `state`
  (`running`, `succeeded`, `skipped`, `failed`, `stuck`) and `retryable` (boolean), `where (select app.is_mfa_admin())`; `select` to
  `app_authenticated`.

**Stuck** (decision OV-1): a run is `stuck` if `ended_at is null and started_at < now() - stuck_after_seconds * interval '1 second'`.
Restartable = (`outcome = 'failed'` or `stuck`) and `retry_requested_at is null`. A run with `succeeded` or `skipped` or that is still
running within its threshold is not restartable (ADR 0115 point 5). An old `failed` run stays restartable, even if a later
run of the same job succeeded: deliberately, because an extra run of a job is harmless (the job is idempotent per batch, ADR 0050
point 1), unlike an extra mail.

**Branded IDs** (R-CODE-05, kit columns, so `scripts/db/kit-ids.json`): `app.job_runs.id`, `app.job_run_entries.id`, `app.audit_entries.id` and `app.mail_entries.id`
get `null` (a `bigint` sequence number, no brand of its own; `bigintId` guards the shape); `app.audit_entries.actor_id` and
`app.mail_entries.user_id` get `UserId`; `app.audit_entries.target_id` gets `null` (like `app.audit_log.target_id` there).

### Part B — runner (`src/core/api/jobs`, no migration)

- **`JobDefinition`** (`src/core/api/jobs/runner.ts:12`) gets `stuckAfterSeconds?: number` (default `JOB_RUN_STUCK_SECONDS = 900`,
  `src/core/shared/limits.ts`, next to `JOBS_INTERVAL_SECONDS` `:89`; `validateJobs` requires 60–86400) and `run` may return
  `Promise<void | { processed: number }>`. The core jobs return their count (purged rows; mail: sent mails).
  `validateJobs` also requires the name shape of `job_name` (at startup, not only in the database). That is a breaking change for an app job with a
  different name: `docs/operations/achtergrondtaken.md` and the note on the template update mention it (the core names `core.purge` and
  `core.purge_auth` fit).
- **Options of `startJobs`**: `retryPollSeconds` (default `JOB_RETRY_POLL_SECONDS`) and `recordAfterSeconds` (default
  `JOB_RUN_RECORD_AFTER_SECONDS`), so that integration tests use short times.
- **Job key** `CORE_JOB_KEYS.jobRuns = 4` (`src/core/api/jobs/lock.ts:10`; 3 is `mail` from spec mail-outbox part B): the lock for
  recording and for querying requests. Recording uses `withJob({ name: 'core.job_runs', key: 4 }, …, { wait: true })`
  (small transactions, waiting bounded by the `statement_timeout` of `app_jobs`, ADR 0050 point 2).
- **What is recorded** (decision OV-2), per run in `runRound` (`runner.ts:90`): via a wrapper of `withJob` that it
  gives to `job.run`, the runner counts the batches with `ran: true` and `ran: false`. Picking up a request (`take_job_retry`) and the recording
  itself run outside that wrapper and do not count.
  - If a run takes longer than `JOB_RUN_RECORD_AFTER_SECONDS = 10`, or it started on request, the runner writes a start row
    (`app.start_job_run`, `started_at` = start of the run) and at the end `app.finish_job_run`. The timer starts the start row as a
    promise; the end first waits for that promise and uses its id (if the start failed, the end writes start and finish together).
  - A shorter run only writes at the end, and only if it did work or failed: `failed`, or `processed > 0`, or (without
    a count) `batches_run > 0`. Then `app.start_job_run` and `app.finish_job_run` together in one `withJob` (key 4). A shorter empty or
    skipped run writes nothing.
  - Outcome: an exception → `failed` with `errorClass(error)` (`runner.ts:78`, never a message); otherwise `skipped` if
    `batches_run = 0 and batches_skipped > 0`; otherwise `succeeded`.
  - Normalizing: if the class name of `errorClass` falls outside `^[A-Za-z][A-Za-z0-9_]{0,63}$` (e.g. `_a`, `$e` after minification, or longer
    than 64 characters), the runner writes `Error`, keeping a `:SQLSTATE` suffix. That way `finish_job_run` does not fail on the
    CHECK and a long run does not wrongly stay open.
  - Recording never fails the run: an error in `start_job_run` or `finish_job_run` only logs `{ job, outcome: 'record_failed',
    errorClass }` and the run goes on (ADR 0115 point 4). The recording runs outside the transactions of the job.
- **Picking up requests** (ADR 0115 point 5): next to the job loops one loop runs that every `JOB_RETRY_POLL_SECONDS = 10`
  calls `app.pending_job_retries()` (key 4, try-lock: another instance that is just checking makes this turn skip). For every
  job in the result that is registered in this process, the runner shortens the pause of that job (`pause` `runner.ts:106`, in `loop` `:124`).
  At the start of the next run the loop of that job calls `app.take_job_retry(name)` in `withJob({ name, key })` of the
  job itself (try-lock, the same lock as the batches); only on `true` does the run count as a request run (`requested = true`). That way
  one instance picks up a request, and a batch of the job never runs twice at the same time. A request for a job name that no
  instance knows stays open (visible as "Opnieuw starten aangevraagd").
- **`runJobsOnce`** (`runner.ts:149`) also records (same rules) and picks up open requests, without a polling loop.
- `stop()` also stops the polling loop; a running `finish_job_run` completes its transaction.

### Part C — `…_mail_entries.sql`

- **Index** `mail_outbox_created_idx on app.mail_outbox (created_at, id)`.
- **View `app.mail_entries`** (`security_barrier`, owner `app_definer`): `id`, `kind`, `user_id`, `account_name`, `account_deleted`
  (left join; because of `on delete cascade`, `db/schema.snapshot.sql:1511`, that does not occur in practice), `state` (`queued` if
  `sent_at` and `failed_at` are null, `sent`, `failed`), `attempts`, `last_error`, `created_at`, `send_after`, `sent_at`, `failed_at`,
  `retryable`; **never `recipient`** (not even while the row is waiting) and no `locked_until`. `where (select app.is_mfa_admin())`;
  `select` to `app_authenticated`. No new policy on `app.mail_outbox`: the view reads via `mail_outbox_definer_select`
  (`db/schema.snapshot.sql:1660`).
- **Restartable** (decision OV-1): `failed_at is not null`, the kind is a core kind (`core.invitation`, `core.password_reset`;
  an app kind has its own definer function, ADR 0050 point 4) and for the same `(user_id, kind)` there is no other row that is newer
  (`id` greater) or still open (`sent_at` and `failed_at` null, regardless of `id`). That way the restart always creates a new row: the dedup of
  `app.enqueue_mail` (`db/schema.snapshot.sql:347`–`:353`) finds no waiting row of which it only moves `send_after`.
- **Function of class `client`** `app.retry_mail(p_id bigint) returns void` (security definer, `execute` to `app_authenticated`):
  1. no `app.is_mfa_admin()` → 42501;
  2. read the row; no row → `NOT_FOUND`; then `pg_advisory_xact_lock(1835100524, hashtext(user_id))`, the same lock as
     `app.enqueue_mail` (`db/migrations/20261129120000_mail_outbox.sql:70`), and `select … for update` on the row; if the row is gone in the meantime (retention or cascade), also `NOT_FOUND`;
  3. not restartable → `NOT_RETRYABLE` (under the lock a concurrent second attempt, or a concurrent re-invite, sees the
     new row);
  4. account status from `app.accounts` (the same order as `status`, `db/schema.snapshot.sql:950`): `core.invitation` requires `invited`
     (`active` → `ALREADY_ACTIVE`, `blocked` → `ACCOUNT_BLOCKED`, `deactivated` → `ACCOUNT_DEACTIVATED`); `core.password_reset` requires
     `active` (`invited` → `ACCOUNT_INVITED`, `blocked`, `deactivated` as above). If `app.accounts` returns no row (account without a
     role: `app.accounts` joins `user_roles`, `db/schema.snapshot.sql:952`), then `NOT_FOUND`;
  5. audit entry `core.mail.retry`, target type `account`, `target_id` = `user_id`, `details` `{"kind": <kind>, "mail": <p_id>}`;
  6. `perform app.enqueue_mail(kind, user_id)` (`db/schema.snapshot.sql:329`): a new row; the old one stays as history
     (ADR 0115 point 5). The worker only creates the link when sending and wipes old tokens (ADR 0050 point 4).

## Routes and error codes

Starter code next to account management (ADR 0115 point 7): contracts in `src/shared/contracts/`, routes in `src/api/routes/`, included in
`src/api/app.ts`. Every route via `defineRoute`, input `.strict()`.

| Method | Path | Permission | Rate limit | Error codes |
|---|---|---|---|---|
| GET | `/api/audit-log` | `audit-log:read` | `lezen` | `UNAUTHENTICATED`, `RATE_LIMITED`, `VALIDATION`, `FORBIDDEN`, `MFA_REQUIRED` |
| GET | `/api/job-runs` | `job-runs:read` | `lezen` | same |
| POST | `/api/job-runs/:id/retry` | `job-runs:retry` | `duur` | same, plus `NOT_FOUND`, `NOT_RETRYABLE` |
| GET | `/api/mail-outbox` | `mail-outbox:read` | `lezen` | same as GET |
| POST | `/api/mail-outbox/:id/retry` | `mail-outbox:retry` | `duur` | same, plus `NOT_FOUND`, `NOT_RETRYABLE`, `ALREADY_ACTIVE`, `ACCOUNT_INVITED`, `ACCOUNT_BLOCKED`, `ACCOUNT_DEACTIVATED` |

- **Permissions** in `src/shared/permissions.ts`, all five `{ roles: ['admin'] }`; admin is an admin role, so core requires MFA.
- **New error code** `NOT_RETRYABLE` in `src/shared/errors.ts` (status 409), text in `src/web/copy/errors.ts`:
  "Dit kan niet opnieuw worden gestart. Het is al gelukt, loopt nog of is al opnieuw gestart." The database raises it as
  `raise exception 'NOT_RETRYABLE'` (P0001); `translateDatabaseError` (`src/core/api/errors.ts:72`) turns it into the code. The other
  codes already exist.
- **Path parameter `:id`** (both retry routes): a `bigint` identity. Shape `^[1-9][0-9]{0,18}$` and value `<= 9223372036854775807`,
  as the shared schema `bigintId` in `src/shared/contracts/beheer.ts` (new); invalid → `VALIDATION` before the handler, so before any
  database call. `0`, `-1`, `1e3`, `01`, `9223372036854775808` and `..%2F..%2Fx` give `VALIDATION`.
- **List input** via `defineListSearch` (spec [lijstpagina](lijstpagina.md)), sortings `nieuwste` (default) and `oudste`, key
  `(tijd, id)` with `cursorKeys` `[MAX_TIMESTAMP_LENGTH, 20]`; page size `BEHEER_PAGE_SIZE = 50` in `src/shared/limits.ts`
  (≤ `MAX_PAGE_SIZE`). Cursor with `decodeListCursor`, `q` with `containsPattern` (`#core/api/route/list-query.ts`).
  - audit log: `q` (name of actor or target), filter `actie` (enum: the core actions from `CORE_AUDIT_ACTIONS` (new, `src/core/shared/audit.ts`)
    plus the keys of `auditActions` from `src/shared/audit.ts`);
  - job runs: `q` (job name), filter `toestand` (`bezig`, `gelukt`, `overgeslagen`, `mislukt`, `vastgelopen`);
  - mail outbox: `q` (account name), filter `toestand` (`wachtrij`, `verstuurd`, `mislukt`).
- **Output** (zod, `.strict()`; times ISO 8601 with offset):
  - `auditEntry`: `id`, `tijd`, `actor` (`{ soort: 'account', id, naam } | { soort: 'verwijderd', id } | { soort: 'systeem' }`), `actie`,
    `doeltype` (nullable), `doel` (`{ id, naam }` with `naam` nullable; null if there is no target), `doelVerwijderd`, `requestId`
    (nullable), `details` (`z.record(z.string(), z.json())`).
  - `jobRun`: `id`, `taak`, `start`, `einde` (nullable), `toestand`, `verwerkt` (nullable), `batchesGedraaid`, `batchesOvergeslagen`,
    `foutcode` (nullable), `opVerzoek`, `herstartAangevraagd`, `herstartbaar`.
  - `mailEntry`: `id`, `soort`, `account` (`{ id, naam } | { id, verwijderd: true }`), `toestand`, `pogingen`, `foutcode` (nullable),
    `aangemaakt`, `versturenVanaf`, `verstuurd` (nullable), `mislukt` (nullable), `herstartbaar`. No field for address, link,
    token or SMTP text.
  - both retry routes: `z.null()`.
- **Error order** (`routeHandler`, `src/core/api/http/create-app.ts`): session → rate limit → contract (`:id`, query) → role →
  permission → MFA → handler. The handler does no preliminary step outside the database; the definer function tests existence, restartability and
  status in that order, after the permission check of the route.

| Situations occurring together | Outcome |
|---|---|
| no session and invalid `:id` | `UNAUTHENTICATED` |
| session, rate limit `duur` used up, invalid `:id` | `RATE_LIMITED` |
| `user`, invalid `:id` | `VALIDATION` |
| `user`, valid `:id` of a restartable row | `FORBIDDEN`; no audit entry, no request, no mail |
| admin without MFA, valid `:id` of a restartable row | `MFA_REQUIRED`; same |
| admin with MFA, unknown `:id` | `NOT_FOUND` |
| admin with MFA, succeeded row or run | `NOT_RETRYABLE` |
| admin with MFA, failed invitation of an account that is active by now | `ALREADY_ACTIVE` (restartability comes before status) |

## Integration

n/a — no external service; the overviews read own tables and send nothing (the mail outbox itself is in spec mail-outbox).

## Copy the shape of

- `src/core/api/account/accounts.ts` — list route with cursor, `q` and filters (`createAccountsListRoute`).
- `src/core/api/account/actions.ts` — an action that calls a definer function in `ctx.tx` and lets the database error be translated (`createBlockRoute`).
- `src/core/shared/account/contracts.ts` — `defineListSearch` with `cursorKeys`, `defineContract` with `rateLimit: 'duur'`.
- `db/migrations/20261009214212_accounts_view.sql` — view of `app_definer` with `security_barrier` and `app.is_mfa_admin()`.
- `db/migrations/20261129120000_mail_outbox.sql` — table with column grants, policies `to app_definer`, row in `app.retention`, functions
  of class `job`.
- `db/tests/accounts.sql` — pgTAP on the view per role.
- `test/api/accounts.int.test.ts` — integration tests with a forbidden role, an admin role without MFA and invalid input.
- `src/core/web/account/accounts/accounts-page.tsx` — list screen with `ListToolbar`, filters in the search params and "Meer laden".
- `src/web/routes/_app/admin/accounts.tsx` — route with guard.
- `e2e/accounts.spec.ts` — e2e with axe at 375 and 1280 px.

## Reuse and UX

- **Components** (existing, `node scripts/kit/feiten.mjs componenten`): `PageTitle`, `ListToolbar` (search and filters, spec
  lijstpagina), `DataTable`, `StatusBadge` for the state, `EmptyState`, `AsyncView`, `Notice`, `ConfirmDialog` for restarting,
  `Button`, `useToast`, `RelativeTime` (spec relatieve-tijd) with the exact time as title. No new component.
- **Location:** screens in `src/web/features/beheer/` (new: `audit-page.tsx`, `job-runs-page.tsx`, `mail-page.tsx`, `queries.ts`),
  routes `src/web/routes/_app/admin/audit.tsx`, `taken.tsx`, `mail.tsx` with `guard` on the read permission and ErrorBoundary. Links on the
  dashboard (`src/web/features/dashboard/dashboard-page.tsx`), each only with its permission; no new sidebar items.
- **States per screen:** loading (skeleton of `AsyncView`), empty (`EmptyState`), error (`Notice` with `ErrorReference`), busy (button
  "Opnieuw starten" disabled during the mutation), success (toast), stale (after a retry the list invalidates; `NOT_RETRYABLE` shows
  the error text and refreshes the list).
- **Button "Opnieuw starten"** only with `herstartbaar` and only with the retry permission (`can()`); then `ConfirmDialog`.
- **Text verbatim** (`src/web/copy/ui.ts`, key `beheer`):
  - dashboard: "Audit log", "Achtergrondtaken", "Mail".
  - titles: "Audit log", "Achtergrondtaken", "Mail".
  - search field: audit "Zoek op naam", jobs "Zoek op taak", mail "Zoek op naam".
  - filters: "Actie", "Toestand"; sorting "Nieuwste eerst", "Oudste eerst".
  - audit columns: "Tijd", "Door", "Actie", "Doel", "Details". Actor: name, "Verwijderd account" or "Systeem". Action: the key
    itself (e.g. `core.account.block`) until an app adds its own labels.
  - job columns: "Taak", "Start", "Einde", "Toestand", "Verwerkt", "Foutcode", "". States: "Bezig", "Gelukt", "Overgeslagen",
    "Mislukt", "Vastgelopen"; extra label "Op verzoek" and "Opnieuw starten aangevraagd".
  - mail columns: "Soort", "Account", "Toestand", "Pogingen", "Foutcode", "Aangemaakt", "Verstuurd of mislukt", "". Kinds:
    `core.invitation` "Uitnodiging", `core.password_reset` "Resetlink", otherwise the key. States: "In de wachtrij", "Verstuurd",
    "Mislukt".
  - empty: "Nog geen regels." / "Nog geen rondes vastgelegd." / "Nog geen mail."
  - button: "Opnieuw starten"; job dialog: title "Taak opnieuw starten?", text "De taak {taak} draait bij de volgende ronde van de
    runner.", confirm "Opnieuw starten", cancel "Annuleren"; mail dialog: title "Mail opnieuw versturen?", text "Er komt een
    nieuwe mail in de wachtrij; de mislukte blijft in de lijst.", confirm "Opnieuw versturen".
  - toast: "Taak staat klaar om opnieuw te starten." / "Mail staat in de wachtrij."
- **Focus and keyboard:** search field → filters → sorting → table → "Meer laden"; the dialog puts focus on "Annuleren" and returns it
  to the button on close (behavior of `ConfirmDialog`).

## Acceptance criteria

### Part A — audit log

- **beheer/AC-1** — `app.audit_entries` has owner `app_definer`, `security_barrier`, `select` only for `app_authenticated` and
  no column `db_role` or email; index `audit_log_at_idx` exists. Test: `db/tests/beheer.sql` (new)
- **beheer/AC-2** — As `user` and as admin without MFA `select` on `app.audit_entries` gives 0 rows; as admin with MFA all rows.
  Test: `db/tests/beheer.sql` (new)
- **beheer/AC-3** — `GET /api/audit-log` gives `FORBIDDEN` for `user` and `MFA_REQUIRED` for an admin without MFA. Test:
  `test/api/beheer-audit.int.test.ts` (new)
- **beheer/AC-4** — An admin with MFA gets the entries newest first, `BEHEER_PAGE_SIZE` per page, and with the cursor the next
  page without a duplicate or missing entry, also with equal `at`. Test: `test/api/beheer-audit.int.test.ts` (new)
- **beheer/AC-5** — An entry of a deleted account shows `actor.soort = 'verwijderd'` and `doelVerwijderd = true`; an entry with
  `actor_id` null shows `actor.soort = 'systeem'`. Test: `test/api/beheer-audit.int.test.ts` (new)
- **beheer/AC-6** — The response contains no email address of actor or target (tested with an account whose name and email differ).
  Test: `test/api/beheer-audit.int.test.ts` (new)
- **beheer/AC-7** — Filter `actie` and search `q` on name narrow the entries; an unknown action or extra query field gives `VALIDATION`.
  Test: `test/api/beheer-audit.int.test.ts` (new)
- **beheer/AC-47** — `CORE_AUDIT_ACTIONS` equals the set of audit actions that the definer functions write in the database: the
  literals in `pg_proc.prosrc` of schema `app` with exactly three segments (`core.<onderwerp>.<actie>`, pattern
  `'core\.[a-z_]+\.[a-z_]+'`); the mail kinds `core.invitation` and `core.password_reset` have two and fall outside it, so that the filter `actie` refuses no existing core action. Test: `test/api/beheer-audit.int.test.ts` (new)
- **beheer/AC-8** — `audit-log:read` is only for `admin` (test per forbidden role). Test: `src/shared/permissions.test.ts`
- **beheer/AC-9** — `/admin/audit` shows the table with the columns and texts from "Reuse and UX", without axe errors at 375 and
  1280 px; a `user` does not reach the screen. Test: `e2e/beheer-audit.spec.ts` (new)
- **beheer/AC-10** — The dashboard shows the link "Audit log" only with `audit-log:read`. Test: `src/web/features/dashboard/dashboard-page.test.tsx` (new)

### Part B — job runs

- **beheer/AC-11** — `app.job_runs` has RLS enabled and forced, exactly the four policies `job_runs_definer_*` `to app_definer`, the
  column grants from part B and no grant or policy for `app_authenticated`, `app_jobs`, `api_user` or `auth_service`. Test: `db/tests/job_runs.sql` (new)
- **beheer/AC-12** — `app.retention` has the row for `app.job_runs` (30 days, purger `app`); `app.purge_expired` deletes a
  run older than 30 days and leaves a younger one, also when `app_definer` tries `delete` directly. Test: `db/tests/job_runs.sql` (new)
- **beheer/AC-13** — The CHECKs refuse: `outcome` without `ended_at`, `error_class` with `succeeded`, an `error_class` with a space or
  more than 70 characters, `stuck_after_seconds` 59, `retry_taken_at` without `retry_requested_at`. Test: `db/tests/job_runs.sql` (new)
- **beheer/AC-14** — `start_job_run`, `finish_job_run`, `pending_job_retries`, `take_job_retry` are class `job` (only `app_jobs`);
  `request_job_retry` is class `client`. Test: `db/tests/functies.sql`
- **beheer/AC-15** — `app.request_job_retry` as `user` or admin without MFA gives 42501 and changes nothing; as admin with MFA on a
  `failed` run it sets `retry_requested_at` and writes exactly one audit entry `core.job.retry` with target type `job_run`. Test: `db/tests/job_runs.sql` (new)
- **beheer/AC-16** — `app.request_job_retry` gives `NOT_RETRYABLE` for a `succeeded` run, a `skipped` run, a running run
  within its threshold and a run with an open request; `NOT_FOUND` for an unknown id; each time without an audit entry. Test: `db/tests/job_runs.sql` (new)
- **beheer/AC-17** — A run without an end with `started_at` older than `stuck_after_seconds` has `state = 'stuck'` in `app.job_run_entries`
  and `retryable = true`. Test: `db/tests/job_runs.sql` (new)
- **beheer/AC-18** — A run that takes longer than `JOB_RUN_RECORD_AFTER_SECONDS` has a row without an end while running and after
  completion one row with outcome, counts and `ended_at`. Test: `test/jobs/job-runs.int.test.ts` (new)
- **beheer/AC-19** — A short run without work (job returns `processed: 0`) and a short skipped run write no row; a
  short run with `processed > 0` writes one row `succeeded`; a request run in which the job itself runs no batch gets
  `batches_run = 0` (picking up the request does not count as a batch). Test: `test/jobs/job-runs.int.test.ts` (new)
- **beheer/AC-20** — A run that throws writes one row `failed` with `error_class` equal to `errorClass(error)` and without the
  message of the error; an error with class name `_a` or of 80 characters gives `Error` (keeping `:SQLSTATE`) and a closed row. Test: `test/jobs/job-runs.int.test.ts` (new)
- **beheer/AC-21** — If recording fails (function throws), the run just completes and the runner only logs `record_failed` with the
  error class; if a run ends while the start row is still being written (fake time around `recordAfterSeconds`), there is exactly one
  closed row. Test: `src/core/api/jobs/runner.test.ts`
- **beheer/AC-22** — After a request the job starts a new run with `requested = true` within `retryPollSeconds` plus the duration of one run,
  even if its interval is much longer; `retry_taken_at` is set. Test: `test/jobs/job-runs.int.test.ts` (new)
- **beheer/AC-23** — Two runners (two pools as `app_jobs`) with one open request: exactly one request run, and no batch of the job
  runs in both at the same time. Test: `test/jobs/job-runs.int.test.ts` (new)
- **beheer/AC-24** — `validateJobs` refuses a `stuckAfterSeconds` outside 60–86400 and a job name outside the name shape. Test: `src/core/api/jobs/runner.test.ts`
- **beheer/AC-25** — `GET /api/job-runs` gives `FORBIDDEN` for `user` and `MFA_REQUIRED` for an admin without MFA; an admin with MFA
  gets the runs newest first with cursor, filter `toestand` and search on job name. Test: `test/api/beheer-taken.int.test.ts` (new)
- **beheer/AC-26** — `POST /api/job-runs/:id/retry` follows the table of combined errors (the first seven rows; the row
  `ALREADY_ACTIVE` only applies to mail) and on a `RATE_LIMITED` and `VALIDATION` gives no request and no audit entry. Test: `test/api/beheer-taken.int.test.ts` (new)
- **beheer/AC-27** — `:id` equal to `0`, `-1`, `1e3`, `01`, `9223372036854775808` or `..%2F..%2Fx` gives `VALIDATION`. Test: `src/shared/contracts/beheer.test.ts` (new)
- **beheer/AC-28** — `job-runs:read` and `job-runs:retry` are only for `admin` (test per forbidden role). Test: `src/shared/permissions.test.ts`
- **beheer/AC-29** — `/admin/taken` shows state, "Op verzoek" and "Opnieuw starten aangevraagd"; "Opnieuw starten" only appears on
  a restartable run, asks for confirmation and then shows the toast; no axe errors at 375 and 1280 px. Test: `e2e/beheer-taken.spec.ts` (new)
- **beheer/AC-30** — The response of `GET /api/job-runs` contains no field outside `jobRun` (no payload, no `job_key`). Test: `test/api/beheer-taken.int.test.ts` (new)

### Part C — mail outbox

- **beheer/AC-31** — `app.mail_entries` has owner `app_definer`, `security_barrier`, `select` only for `app_authenticated` and
  no column `recipient` or `locked_until`; there is no new policy on `app.mail_outbox`. Test: `db/tests/beheer.sql` (new)
- **beheer/AC-32** — As `user` and as admin without MFA `app.mail_entries` gives 0 rows. Test: `db/tests/beheer.sql` (new)
- **beheer/AC-33** — `app.retry_mail` is class `client`. Test: `db/tests/functies.sql`
- **beheer/AC-34** — `app.retry_mail` as `user` or admin without MFA gives 42501 and changes nothing. Test: `db/tests/mail_outbox.sql`
- **beheer/AC-35** — On a failed invitation of an invited account `app.retry_mail` creates exactly one new row (same kind
  and user, `attempts = 0`), leaves the old row unchanged and writes one audit entry `core.mail.retry` with target type `account`.
  Test: `db/tests/mail_outbox.sql`
- **beheer/AC-36** — `app.retry_mail` gives `NOT_RETRYABLE` for a sent row, a waiting row, a failed row with a
  newer row for the same user and kind, a failed row next to an older waiting row for the same user and kind, and
  a row with an app kind; each time without a new row or audit entry. Test: `db/tests/mail_outbox.sql`
- **beheer/AC-37** — `app.retry_mail` gives the status codes from part C step 4 for both kinds (invitation to an active, blocked
  or deactivated account; reset link to an invited, blocked or deactivated account), without a new row. Test: `db/tests/mail_outbox.sql`
- **beheer/AC-38** — Two concurrent `app.retry_mail` on the same row: one succeeds, the other gives `NOT_RETRYABLE`. An `app.retry_mail`
  concurrent with a re-invite for the same account: re-invite first → the restart gives `NOT_RETRYABLE`; restart first → both
  succeed (the re-invite only moves `send_after` via the dedup). In all cases there is exactly one open row afterwards. Test: `test/api/beheer-mail.int.test.ts` (new)
- **beheer/AC-39** — After a retry the worker sends one mail with a new link; the old link does not work. Test: `test/api/beheer-mail.int.test.ts` (new)
- **beheer/AC-40** — `GET /api/mail-outbox` gives `FORBIDDEN` for `user` and `MFA_REQUIRED` for an admin without MFA; an admin with
  MFA gets the rows newest first with cursor, filter `toestand` and search on account name. Test: `test/api/beheer-mail.int.test.ts` (new)
- **beheer/AC-41** — The response of `GET /api/mail-outbox` contains no address, link, token or SMTP text, not even for a waiting row
  with `recipient`: no field outside `mailEntry`, and the JSON contains the address of the recipient nowhere. Test: `test/api/beheer-mail.int.test.ts` (new)
- **beheer/AC-42** — `POST /api/mail-outbox/:id/retry` follows the table of combined errors (all eight rows) and on an
  error creates no row and no audit entry. Test: `test/api/beheer-mail.int.test.ts` (new)
- **beheer/AC-43** — `mail-outbox:read` and `mail-outbox:retry` are only for `admin` (test per forbidden role). Test: `src/shared/permissions.test.ts`
- **beheer/AC-44** — `/admin/mail` shows kind, account, state, attempts and error code with the texts from "Reuse and UX";
  "Opnieuw starten" only appears on a restartable row and after confirmation puts a new row "In de wachtrij" at the top; no
  axe errors at 375 and 1280 px. Test: `e2e/beheer-mail.spec.ts` (new)
- **beheer/AC-45** — `NOT_RETRYABLE` has a text in `src/web/copy/errors.ts` and status 409. Test: `src/shared/errors.test.ts`
- **beheer/AC-46** — The security suite knows the five new routes (class `beheer`, admin with MFA) and the five permissions in
  `APP_ORACLE`. Test: `test/security/routes.int.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| API process drops out in the middle of a long run | the row stays without an end and becomes "Vastgelopen" after `stuck_after_seconds`; restarting is allowed | — |
| Run hangs in a live process (promise never resolves) | same; a request stays open until the loop of that job is free again (the runner starts no second run next to a hanging one) | — |
| Request for a job that no instance knows any more (app job removed) | request stays open, shows "Opnieuw starten aangevraagd"; disappears with the retention period | — |
| Two admins request a restart of the same run at the same time | row lock: one succeeds, the other `NOT_RETRYABLE` | `NOT_RETRYABLE` |
| Retry of a failed mail while the account has been blocked in the meantime | no row | `ACCOUNT_BLOCKED` |
| Retry of a failed mail of an account without a role (accepted gap, ADR 0051 point 9) | no row, no audit entry | `NOT_FOUND` |
| Account deleted after a failed mail | the rows disappear with it (`on delete cascade`); the audit entries stay with the old ID and show "Verwijderd account" | — |
| Admin loses MFA while on the screen | next call `MFA_REQUIRED` | `MFA_REQUIRED` |
| `q` with `%` or `_` | searched literally (`containsPattern`) | — |
| Job gives no count (`run` returns `void`) | `processed` null, shown as "—"; recording on `batches_run` | — |

## Also affects

- **Checks:** `check:migrations`, `check:secdef` (new definer functions and views), `pnpm test:db` with policies, `db/tests/functies.sql`,
  `db/tests/invarianten.sql` (retention row), `db/tests/schrijfbaarheid.sql` (insert and delete path of `app.job_runs` by `app_definer`).
- **Security:** `test/security/app/resources.ts` (five routes in `APP_ROUTES`; no resource with an owner per row) and
  `test/security/app/oracle.ts` (`APP_ORACLE`); test per forbidden role in `src/shared/permissions.test.ts` (R-TEST-03).
- **Core (protected, approval of the owner in the PR of part B):** `src/core/api/jobs/{runner,lock,core-jobs}.ts`,
  `src/core/shared/limits.ts` (`JOB_RUN_STUCK_SECONDS`, `JOB_RUN_RECORD_AFTER_SECONDS`, `JOB_RETRY_POLL_SECONDS`),
  `src/core/shared/audit.ts` (`CORE_AUDIT_ACTIONS`, part A); `core.purge` takes its count from the existing return value of `purgeAppTables` (`src/core/api/db/purge-app.ts:16`).
- **ADRs:** ADR 0051 point 1 ("core only uses target type `account`") gets a Revised line in the PR of part B pointing to ADR 0115
  point 5 for target type `job_run` (decision OV-6).
- **Docs:** `docs/operations/achtergrondtaken.md` (recording, stuck, restarting), `docs/operations/mail-outbox.md` (comes with mail-outbox part B)
  (part C: recovery via `/admin/mail`), `docs/gouden-pad.md` only if the shape differs; the processing register template names
  `app.job_runs` (30 days).
- **Mail-outbox part B:** `CORE_JOB_KEYS.mail = 3` is set there; this spec takes 4. If mail-outbox B is built later than part B of this spec,
  part B keeps number 3 free.

## Out of scope

- Application logs of API and runner (ADR 0115 point 6).
- Export of the audit log (ADR 0115 point 1, ADR 0051 point 8).
- A detail screen per entry; labels per audit action (an app can add them later).
- Restarting an app mail kind (own definer function per app kind, ADR 0050 point 4).
- Aborting or switching off a job from the screen.
- Inclusion in the core module (ST-17).

## Test plan

- Per part first the tester (pgTAP, integration, e2e, stub with final signatures for `src/shared/contracts/beheer.ts` and the new
  runner options), then the developer.
- Evidence per part PR: `pnpm gate:fast`, `pnpm test:db`, `pnpm ui:check`; part B also `src/core/api/jobs/runner.test.ts` with fake time for
  the thresholds.
- Performance (parts A and C): `explain` in the PR description of the first page and a cursor page on 100.000 rows uses
  `audit_log_at_idx` and `mail_outbox_created_idx` respectively (no seq scan).

## Open questions

On 2026-11-30 the owner left the choice for OV-1 through OV-4 to the main session ("the most suitable option for the template,
even if it is extra work; strong in quality and performant"). The decisions below follow that; the owner merge is the decision.

- **OV-1 ✅ decided** — What is "stuck"? Job: outcome `failed`, or no end after `stuck_after_seconds` (configurable per job,
  default 900 s), recorded per run so that a long app job gives no false alarm. Mail: `failed_at` set, core kind and no
  newer row for the same user and kind. Not chosen: one fixed threshold for all jobs (too short for long app jobs or too
  long for the mail job), or only `failed` (a process that dropped out then leaves a run "running" forever).
- **OV-2 ✅ decided** — Which runs and for how long? Runs with work or an error, plus every run that takes longer than 10 s or started
  on request; retention period 30 days (equal to the mail outbox). A short empty or skipped run writes nothing: the mail job (every 5 s
  per instance) would otherwise give ~17.000 rows per day per instance without information. The start row after 10 s is needed to be able to see a hanging
  run. Not chosen: all runs (a lot of writing and noise), only errors (no evidence that a job ran).
- **OV-3 ✅ decided** — Rate limit of restarting: category `duur` (`RATE_LIMITS.duur`, `src/shared/limits.ts:18`, 10 per
  minute), equal to inviting and reset link; reading falls under `lezen`. The database prevents a duplicate mail or run (row lock, open
  request), not the rate limit. Not chosen: `schrijven` (60 per minute is generous for an action that causes mail or work).
- **OV-4 ✅ decided** — The existing policy `audit_log_select_admin` stays. It gives the same as the view (`app.is_mfa_admin()`,
  only IDs), ADR 0051 point 5 calls it "exact", and removing it changes the built ACs audit/AC-5 (`db/tests/audit_log.sql:155`,
  `:173`) and rollenregister/AC-4 (`test/auth/roles-routes.int.test.ts:279`) without gain. ADR 0115 point 2 thus applies to the new
  sources (`app.job_runs`) and to `app.mail_outbox`, which has no policy for `app_authenticated`. Not chosen: removing it (then also
  a revision of ADR 0051 point 5 and two built specs).
- **OV-5** — Restarting an app mail kind? Recommendation: not in the template; the row shows no button (`NOT_RETRYABLE` via the
  API). An app kind has its own definer function with its own actor check (ADR 0050 point 4); an app that wants restarts extends
  `app.retry_mail` in its own migration.
- **OV-6** — Target type of the audit entry on a job restart. Recommendation: `job_run` with the run ID; ADR 0051 point 1 limits core to
  `account`, but ADR 0115 point 5 requires an audit entry per restart and a job run is not an account. The PR of part B puts the
  Revised line in ADR 0051.
- **OV-7** — A restart of a failed invitation next to "Opnieuw uitnodigen" in the account list? Recommendation: keep both.
  "Opnieuw uitnodigen" invalidates old links immediately; the restart in `/admin/mail` only creates a new row (the worker wipes the old
  tokens when sending) and also works for the reset link.
