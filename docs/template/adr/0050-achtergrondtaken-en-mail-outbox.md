# 0050 — Background jobs and mail outbox

Status: accepted

Revised: 2026-11-30: gewijzigd door [0115](0115-beheeroverzichten-in-de-template.md) punt 2 tot 5, punt 4: de admin met
MFA ziet ook een overzicht van de outbox-rijen (zonder adres, link of token) en van de taakrondes, en kan een vastgelopen
mail of taak opnieuw starten (0115 punt 5)
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Supersedes 0020 and 0036. Threshold: A4. Consolidation with the
corrections from 0036 point 1–3 worked in (owner decision 2026-10-21, 0038 Consequences). The corrections from
0036 to readiness and the audit log are in [0049](0049-readiness-en-productie-image.md) and [0051](0051-audit-log-en-avg.md).

## Context

0020 was accepted on 2026-10-11 by the agent under the owner's mandate, subject to revision; the owner chose "same
decisions, compact". The corrections of 0036 point 1–3 follow from owner decisions of 2026-10-19.

Better Auth only cleans up expired sessions, verifications and rate limit rows when it comes across them; an unused session
stays with `ipAddress` and `userAgent`, and `rateLimit` grows without traffic. A mail sent within the request fails for the
user if SMTP drops for a moment, while the account already exists. Framework §6 asks for a separate role for system jobs. It
is settled that only `src/core/api/db` and `src/core/api/auth` make database connections, and that `auth_service` only works in schema
`better_auth` (ADR 0010).

## Decision

1. **Runner in the API process, coordination in Postgres** (was 0020 point 1). `startJobs()` in `src/core/api/jobs/` runs every job
   on an interval from `src/api/server.ts`. A job works in batches; each batch is one transaction with an advisory lock in
   two-key form (`<namespace>, <taak>`): one fixed namespace for jobs, a fixed job number from the registry (a duplicate
   number fails at startup). That lock space does not clash with the one-key form of `hashtext(…)` locks. The default is the
   try-lock: if it does not succeed, this instance skips the batch. No extra process and no queue service. On shutdown the
   runner stops first (a running batch finishes its transaction, within `SHUTDOWN_TIMEOUT_MS`), then the pools close.
2. **`withJob` in `src/core/api/db`** (was 0020 point 2, corrected by 0036 point 1–2). `withJob({ name, key }, work, options?)`
   uses its own small pool as `app_jobs` (`JOBS_DATABASE_URL`), one transaction with the lock of point 1, and returns
   `{ ran: false } | { ran: true, value }`: skipping is visible without an exception. `{ wait: true }` takes the waiting lock
   (`pg_advisory_xact_lock`) instead of the try-lock, for marking mail; that wait is limited by the
   `statement_timeout` of `app_jobs` and then fails with a rollback. Inside `work` only functions of class `job`.
   `closeDatabase()` closes this pool too. The runner makes no connection itself: it is given `withJob` and `purgeExpired`.
3. **Cleaning up `better_auth`** (was 0020 point 2, corrected by 0036 point 3). `purgeExpired()` in `src/core/api/auth` cleans up
   as `auth_service` on the Better Auth pool, in batches with the same lock form: sessions whose `expiresAt` has passed or
   that are older than the absolute term of 7 days on `createdAt`, verifications whose `expiresAt` has passed, and `rateLimit` rows older
   than `AUTH_RATE_LIMIT_KEEP_SECONDS` (60 s, the longest fixed window of the pinned Better Auth 1.7.7). That term is a separate
   constant in `limits.ts`, apart from `AUTH_RATE_LIMIT_WINDOW_SECONDS` (10 s, set explicitly as `rateLimit.window`). A
   version test forces a new assessment on every update of Better Auth; if that value changes, that is a new ADR.
   If a rule longer than 60 s turns up during the build, the developer stops and asks. The terms come from `limits.ts` and
   are also a row in the catalogue of retention periods (0051); an integration test proves that they are equal.
4. **Mail outbox `app.mail_outbox`, without a token** (was 0020 point 3). RLS enabled and forced. Columns for kind, `user_id` with
   foreign key `on delete cascade`, an optional `recipient` (only for app mail to an address that is not an account),
   scheduling, attempts, lease, outcome and an error code without addresses; no payload with a link or token.
   - **In** through `app.enqueue_mail(kind, user_id)` (security definer, class `client`): requires an actor, has an allowlist of
     kinds; core kinds require `app.is_mfa_admin()`. The route calls it in its own `withUser()` transaction, so that the mail
     and the audit row commit together. An app kind gets its own definer function with its own actor check.
   - **Sending** with a lease, at-least-once: claim in a `withJob` transaction (`for update skip locked`) and commit,
     send outside the transaction, mark in a new transaction with the waiting lock (point 2), with backoff and after N
     attempts `failed_at`. If a worker drops out after sending, the mail can go twice, never zero times.
   - **A core mail creates the link only when sending**: the worker deletes the user's old reset tokens and calls
     `auth.api.requestPasswordReset`. Only the newest link works, also after a duplicate send.
   - After sending or failing for good, `recipient` is emptied; the row stays until its term in the catalogue of retention periods (0051).
   - The admin sees the status of the last invitation in `app.accounts`, through a select policy `to app_definer`; no policy
     for `app_authenticated`.
5. **A separate role `app_jobs`** (was 0020 point 4 and OV-1). Login, `noinherit`, `connect` and `usage` on schema `app`, the same
   timeouts as `api_user`, and only `execute` on functions of a new class `job` in the function catalogue, which no
   API role can execute. No table permissions and no permissions on `better_auth`. The role is in `db/init/` locally and in a
   runbook per environment; `JOBS_DATABASE_URL` has a demo value in `.env.example` (was 0020 OV-2).
6. **Inviting reports success as soon as the mail is in the outbox** (was 0020 OV-3); the account list shows a failed send.
7. **Hosts that scale to zero or run serverless** (was 0020 point 7). The adapter in `deploy/<host>/` calls one round on the
   host's cron (`runJobsOnce()`). If the host can only call an HTTP path, the adapter registers that path itself,
   only with a secret of the host: a new exception in framework §3. The template ships no adapter; the app records it
   in its provider ADR.

## Alternatives

- **A queue library (pg-boss, graphile-worker)** (was 0020): a new dependency with its own schema and permissions outside our
  RLS invariants and function catalogue.
- **The host's cron or a worker container as the default** (was 0020): different per provider; only the way out of point 7.
- **Retrying in the request** (was 0020): holds up the request and leaves "account exists, mail does not" open.
- **Link in the outbox, enqueue by `auth_service`** (was 0020): a token outside `better_auth` and `auth_service` in schema `app`.
- **No separate role: `execute` for `api_user`** (was 0020 OV-1): departs from framework §6 and makes a leaked `DATABASE_URL`
  more powerful.
- **Marking under a separate job number with a try-lock and retrying** (was 0036): not chosen.
- **Not cleaning up `rateLimit`** (was 0036): Better Auth only cleans up on traffic.

## Consequences

- New directory `src/core/api/jobs/`, `withJob()` in `src/core/api/db` (also the waiting variant), `purgeExpired()` in
  `src/core/api/auth`; the export list of `src/core/api/db` in `AGENTS.md` and framework §1 and §2 grows, and framework §3 and §6
  change: protected, with the owner's approval in the PR that builds it.
- `inviteUser` now only creates the account; the route puts the mail in the outbox. SMTP and `sendResetPassword` run in the worker.
- Readiness does not check the `app_jobs` connection; see 0049 point 3.
