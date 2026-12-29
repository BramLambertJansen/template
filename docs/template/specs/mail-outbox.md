---
status: approved # voorstel | goedgekeurd | vervallen — architect of hoofdsessie zet het in het voorstel, de merge door de eigenaar is het besluit (ADR 0046); gebouwd volgt uit de AC-dekking (ADR 0104)
namespace: outbox
model: opus
modelreden: new security definer functions and a changed security definer view app.accounts (ADR 0046 point 18), concurrency with lease and for update skip locked (point 18), and the invitation flow in src/core/api/auth (point 18)
---

# Mail outbox without token

Do not omit a heading; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

Elaboration of [ADR 0050](../adr/0050-achtergrondtaken-en-mail-outbox.md) (leading) point 4 (was ADR 0020 point 3, section Bouwvolgorde step 9); roadmap ST-03.
The spec [achtergrondtaken](achtergrondtaken.md) is built and merged (part A retention catalog, B role `app_jobs` and class `job`, C runner
and `withJob` with the waiting variant `{ wait: true }`, D `app.purge_expired`; `src/core/api/jobs/`, `src/core/api/db/with-job.ts`,
migrations `20261126120000_app_jobs.sql` and `20261126130000_purge_expired.sql`). Part A below can therefore start. Aligned with the code
of 2026-11-29, also after the spec [accountbeheer-uitbreiding](accountbeheer-uitbreiding.md) (revoking, reset link by an admin, blocking).

## Goal

An invitation puts only `{kind, user_id}` into `app.mail_outbox` in the admin's transaction; a worker in the runner creates the link only
when sending, sends at-least-once with a lease, bounded attempts and a final error status, and the admin sees in the account list whether
the latest invitation is queued, sent or failed.

## Part PRs

| Part | Content | Waits for | ACs |
|---|---|---|---|
| **A — database** | migration `app.mail_outbox`, `app.enqueue_mail` (client), claim/mark functions (class `job`), row in `app.retention`, column `invitation` in `app.accounts`; pgTAP | — (achtergrondtaken A to D are on `main`) | AC-1 to AC-14, AC-35, AC-36, AC-45 |
| **B — worker and switching invitations over** | mail job in `coreJobs`, sending via `src/core/api/auth` with a visible SMTP error, `inviteUser`/`reinviteUser` and the routes enqueue; existing mail tests wait for the worker; recovery runbook | A | AC-15 to AC-28, AC-34, AC-37, AC-38, AC-46, AC-47 |
| **C — status for the admin** | field `invitation` in the list contract, text in the account list, new notice text | B | AC-29 to AC-33 |
| **D — reset link by an admin via the outbox** | the reset link route enqueues `core.password_reset`, `sendResetLink` deletes the tokens before the commit, the worker sends only for an active account; new notice text; accounts/AC-16 adjusted | C | AC-39 to AC-44 |

Part D follows from decision OV-14 (2026-11-29); the error code (OV-15) and the notice text (OV-16) were decided on 2026-12-01: `NOT_FOUND` and "Resetlink voor {email} staat klaar om te versturen."

## Roles and who sees what

| Role | `app.mail_outbox` | `app.enqueue_mail` | claim/mark |
|---|---|---|---|
| `user` | nothing | 42501 (not an admin with MFA) for core kinds | — |
| admin without MFA | nothing | 42501 | — |
| admin with MFA | nothing directly; status via `app.accounts` | yes, within its own `withUser` transaction | — |
| `app_definer` | `select`, `insert` (columns), `update` (columns), `delete` with retention period, via policies `to app_definer` | owner | owner |
| `app_jobs` | nothing directly | no (class `client`) | only `execute` (class `job`) |
| `api_user`, `auth_service` | nothing | no | no |

No policy for `app_authenticated` (ADR 0050 point 4). `auth_service` writes nothing in schema `app`.

## Data changes (with grants)

### Part A — migration `…_mail_outbox.sql`

**Table `app.mail_outbox`**, RLS `enable` and `force`:

| Column | Type | Rule |
|---|---|---|
| `id` | `bigint generated always as identity primary key` | in `scripts/db/kit-ids.json` (brand or `null` with a reason) |
| `kind` | `text not null` | CHECK `kind ~ '^[a-z]+(\.[a-z_]+)+$'` |
| `user_id` | `text not null` (OV-4) | `references better_auth."user"(id) on delete cascade` |
| `recipient` | `text` | only app mails to an address that is not an account; core mails null |
| `send_after` | `timestamptz not null default now()` | |
| `attempts` | `integer not null default 0` | CHECK `attempts >= 0` |
| `locked_until` | `timestamptz` | lease |
| `sent_at`, `failed_at` | `timestamptz` | CHECK not both filled |
| `last_error` | `text` | CHECK `last_error in ('SMTP_ERROR', 'ALREADY_ACTIVE', 'NOT_FOUND', 'INTERNAL_ERROR')` (OV-11; no SMTP text) |
| `created_at` | `timestamptz not null default now()` | |

- CHECK `(sent_at is null and failed_at is null) or recipient is null` (address gone after sending or final failure).
- Indexes: `(send_after, id) where sent_at is null and failed_at is null` (claim); `(user_id, kind, created_at)` (status, duplicate check, export).
  No unique partial index (decision OV-6, 2026-11-29).
- **Grants** (only these): `app_definer` `select`, `insert (kind, user_id, recipient)`, `update (attempts, locked_until, send_after,
  sent_at, failed_at, last_error, recipient)`, `delete`. Nothing to `app_authenticated`, `api_user`, `auth_service`, `app_jobs`, `PUBLIC`.
- **Policies** (same shape as `app.audit_log`: one policy per command): `mail_outbox_definer_select` (`for select to app_definer using (true)`),
  `mail_outbox_definer_insert` (`for insert … with check (true)`), `mail_outbox_definer_update` (`for update … using (true) with check (true)`),
  `mail_outbox_definer_delete` (`for delete … using (created_at < (select app.retention_cutoff('app.mail_outbox')))`).
- **Row in `app.retention`** (`table_name, time_column, keep, purger, reason`): `('app.mail_outbox', 'created_at', '30 days', 'app',
  'mail-outbox (ADR 0051 punt 14)')`. With it, `app.retention_targets()` hands the table to the job `core.purge` (`purgeAppTables`), which
  cleans it up with `app.purge_expired(p_table regclass, p_batch integer)` in batches of `MAX_PURGE_BATCH`; no cleanup code of its own.

**`app.enqueue_mail(p_kind text, p_user_id text) returns void`** — security definer, owner `app_definer`, `set search_path = ''`, no
overload; `execute` only to `app_authenticated`; class `client`. Order:
1. `app.current_user_id()` null → 42501;
2. `p_kind` not in (`core.invitation`, `core.password_reset`) → 22023 (OV-5);
3. core kind and not `app.is_mfa_admin()` → 42501;
4. `pg_catalog.pg_advisory_xact_lock(1835100524, pg_catalog.hashtext(p_user_id))`: the two-key form, with as the first key a dedicated
   fixed namespace int4 for the outbox (`0x6d61696c`, 'mail' as ASCII; not `JOB_LOCK_NAMESPACE` `0x6a6f6273`), so the lock does not share
   the one-key space of the `hashtext(…)` locks (such as the last-admin lock) (`src/core/api/jobs/lock.ts:1`–`:2`); two enqueues
   for the same user run one after the other, even when there is no row yet;
5. **duplicate** (decision OV-6, 2026-11-29), in one atomic statement:
   `update app.mail_outbox set send_after = now() where user_id = p_user_id and kind = p_kind and sent_at is null and failed_at is null
   and (locked_until is null or locked_until <= now()) and attempts < 5`, without `returning … into` (there can be two waiting rows:
   a claimed row that went into backoff after a re-invite, next to the new row; `into` then gave P0003, build review part A). If it touches
   one or more rows (`found`), the function is done (a row in backoff goes in the next round; `attempts` stays); no row means step 6. Atomic,
   because Postgres in read committed re-evaluates the WHERE
   after waiting for a row lock: a row that was claimed in the meantime then drops out and a new row is added, instead
   of a `send_after` on a row that is already being sent. A row that is claimed now (`locked_until > now()`) does not count as waiting, see
   the edge case "re-inviting during sending". `attempts < 5`: a row that already had `MAIL_MAX_ATTEMPTS` attempts does not count as
   waiting (`app.claim_mail` sets it to `failed`, see there); the 5 equals `MAIL_MAX_ATTEMPTS` (equality test, as with
   `MAX_PURGE_BATCH`, AC-45); a change of `MAIL_MAX_ATTEMPTS` therefore needs a new migration that replaces this function;
6. insert with `recipient` null (unknown `p_user_id` → 23503 → `NOT_FOUND`; a null `p_user_id` gives 23502, no planned caller
   passes null).

**Functions of class `job`** (security definer of `app_definer`, `set search_path = ''`, `execute` only to `app_jobs`; parameters from
`limits.ts`):
- `app.claim_mail(p_limit integer, p_lease_seconds integer, p_max_attempts integer) returns table (id bigint, kind text, user_id text, recipient text, attempts integer)`
  (spec change after the spec review, see the decision block): first, in the same transaction, it sets every row with `sent_at`/`failed_at`
  null, `attempts >= p_max_attempts` and no valid lease (`locked_until is null or locked_until <= now()`; also a row in backoff, so that
  a lower `MAIL_MAX_ATTEMPTS` leaves no row hanging) to `failed_at = now()`, `last_error = 'INTERNAL_ERROR'` (the
  last attempt had no outcome), `recipient = null`, `locked_until = null` (`for update skip locked`). Then it claims rows with
  `sent_at`/`failed_at` null, `attempts < p_max_attempts`, `send_after <= now()`, `locked_until` null or expired; `order by send_after, id`,
  `for update skip locked`, `limit p_limit`; sets `locked_until = now() + lease`, `attempts = attempts + 1`. Invalid parameters
  (`p_limit` < 1, `p_lease_seconds` < 1, `p_max_attempts` < 1, or null) → 22023. This way at most `p_max_attempts` sends go out per row,
  even if every attempt loses its lease.
- **Claim identity** (decision OV-12, 2026-11-29): a claim is `(id, attempts)` as `app.claim_mail` returns it; `attempts`
  rises with every claim and changes nowhere else (not in `app.enqueue_mail` either, step 5). Both mark functions receive that value
  as `p_attempt` and change the row only if the claim still belongs to the caller: `id = p_id and attempts = p_attempt and locked_until > now()
  and sent_at is null and failed_at is null`. Otherwise (lease expired, claimed again in the meantime, already marked, row gone) they change
  nothing, without an error, and return `false`. This way a slow first attempt (SMTP call longer than the lease) cannot overwrite the
  outcome of a newer attempt, and an expired lease counts as "not sent" (the row goes again: at-least-once; never "sent" for a link that a
  re-invite has invalidated in the meantime).
- `app.mark_mail_sent(p_id bigint, p_attempt integer) returns boolean`: with a valid claim `sent_at = now()`, `recipient = null`,
  `locked_until = null` and `true`; otherwise nothing and `false` (so also idempotent).
- `app.mark_mail_failed(p_id bigint, p_attempt integer, p_error text, p_max_attempts integer, p_backoff_seconds integer) returns boolean`: with
  a valid claim `last_error = p_error`; `attempts >= p_max_attempts` or `p_error in ('ALREADY_ACTIVE', 'NOT_FOUND')` → `failed_at = now()`,
  `recipient = null`, `locked_until = null`; otherwise `send_after = now() + p_backoff_seconds`, `locked_until = null`; `true`. Without a
  valid claim nothing and `false` (`last_error` stays too). Order: first the parameters, only then the claim. Invalid parameters
  (`p_max_attempts` < 1, `p_backoff_seconds` < 0, or null) → 22023, and `p_error` outside the list of `last_error` (also null) → 23514, also
  without a valid claim (the function checks `p_error` itself against the same list as the CHECK, so that an error in the server code does
  not silently return `false`).

**`app.accounts`** (`create or replace view`, same options `security_barrier`, owner `app_definer` and actor filter
`(select app.is_mfa_admin())`; current definition from `db/migrations/20261021120000_account_lifecycle.sql`, with the status `blocked`,
`deactivated`, `active`, `invited` in that order): new last column `invitation` = from the user's newest `core.invitation` row
(by `created_at`, `id`): `'failed'` if `failed_at`, `'sent'` if `sent_at`, otherwise `'queued'`; null without a row or if
`status <> 'invited'` (OV-9; so also null for a blocked or deactivated account without a password). The generator adds the column
to `src/core/api/db/schema.ts`.

### Part B — no migration

- **`src/core/shared/limits.ts`** (OV-3, OV-10), next to `JOBS_INTERVAL_SECONDS` and `MAX_PURGE_BATCH`: `MAIL_MAX_ATTEMPTS = 5`,
  `MAIL_BACKOFF_SECONDS = [60, 300, 900, 3600]` (after attempts 1 to 4; the worker picks `MAIL_BACKOFF_SECONDS[min(attempts, 4) - 1]`, so
  never `undefined`), `MAIL_LEASE_SECONDS = 300`, `MAIL_CLAIM_BATCH = 10` (at most that many rows per round, each with its own claim, see the
  mail job), `MAIL_JOBS_INTERVAL_SECONDS = 5`.
- **SMTP error visible** (OV-1 a): Better Auth 1.7.7 catches an error from `sendResetPassword` and only logs it
  (`better-auth/dist/api/routes/password.mjs:82`, `context/create-context.mjs:215`). The callback is now `createSendResetPassword`
  (`src/core/api/auth/reset-password.ts:38`, configured in `src/core/api/auth/options.ts:139`) with two branches: without a credential the
  invitation via `sendInvitation`, with a credential the reset mail via `mailing.resetPassword` (plus two fail-closed errors with fixed text).
  `src/core/api/auth` sets an `AsyncLocalStorage` context around every call of `sendCoreMail` (`node:async_hooks`, no new
  dependency); the callback records an error from either branch in it, and `sendCoreMail` throws a `MailSendError` after `requestPasswordReset`
  if an error is recorded.
- **No raw SMTP error in the Better Auth log** (decision OV-13, 2026-11-29): `runInBackgroundOrAwait` logs every error the
  callback throws in full with `logger.error("Failed to run background task:", e)` (`better-auth/dist/context/create-context.mjs:215`–`:225`,
  log lines `:219` and `:223`; without a `logger` option to the console). An SMTP rejection from nodemailer often carries the recipient
  address or the envelope in `message`/`response`. That is why the callback catches every error itself and **does not throw**: within an
  `AsyncLocalStorage` context it records only that there was an error (no `message`, no `cause`, no error object) and resolves, so Better
  Auth logs nothing; outside a context (the reset link by an admin until part D is built, or an app that calls `requestPasswordReset`
  directly) it throws a new `MailSendError` without `cause` and without text from the SMTP server, so Better Auth logs at most that fixed
  message. The original error never leaves the callback. Location: a new helper `src/core/api/auth/mail-outcome.ts` (new) (the
  `AsyncLocalStorage` context, `runWithMailOutcome(work)` for `sendCoreMail` and `captureMailError(send)`, which catches and records the
  error); `createSendResetPassword` in `reset-password.ts` wraps its body in `captureMailError(…)`. No `logger` option in
  `src/core/api/auth/options.ts` (alternative, not chosen: a custom `logger.log` that sanitizes all Better Auth messages reaches further
  than this path; see "Out of scope").
- **`src/core/api/auth/invitations.ts`**: `inviteUser(auth, input, setup)` (`:35`) creates the account, registers the compensation via
  `afterRollback` (`:50`, existing) and calls `setup.beforeMail(userId)` (role, audit entry and now also the enqueue); **no**
  `requestPasswordReset` any more and no `afterCommit` for mail (`:53`–`:55` dropped). A direct call without an app transaction
  therefore no longer sends mail (see "Also affects"). `reinviteUser(auth, userId)` (`:65`) checks existence and not-active (`:71`–`:73`) and
  then deletes the old reset tokens **directly, before the route's commit** (the `deleteMany` from `replaceResetToken`, `:82`–`:88`), without
  `requestPasswordReset` and without `afterCommit`. Reason: after the commit the worker may already have claimed the new row and created a
  new token; a token delete via `afterCommit` would wipe that new token (sent with a dead link). New `sendCoreMail(auth, { kind, userId })`
  (`src/core/api/auth/core-mail.ts` (new), next to the existing `mailing.ts` for the email change) for the worker: look up the account
  (gone → `NOT_FOUND`; active for `core.invitation` → `ALREADY_ACTIVE`, OV-7; in both cases no mail), old reset tokens gone,
  `auth.api.requestPasswordReset` within `runWithMailOutcome`, `MailSendError` → `SMTP_ERROR`.
- **`src/core/api/account/actions.ts`**: the invite route also calls `select app.enqueue_mail('core.invitation', id)` in the callback
  and passes only `afterRollback`; the reinvite route calls `app.enqueue_mail('core.invitation', id)` after the service and no longer
  passes `afterCommit`. `src/core/api/account/services.ts` (`invite`, `reinvite`, the type `AccountServices`) follows the new
  shape. The revoke route stays unchanged; the reset link route changes only in part D.
- **Mail job** `core.mail` in `coreJobs` (`src/core/api/jobs/core-jobs.ts:13`), key `CORE_JOB_KEYS.mail = 3`
  (`src/core/api/jobs/lock.ts:10`, next to `purgeAuth: 1` and `purge: 2`), `intervalSeconds: MAIL_JOBS_INTERVAL_SECONDS` (field of
  `JobDefinition`, `runner.ts:18`; code in `src/core/api/jobs/mail-job.ts` (new)), per round at most `MAIL_CLAIM_BATCH` times the loop
  claim–send–mark, **one row per claim** (spec change after the spec review): (1) claim with
  `app.claim_mail(1, MAIL_LEASE_SECONDS, MAIL_MAX_ATTEMPTS)` via the `withJob` from `JobDeps` (try variant: another instance that is
  claiming at that moment makes this round skip; no row, then the round stops); (2) that row with `sendCoreMail` outside any transaction;
  (3) mark with `withJob(…, { wait: true })`
  (`src/core/api/db/with-job.ts`, OV-2 a), so marking is never skipped, with the `attempts` from the claim as `p_attempt` (OV-12);
  if marking fails anyway (timeout, database gone), the lease expires and the mail goes again (at-least-once). If marking returns `false`
  (lease expired, replaced or row gone), the job only logs the outcome `lease_lost` (no address, no error) and does nothing else. Outcomes
  as an error code from the fixed list (OV-11). Why one row per claim and no margin on the remaining lease (`MAIL_LEASE_MARGIN_SECONDS`):
  with a batch under one lease the late rows of a batch already lose their lease through the sending time of the earlier ones; per claim
  every send starts with a full lease of 300 s. A margin requires the worker to compare `locked_until` (the database clock) with the clock
  of the API process, and clock skew makes that margin unreliable; claiming per row costs only one short transaction per mail. A single
  send that takes longer than the lease (no SMTP timeouts, OV-12) can still go twice; the bound on that is `p_max_attempts` in
  `app.claim_mail`.
- **Deps of the runner**: `CoreJobDeps` (`core-jobs.ts:5`) gets `sendCoreMail: (mail: { kind; userId }) => Promise<void>`;
  `composeServer` (`src/core/api/server/compose.ts:185`) passes `(mail) => sendCoreMail(auth, mail)` next to `purgeExpired` and
  `purgeAppTables`. `sendInvitation`/SMTP stay in the config of `createAuth` (`compose.ts:176`); `src/api/server.ts` stays unchanged.
- **SMTP timeouts** (decision OV-12, 2026-11-29): none; `createSmtpMailer` (`src/core/api/mail/smtp.ts`) stays unchanged. An attempt that
  takes longer than the lease is handled by the claim identity.
- **Runbook** `docs/operations/mail-outbox.md` (new): finding failed invitations (account list), recovering ("Opnieuw uitnodigen" in
  the action menu), SMTP outage, at-least-once (a mail can go twice; only the newest link works).

### Part C — no migration

- `accountItem` (`src/core/shared/account/contracts.ts`) gets `invitation: z.enum(['queued', 'sent', 'failed']).nullable()`
  (OV-9); the list route (`src/core/api/account/accounts.ts`) reads `invitation` in the select and in `accountRow`.
- Status column (`accountStatusText`, `src/core/web/account/accounts/account-row.tsx:11`, shown in `:44`; text `copy.accounts` in
  `src/web/copy/ui.ts:107`) and notice text (`copy.inviteDialog.sent`, `src/web/copy/ui.ts:179`, used after inviting
  `src/core/web/account/accounts/accounts-page.tsx:322` and re-inviting `src/core/web/account/accounts/row-actions.tsx:133`) according to
  "Reuse and UX".

### Part D — reset link via the outbox (decision OV-14, 2026-11-29)

No migration (OV-15 (a): no new error code).

- **`src/core/api/auth/invitations.ts`**: `sendResetLink(auth, userId)` (`:95`) checks existence (`:101`–`:102`) and then deletes the old
  reset tokens **directly, before the route's commit** (the same `deleteMany` as `reinviteUser`), without `requestPasswordReset` and without
  `afterCommit`; same reason as for `reinviteUser` (part B): a token delete after the commit can wipe the token the worker just created.
- **`src/core/api/account/actions.ts`**: the reset link route keeps the status check on `app.accounts` and the audit entry
  `core.account.reset_link`, calls the service without `afterCommit` and then `select app.enqueue_mail('core.password_reset', id)`
  (already in the allowlist, OV-5; the admin with MFA who has `accounts:manage` passes step 3). Rate limit `duur` and error codes stay.
  `src/core/api/account/services.ts` (`sendResetLink`) follows the new shape.
- **`sendCoreMail`** (`src/core/api/auth/core-mail.ts` (new), part B) for `core.password_reset`: sends only for an active account, equal to
  `status = 'active'` in `app.accounts`: the user exists, has a credential account, and `blocked_at` and `deactivated_at` are null
  (read as `auth_service`, like `hasCredential` in `reset-password.ts`). Otherwise no mail and no token, and a final error:
  account gone → `NOT_FOUND`; exists but not active (invited, blocked or deactivated) → the code from OV-15. This way a
  `core.password_reset` row can never send an invitation (the callback chooses the invitation for an account without a credential).
  Then: old reset tokens gone, `requestPasswordReset` within `runWithMailOutcome`; the callback shortens the token row to
  `RESET_LINK_TTL_SECONDS` from the moment of sending (`reset-password.ts:38`, unchanged).
- **Duplicate**: two reset links for the same account while the first row is waiting give one row (step 5 of `app.enqueue_mail` applies per
  `(user_id, kind)`); a `core.password_reset` row does not count for the column `invitation` (which reads only `core.invitation`).
- **Notice** after "Link sturen": `copy` `resetLinkSent` (`src/web/copy/ui.ts:152`) gets the text from OV-16.
- **Runbook** `docs/operations/mail-outbox.md`: a reset link that does not arrive is not in the account list; recovery is sending a reset
  link again.

## Routes and error codes

No new routes, permissions or error codes.

| Method | Path | Permission | Error codes | Change |
|---|---|---|---|---|
| POST | `/api/accounts/invite` | `accounts:invite` | unchanged | mail via the outbox; success = the row is in it (B) |
| POST | `/api/accounts/:id/reinvite` | `accounts:invite` | unchanged (`NOT_FOUND`, `ALREADY_ACTIVE`) | old links invalid at once, mail via the outbox (B) |
| GET | `/api/accounts` | `accounts:read` | unchanged | field `invitation` per item (C) |
| POST | `/api/accounts/:id/reset-link` | `accounts:manage` | unchanged (`NOT_FOUND`, `ACCOUNT_INVITED`, `ACCOUNT_BLOCKED`, `ACCOUNT_DEACTIVATED`, `VALIDATION`, `RATE_LIMITED`, `FORBIDDEN`, `MFA_REQUIRED`) | old links invalid at once, mail via the outbox (D) |

An SMTP error no longer reaches the route: the route fails only if the transaction fails. `POST /api/accounts/:id/revoke-invitation`
does not change. The error code from OV-15 is only a value of `last_error`, not an error code of a route.

## Integration

n/a — no new external service; only the existing SMTP connection (`createSmtpMailer`, `src/core/api/mail/smtp.ts`), unchanged
(decision OV-12).

## Copy the shape of

- `db/migrations/20261013100000_audit_log.sql` — the policy pattern `to app_definer` with one policy per command and a delete policy on
  `app.retention_cutoff(…)` (shape of `app.audit_log`), for `app.mail_outbox`.
- `db/migrations/20261126130000_purge_expired.sql` — a function of class `job`: security definer of `app_definer`,
  `set search_path = ''`, `revoke all … from public`, `execute` only to `app_jobs`, 22023 for invalid parameters; for `app.claim_mail`,
  `app.mark_mail_sent` and `app.mark_mail_failed`.
- `src/core/api/account/actions.ts` — the invite and reinvite routes: role, audit entry and now the enqueue in the admin's transaction.

## Reuse and UX

- **Existing components:** `Table`/`TableCell` and `AsyncView` (account list; status cell in `src/core/web/account/accounts/account-row.tsx:44`),
  the menu item "Opnieuw uitnodigen" in the action menu (`src/core/web/account/accounts/row-actions.tsx`) as recovery, `Notice` for the notice
  after (re-)inviting (`src/core/web/account/accounts/accounts-page.tsx:322`, as now). No badge, no new component (decision OV-8).
- **Reuse API/database:** the route's `withUser` transaction, `withJob` (both variants) and `coreJobs`/`startJobs` (spec
  achtergrondtaken), the token deletion from `replaceResetToken`, the policy pattern `to app_definer` of `app.audit_log`, the view
  `app.accounts`, `app.retention`/`app.purge_expired` for cleanup, the test harnesses with Mailpit (`waitForMail` in
  `test/api/account-harness.ts:137`, `invitationLink` in `e2e/support/accounts.ts:93`).
- **States per screen:** account list unchanged (loading, empty, error via `AsyncView`); per invited account: queued, sent, failed;
  stale: the list does not refresh by itself (as now).
- **All visible text verbatim** (decision OV-8, 2026-11-29), plain text in the status column:

| State | Text |
|---|---|
| invited, no row (`null`) or `sent` | Uitgenodigd |
| invited, `queued` | Uitgenodigd · mail in de wachtrij |
| invited, `failed` | Uitgenodigd · mail mislukt |
| notice (`Notice`) after inviting and re-inviting; replaces "Uitnodiging verstuurd naar {email}." | Uitnodiging voor {email} staat klaar om te versturen. |
| notice (`Notice`) after "Link sturen" (part D); replaces "Resetlink verstuurd naar {email}." | "Resetlink voor {email} staat klaar om te versturen." (OV-16) |

- **Focus order and keyboard:** unchanged; no new interactive element.

## Acceptance criteria

### Part A — database

- **outbox/AC-1** — `app.mail_outbox` has RLS enabled and forced, the columns, CHECKs and indexes from part A and exactly the grants and four
  policies; `app_authenticated`, `api_user`, `auth_service` and `app_jobs` have no privilege. Test: `db/tests/mail_outbox.sql`
- **outbox/AC-2** — `mail_outbox_definer_select: …`, `mail_outbox_definer_insert: …`, `mail_outbox_definer_update: …` — as `app_definer` they
  succeed; as `app_authenticated` each fails with 42501. Test: `db/tests/mail_outbox.sql`
- **outbox/AC-3** — `mail_outbox_definer_delete: …` — as `app_jobs`, `app.purge_expired('app.mail_outbox', 1000)` deletes a row of 31 days
  and leaves a row of 29 days; `app.retention_targets()` contains `app.mail_outbox`. Test: `db/tests/mail_outbox.sql`, `db/tests/purge_expired.sql`
- **outbox/AC-4** — `app.enqueue_mail('core.invitation', id)` by an admin with MFA puts one row with `recipient` null, `attempts` 0 and `send_after` ≈ now. Test: `db/tests/mail_outbox.sql`, `test/jobs/mail-enqueue.int.test.ts`
- **outbox/AC-5** — `app.enqueue_mail` refuses: empty actor (42501), `user` and admin without MFA for a core kind (42501), kind `app.onbekend`
  (22023), unknown user (23503). Test: `db/tests/mail_outbox.sql`, `test/jobs/mail-enqueue.int.test.ts`
- **outbox/AC-6** — An enqueue in a transaction that is rolled back afterwards (e.g. by an error after the audit entry) leaves no row. Test: `db/tests/mail_outbox.sql`, `test/jobs/mail-enqueue.int.test.ts`
- **outbox/AC-7** — Duplicate: a second `app.enqueue_mail` for the same user and kind while the first row is waiting adds no row;
  if that row is in backoff (`send_after` 60 min ahead, `locked_until` null), then `send_after` is ≈ now afterwards and `attempts` unchanged; if
  the first row is claimed (`locked_until > now()`), a second row is added; if the lease has expired, it is not. Two concurrent enqueues
  (two connections) give one row. Test: `db/tests/mail_outbox.sql`, `test/jobs/mail-enqueue.int.test.ts`
- **outbox/AC-8** — `app.claim_mail` with two concurrent connections never claims a row twice (race test); `attempts` rises by 1;
  a claimed row is only claimed again after `locked_until`; a row with `send_after` in the future is not. Test: `db/tests/mail_outbox.sql`, `test/jobs/mail-claim.int.test.ts`
- **outbox/AC-9** — `app.mark_mail_sent` sets `sent_at` and clears `recipient`; calling it twice changes nothing more. Test: `db/tests/mail_outbox.sql`, `test/jobs/mail-claim.int.test.ts`
- **outbox/AC-10** — `app.mark_mail_failed` with `SMTP_ERROR` below `p_max_attempts` moves `send_after` ahead by `p_backoff_seconds`; at
  `p_max_attempts`, or with `ALREADY_ACTIVE`/`NOT_FOUND`, it sets `failed_at` and clears `recipient`; `p_error` outside the list fails
  (23514), tested with a valid claim and with an expired claim (the parameter check comes before the claim check); `p_max_attempts` 0 and
  `p_backoff_seconds` −1 fail (22023), also without a valid claim. Test: `db/tests/mail_outbox.sql`, `test/jobs/mail-claim.int.test.ts`
- **outbox/AC-11** — Claim/mark functions: class `job`, executable only for `app_jobs`; `app.enqueue_mail` class `client`. Test: `db/tests/functies.sql`
- **outbox/AC-12** — Deleting `better_auth."user"` takes that user's outbox rows with it (cascade). Test: `db/tests/mail_outbox.sql`
- **outbox/AC-13** — `app.accounts.invitation` is `queued`, `sent` or `failed` according to the newest `core.invitation` row, null for an
  active account and without a row; the view shows nothing to a `user` or an admin without MFA (existing asserts stay green). Test: `db/tests/accounts.sql`
- **outbox/AC-14** — `pnpm check:secdef`, `pnpm check:snapshot` green; `check-policies` finds every policy by name; the
  bewaarcatalogus invariant and jobs/AC-3 know the new row. Test: `db/tests/invarianten.sql`, `db/tests/purge_expired.sql`
- **outbox/AC-35** — Replaced claim: row claimed with `attempts` 1, lease artificially expired, claimed again (`attempts` 2). Then
  `app.mark_mail_sent(id, 1)` and `app.mark_mail_failed(id, 1, 'SMTP_ERROR', …)` return `false` and the row stays exactly the same (`sent_at`,
  `failed_at`, `last_error`, `send_after`, `locked_until`, `recipient`); `app.mark_mail_sent(id, 2)` returns `true` and sets `sent_at`. Also
  with `p_max_attempts` 1 the old attempt sets no `failed_at`. Test: `db/tests/mail_outbox.sql`
- **outbox/AC-36** — Expired claim without a new claim: after `locked_until` has expired, both mark functions with the old `attempts` return
  `false` and change nothing; the next `app.claim_mail` claims the row again. With a valid claim they return `true` (AC-9, AC-10); a
  second `app.mark_mail_sent` returns `false`. Test: `db/tests/mail_outbox.sql`
- **outbox/AC-45** — Attempts bounded: a row with `attempts` 5 and an expired lease is not claimed by `app.claim_mail(10, 300, 5)`
  (the function returns no row) and is then at `failed_at` with `last_error = 'INTERNAL_ERROR'`, `recipient` null and `locked_until`
  null, so that `app.accounts.invitation` shows `failed`; a row with `attempts` 5 and `locked_until` null (in backoff) also goes to
  `failed`; the same row with `attempts` 4 is claimed (`attempts` 5). An
  `app.enqueue_mail` for a row with `attempts` 5 and an expired lease adds a new row (the old one does not count as waiting).
  `p_max_attempts` 0 → 22023. The constant in step 5 of `app.enqueue_mail` equals `MAIL_MAX_ATTEMPTS` (equality test).
  Test: `db/tests/mail_outbox.sql`, `test/jobs/mail-claim.int.test.ts`

### Part B — worker and inviting

- **outbox/AC-15** — `POST /api/accounts/invite` returns 200 without any mail having gone out; afterwards there is one `core.invitation` row
  and the audit entry from the same commit; after one round of `core.mail` there is one invitation in Mailpit and the link is valid. Test: `test/api/mail-outbox.int.test.ts`
- **outbox/AC-16** — With SMTP unreachable, inviting succeeds (200); after a round the row has `last_error = 'SMTP_ERROR'`, `sent_at` null and
  `send_after` 60 s later (so the SMTP error gets through Better Auth); after SMTP recovers it is sent (ST-03: SMTP outage). Test: `test/api/mail-outbox.int.test.ts`
- **outbox/AC-17** — After 5 failed attempts `failed_at` is set, `recipient` is empty and `app.accounts` shows `failed`; "Opnieuw uitnodigen"
  puts a new row that is sent (recoverable). Test: `test/api/mail-outbox.int.test.ts`
- **outbox/AC-18** — Crash after claiming (worker stops between claim and mark): after the lease expires, a next round claims the row
  again and sends it; the mail may then have gone twice, never zero times (at-least-once). Test: `test/api/mail-outbox.int.test.ts`
- **outbox/AC-19** — With a duplicate send only the link from the newest mail works; the older one gives `INVITATION_INVALID`. Test: `test/api/mail-outbox.int.test.ts`
- **outbox/AC-20** — Two runners at once (two `startJobs` on the same database): each row is claimed once per lease, and each
  claimed row is marked (also when the other runner is claiming at that moment: waiting variant). Test: `test/api/mail-outbox.int.test.ts`
- **outbox/AC-21** — `POST /api/accounts/:id/reinvite` invalidates the previous link at once and puts a row (or reuses a waiting one,
  AC-7); `NOT_FOUND` and `ALREADY_ACTIVE` leave no row and no audit entry. Test: `test/api/mail-outbox.int.test.ts`
- **outbox/AC-22** — Re-inviting during sending: the worker has claimed row R and created the link; a reinvite deletes that link
  and puts a new row R2 (R is claimed); R becomes `sent`, R2 is sent afterwards, the list first shows `queued` and then `sent`,
  and the link from R2's mail works. Test: `test/api/mail-outbox.int.test.ts`
- **outbox/AC-34** — Re-inviting during backoff (first attempt failed with `SMTP_ERROR`, SMTP reachable again): no second
  row is added, the existing row is sent in the very next round (not only after the backoff), and the link from that mail works. Test: `test/api/mail-outbox.int.test.ts`
- **outbox/AC-23** — If the route's transaction fails after the account is created (e.g. the audit entry), there is no row, no mail and
  no account (existing: `inviteUser` deletes it). Test: `test/api/mail-outbox.int.test.ts`
- **outbox/AC-24** — A row for an account that has become active in the meantime or no longer exists: no mail, `failed_at` with `ALREADY_ACTIVE`
  or `NOT_FOUND` respectively, no new attempt. Test: `test/api/mail-outbox.int.test.ts`
- **outbox/AC-25** — No row or log line of the worker or of Better Auth contains an email address, link or token (check on table and
  log after AC-15 to AC-17; the SMTP text itself: AC-38). Test: `test/api/mail-outbox.int.test.ts`
- **outbox/AC-26** — `user` and admin without MFA on invite and reinvite: `FORBIDDEN` and `MFA_REQUIRED` respectively, no row. Test: `test/api/mail-outbox.int.test.ts`
- **outbox/AC-27** — E2E: invite → mail arrives within a few seconds (interval 5 s) → setting a password works (existing flow in
  `e2e/accounts.spec.ts`). Test: `e2e/accounts.spec.ts`
- **outbox/AC-28** — `docs/operations/mail-outbox.md` describes finding, recovering and at-least-once, and the difference between the two
  final codes: `SMTP_ERROR` (server refused or unreachable) and `INTERNAL_ERROR` (no outcome, the mail may have arrived after all; first have
  the mailbox checked, then re-invite). Test: `test/docs/mail-outbox-runbook.test.ts`
- **outbox/AC-37** — Race with an expired lease (two runners, fake mailer with configurable delay and outcome; the lease expires in the test through a short `p_lease_seconds` or by setting `locked_until` in the past): runner A
  claims, its send takes longer than the lease; runner B claims the same row and sends successfully; then A fails with `SMTP_ERROR`.
  The row stays `sent` (B), without `last_error` and without backoff; A logs `lease_lost`. Conversely (B fails, A succeeds late) the
  outcome of B stays (backoff based on `attempts` 2), and the row is sent again afterwards. Test: `test/jobs/mail-lease-race.int.test.ts`
- **outbox/AC-38** — An SMTP rejection whose text contains the recipient address (fake mailer that throws with `550 <adres>: rejected`) leads
  to `last_error = 'SMTP_ERROR'` (AC-16), and neither the Better Auth log (`console` and `logger`, captured in the test) nor that of the worker
  contains the address, the link, the token or the text of the SMTP server; Better Auth logs no "Failed to run background task" for this
  call. Unit next to the helper (`src/core/api/auth/mail-outcome.test.ts`): within a context `captureMailError` resolves and the error is
  recorded without text; outside a context it throws a `MailSendError` without `cause` and without the SMTP text. Test: `test/api/mail-outbox.int.test.ts`, `src/core/api/auth/mail-outcome.test.ts`
- **outbox/AC-46** — Slow SMTP that does accept (fake mailer whose every send takes longer than a short lease, so every mark
  returns `false`): for one row at most `MAIL_MAX_ATTEMPTS` sends go out over all rounds together; after that the row is at
  `failed_at` and no further send follows, not even after three more rounds. Test: `test/jobs/mail-lease-race.int.test.ts`
- **outbox/AC-47** — One row per claim: a round with 3 waiting rows and a fake mailer calls `app.claim_mail` with `p_limit` 1 and
  `p_max_attempts` `MAIL_MAX_ATTEMPTS`, claims the next row only after marking the previous one, and stops after `MAIL_CLAIM_BATCH` claims or at
  the first claim without a row; the backoff after attempt 5 or higher is `MAIL_BACKOFF_SECONDS[3]` (never `undefined`). Test: `src/core/api/jobs/mail-job.test.ts`

### Part C — status for the admin

- **outbox/AC-29** — `GET /api/accounts` returns `invitation` `queued`, `sent` or `failed` for an invited account and `null` for
  an active or blocked account; the response is strict (contract test). Test: `test/api/accounts.int.test.ts`
- **outbox/AC-30** — For an invited account the account list shows verbatim the text from the text table per state; for `failed`,
  "Opnieuw uitnodigen" is in the row's action menu (as for every invited account). Test: `e2e/mail-outbox.spec.ts`
- **outbox/AC-31** — After inviting and re-inviting the `Notice` shows "Uitnodiging voor {email} staat klaar om te versturen."; the text
  "Uitnodiging verstuurd naar" no longer appears. Test: `e2e/mail-outbox.spec.ts`
- **outbox/AC-32** — A `user` does not see the list (existing); the new column leaks nothing through the view. Test: `db/tests/accounts.sql`, `test/api/accounts.int.test.ts`
- **outbox/AC-33** — Axe without errors on the account list with the three states (e2e with CSP on). Test: `e2e/mail-outbox.spec.ts`

### Part D — reset link via the outbox

- **outbox/AC-39** — `POST /api/accounts/:id/reset-link` for an active `user` returns 200 without any mail having gone out; afterwards there is
  one `core.password_reset` row and the audit entry `core.account.reset_link` from the same commit, and an earlier reset link no longer works;
  after one round of `core.mail` the reset mail (kind `reset`) is in Mailpit and the link works. Test: `test/api/mail-outbox-reset.int.test.ts`
- **outbox/AC-40** — The route's refusals (`NOT_FOUND`, `ACCOUNT_INVITED`, `ACCOUNT_BLOCKED`, `ACCOUNT_DEACTIVATED`, `FORBIDDEN`,
  `MFA_REQUIRED`, `VALIDATION`) leave no row and no audit entry, and delete no tokens. Test: `test/api/mail-outbox-reset.int.test.ts`
- **outbox/AC-41** — A `core.password_reset` row for an account that was blocked, deactivated or deleted between request and sending:
  no mail and no new token row, `failed_at` with `NOT_FOUND` (deleted) or the code from OV-15 (not active) respectively, no new attempt;
  an invitation never goes out for this kind. Test: `test/api/mail-outbox-reset.int.test.ts`
- **outbox/AC-42** — The token row from a reset mail via the outbox expires at most `RESET_LINK_TTL_SECONDS` after sending; two
  reset links while the first row is waiting give one row and one mail (AC-7 for `core.password_reset`). Test: `test/api/mail-outbox-reset.int.test.ts`
- **outbox/AC-43** — With SMTP unreachable the route succeeds (200); the row gets `last_error = 'SMTP_ERROR'` and backoff, without address,
  link or text of the SMTP server in row or log; after SMTP recovers the reset mail is sent. Test: `test/api/mail-outbox-reset.int.test.ts`
- **outbox/AC-44** — After "Link sturen" the `Notice` shows the text from OV-16; the text "Resetlink verstuurd naar" no longer appears; e2e:
  send reset link → mail arrives within a few seconds → setting a new password works. Test: `src/core/web/account/accounts/account-reset-link.test.tsx`,
  `e2e/account-reset-link.spec.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| SMTP unreachable when inviting | route succeeds; worker retries after 1, 5, 15, 60 min; after 5 attempts `failed` | — (200) |
| Worker crashes between sending and marking | lease (5 min) expires, sent again; only the newest link works | — |
| SMTP call takes longer than the lease; another runner claims the row again | the slow attempt's mark changes nothing (`false`, `lease_lost` logged); the newer attempt's outcome stays (AC-35, AC-37); no SMTP timeouts (OV-12) | — |
| Lease expired, not yet claimed again, slow attempt succeeds | marking returns `false`; the row is claimed again and sent (at-least-once, AC-36) | — |
| SMTP accepts, but every send takes longer than the lease | every attempt loses its lease (`lease_lost`); after `MAIL_MAX_ATTEMPTS` claims `app.claim_mail` sets the row to `failed` with `INTERNAL_ERROR`; at most 5 sends (AC-45, AC-46) | — |
| Account blocked between the check for "active" and `requestPasswordReset` in `sendCoreMail` | the mail still goes (the check is not a lock); setting a password succeeds, logging in stays blocked (`ACCOUNT_BLOCKED`), as in accountbeheer-uitbreiding | — |
| SMTP server refuses with a text that contains the address | `SMTP_ERROR`; the text ends up in no log at all, not even that of Better Auth (AC-38) | — |
| Re-inviting twice while the row is waiting | second enqueue adds no row; one mail | — |
| Re-inviting while the row is in backoff (`send_after` up to 60 min ahead) | no new row; `send_after` becomes now, the mail goes in the next round (≤ 5 s), so that "staat klaar om te versturen" is correct (AC-34) | — |
| Re-inviting while the worker is sending that row | the current link becomes invalid, a new row is added (the claimed row does not count as waiting); the admin sees `queued` until it is sent (AC-22) | — |
| Re-inviting: tokens deleted, then the route's transaction fails | the old link no longer works and there is no new row; the route returns the error, the admin re-invites (tokens are deliberately deleted before the commit, see part B) | that of the error |
| Marking fails (database briefly gone) | lease expires, mail goes again (at-least-once) | — |
| Account deleted or invitation revoked while a row is queued | cascade deletes the row (ADR 0051 point 11); already claimed: `sendCoreMail` returns `NOT_FOUND` or a mail with a dead link still goes, and marking returns `false` (`lease_lost`) | — |
| Account active in the meantime (earlier link used) | no mail, `failed_at` with `ALREADY_ACTIVE`; list shows no invitation status (active) | — |
| Invited account blocked or deactivated | the row stays and can still be sent (setting a password succeeds, logging in does not, as in accountbeheer-uitbreiding); the list shows no invitation status (`status <> 'invited'`) | — |
| The route's commit fails after `createUser` | account without a role; no row (existing gap, ADR 0051 point 9) | `INTERNAL_ERROR` |
| Better Auth catches the SMTP error itself | the callback catches it earlier and does not throw; the `AsyncLocalStorage` context records that there was an error; worker marks `SMTP_ERROR` (AC-16, AC-38) | — |
| Row older than 30 days | cleaned up by `core.purge`; status in the list becomes null ("Uitgenodigd") | — |
| Invitation link expired after 7 days | unchanged: `INVITATION_INVALID`; recovery via re-inviting | `INVITATION_INVALID` |
| Host that scales to zero | mail goes only at the next `runJobsOnce()` (adapter, out of scope) | — |
| Reset link: account blocked, deactivated or deleted between request and sending (D) | no mail, `failed_at` with the code from OV-15 or `NOT_FOUND` respectively (AC-41) | — |
| Reset link: tokens deleted, then the route's transaction fails (D) | the old reset link no longer works, the current password keeps working, no row; the admin sends again | that of the error |
| Reset link: SMTP unreachable (D) | route succeeds; the notice says "staat klaar", not "verstuurd"; worker retries as for an invitation (AC-43); the status is not in the list, recovery is sending again | — (200) |

Alternatives for the edge case "re-inviting during sending", not chosen (decision OV-6, 2026-11-29): (b) a unique partial
index on waiting rows (the letter of OV-6 a): then the enqueue does nothing while the link of the claimed row is already gone, and the admin
sees "sent" for a dead link; (c) `reinviteUser` no longer deletes tokens (the worker does it when sending): deviates from ADR 0020,
section Gevolgen ("oude tokens weg en enqueue"); (d) marking only if the token still exists: requires token knowledge in the outbox, which
ADR 0050 point 4 excludes.

## Also affects

Protected paths (owner approval separately, per part; this spec does not give that approval):
- **Part A:** `db/tests/functies.sql` (`app.enqueue_mail` `client`; `app.claim_mail(integer, integer, integer)`, `app.mark_mail_sent(bigint, integer)`,
  `app.mark_mail_failed(bigint, integer, text, integer, integer)` `job`), new `db/tests/mail_outbox.sql`, `db/tests/accounts.sql` (column
  added: existing test with a reason in the PR), `db/tests/retention.sql` and the bewaarcatalogus invariant in `db/tests/invarianten.sql`
  (jobs/AC-3 "precies de rijen" gets `app.mail_outbox`; existing test, with a reason), and the test of `app.retention_targets()` (jobs/AC-30,
  `db/tests/purge_expired.sql`) that gets `app.mail_outbox` added.
- **Part B:** `src/core/api/auth/{invitations,reset-password,index}.ts` and new `core-mail.ts`, `mail-outcome.ts` and `mail-outcome.test.ts`;
  `src/core/api/jobs/{core-jobs,lock}.ts` and new `mail-job.ts` and `mail-job.test.ts`; `src/core/api/server/compose.ts`; `src/core/shared/limits.ts`. The waiting variant of `withJob`
  already exists; the export list of `src/core/api/db` does not change.
  Unit tests with changed behavior (with a reason in the PR): `src/core/api/auth/invitations-lifecycle.test.ts` and
  `src/core/api/auth/invitations-reinvite.test.ts` (no mail after commit any more; tokens gone before the commit), `src/core/api/auth/options-reset.test.ts`
  (the fail-closed tests `:108` and `:117` expect an error: outside a context that stays a `MailSendError` without `cause`; within a
  context the callback resolves and the error is in the context), `src/core/api/jobs/runner.test.ts` if it pins the number of core jobs.
  Integration and e2e tests that expect a mail right after inviting (changed behavior, with a reason in the PR). Whoever calls `inviteUser` or
  `reinviteUser` directly (no route, no app transaction, so no row) then calls `sendCoreMail`, preferably via one helper in the
  harnesses: `test/api/account-harness.ts`, `test/security/fixtures.ts`, `e2e/support/rate-limit.ts`, and
  `test/auth/auth.int.test.ts`, `test/auth/cookie-attributen.int.test.ts`, `test/auth/login-tracking.int.test.ts`,
  `test/api/accounts.int.test.ts`, `test/api/me.int.test.ts`, `test/api/me-tweestap.int.test.ts`, `test/api/eigen-account.int.test.ts`,
  `test/api/eigen-account-deel2.int.test.ts`, `test/api/account-blocking.int.test.ts`, `test/api/account-lifecycle.int.test.ts`,
  `test/api/rate-limit.int.test.ts`, `test/integrations/partner-step.int.test.ts` (full list at build time:
  `git grep -n -e 'inviteUser(' -e 'reinviteUser(' -- test e2e`). Whoever invites via the route (`test/api/accounts.int.test.ts`,
  `test/api/accounts-audit.int.test.ts`, `test/api/review-transactions.int.test.ts`, `test/api/account-revoke.int.test.ts`,
  `e2e/accounts.spec.ts` with `invitationLink` from `e2e/support/accounts.ts`) first runs a round of the worker (`runJobsOnce()`) or
  waits for it. `docs/framework.md` §6 (outbox, at-least-once, no token; the requirements from ST-03 "Rulebook requirements" back into the
  rulebook, R-DOC-10); `.claude/rules/api.md` (inviting via the outbox).
- **Part C:** `e2e/` (new or changed spec).
- **Part D:** `src/core/api/auth/invitations.ts` (`sendResetLink`) and `core-mail.ts` (branch `core.password_reset`); OV-15 (a) chose no
  new code, so no migration. Existing tests with changed behavior (with a reason
  in the PR): `test/api/account-reset-link.int.test.ts` and `e2e/account-reset-link.spec.ts` (the reset mail arrives only after a round of the
  worker: `runJobsOnce()` or waiting), `src/core/web/account/accounts/account-reset-link.test.tsx:137`–`:155` (notice text, OV-16). No new
  route, permission or resource, so no change in `test/security/resources.ts`; the permission test per forbidden role for the route stays
  as it is (AC-40).
  **Change of accounts/AC-16** (`docs/template/specs/accountbeheer-uitbreiding.md`, accounts/AC-16 and the edge case "Resetmail kan niet
  uit"): "dan staat de resetmail in Mailpit" becomes "dan staat er een `core.password_reset`-rij in `app.mail_outbox` en na een ronde van de
  worker de resetmail in Mailpit"; "de tokenrij verloopt uiterlijk na `RESET_LINK_TTL_SECONDS`, ook direct nadat de mail binnen is" stays,
  counted from sending; the edge case "Resetmail kan niet uit" (route 200, UI says "verstuurd") is dropped for SMTP errors (they become
  `SMTP_ERROR` with new attempts, AC-43). Reason: decision OV-14 takes the reset mail out of the synchronous path (roadmap ST-02: "do not copy a
  synchronous mail path once the outbox becomes the valid route"); the AC would otherwise describe behavior that no longer exists. The change goes
  into the PR of part D, with the Test paths of accounts/AC-16 unchanged.

Also included (the paths under `src/core/` are owner paths): `src/core/api/account/actions.ts`, `src/core/api/account/services.ts`, `src/core/shared/account/contracts.ts`, `src/core/web/account/accounts/`
(`account-row.tsx`, `accounts-page.tsx`, `row-actions.tsx`), `src/web/copy/ui.ts`, `db/ids.json`, generated `db/schema.snapshot.sql` and
`src/api/db/schema.ts`, `docs/operations/mail-outbox.md`, `docs/template/specs/audit-log.md` (edge cases about the mail in the table
Randgevallen, "mail versturen faalt na `beforeMail`" and "service slaagt, commit faalt", dropped), `CHANGELOG.md`, `docs/roadmap.md` ST-03.

## Out of scope

- App kinds with `recipient` and their own definer function (ADR 0050 point 4): the mechanism is ready, no example in the template.
- Revoking an invitation (`revoke-invitation.ts`): sends no mail and creates no token; it deletes tokens and the account, and the cascade
  takes the outbox rows with it. No change.
- The reset link by an admin is in scope, as part D (decision OV-14). Until part D is built, it stays synchronous after commit; the
  callback then leaks no SMTP text (outside a context only `MailSendError` without `cause`).
- A sending status for reset links in the account list: the column `invitation` stays for invitations only.
- Email change via the outbox (`src/core/api/auth/mailing.ts`): stays synchronous. What happens when such a mail cannot be sent, and that its SMTP
  error stays out of the log: spec [eigen-account](eigen-account.md), AC-33 to AC-38.
- A sanitizing `logger` option for all of Better Auth: unbuilt (decision OV-13, 2026-11-29).
- SMTP timeouts in `createSmtpMailer` (decision OV-12, 2026-11-29).
- Filtering on invitation status in the list (OV-9).
- Adapter for hosts that scale to zero; dashboards and alerting (ST-10).

## Open questions

### Owner decisions

**2026-10-19 (in the session, origin: instruction "neem aanbevelingen over"):** OV-1 to OV-5, OV-7, OV-9, OV-10 and OV-11 are answered with
the recommendation or, where a question names only a proposal (OV-3, OV-7, OV-9), with that proposal. For OV-7 that is `failed_at` with an
error code (no separate final status).

**2026-11-29 (in the session):** the four open points are decided, all four according to the advice:
- **OV-6:** the check in `app.enqueue_mail` (step 5, agent proposal), no unique partial index. AC-7 and AC-22 stay as they are.
- **OV-8:** plain text in the status column, no badge; the text table and the `Notice` text as in "Reuse and UX".
- **OV-12:** the claim identity `(id, attempts)` suffices; no SMTP timeouts, `createSmtpMailer` (`src/core/api/mail/smtp.ts`) stays
  unchanged.
- **OV-13:** the callback does not rethrow the error (part B, `mail-outcome.ts`). The leak on an email change (`src/core/api/auth/mailing.ts`)
  and a sanitizing `logger` option stay out of scope and get a separate spec later. For the email change that is spec
  [eigen-account](eigen-account.md), AC-37 and AC-38 (2026-12-26).

**2026-11-29 (in the session, later):** OV-14 is decided:
- **OV-14:** option (b): the reset link by an admin goes via the outbox, as a separate part D after C (`core.password_reset`); parts A–C do
  not wait for it. The owner decides the error code (OV-15) and the notice text (OV-16) at the merge of part D (decided 2026-12-01, see below).

**2026-12-01 (owner, in the session of part D):** OV-15 and OV-16 are decided, both according to the recommendation:
- **OV-15:** (a): a `core.password_reset` row for an account that is no longer active gets `last_error = 'NOT_FOUND'`; no migration.
- **OV-16:** the `Notice` after "Link sturen" reads "Resetlink voor {email} staat klaar om te versturen." (`copy.accounts.resetLinkSent`).

**Change by the main session after the spec review (2026-11-29), not an owner decision; for the owner to assess at the merge:**
- **Bounded attempts** (blocking review finding: a batch under one lease with slow SMTP gave endless duplicate mails and never
  `failed_at`): `app.claim_mail` gets `p_max_attempts`, claims only `attempts < p_max_attempts` and sets a row with an expired lease at
  or above the limit to `failed` (`INTERNAL_ERROR`) in the same transaction; the worker claims one row per claim instead of a batch (no
  margin on the remaining lease, because of clock skew); step 5 of `app.enqueue_mail` does not count a row at the limit as waiting and is one
  atomic `update … returning`; the advisory lock uses the two-key form and its own namespace. New: AC-45 to AC-47. The
  decisions OV-12 (no SMTP timeouts, `createSmtpMailer` unchanged) stand.

None of these decisions gives approval for the protected paths from "Also affects"; that follows separately, per part. The status `goedgekeurd`
is in the proposal; the merge by the owner is the decision (ADR 0046). The alternatives below stay as the origin of the choice.

### Decided (part D)

Both questions belonged to part D and were decided by the owner on 2026-12-01: OV-15 (a) and OV-16 according to the recommendation (see above).

- **OV-15 — Error code for "account no longer active" (part D).** A `core.password_reset` row for an account that exists but is no longer
  active (invited, blocked or deactivated) is definitively not sent (AC-41). Which value does `last_error` get?
  (a) reuse of `NOT_FOUND` ("no active account found"): no migration, part D stays without a schema change; (b) a new code
  `ACCOUNT_NOT_ACTIVE`: clearer in log and runbook, but part D gets a migration (extend the CHECK on `last_error` and the list in
  `app.mark_mail_failed`) and `mark_mail_failed` must treat it as final. Recommendation: (a). The admin sees the status of
  a reset link nowhere (the column `invitation` reads only `core.invitation`), and the recovery is the same in both cases: check the status of
  the account and send again.
- **OV-16 — Notice text after "Link sturen" (part D).** The current `Notice` "Resetlink verstuurd naar {email}." is no longer correct when the
  mail is still queued. Recommendation: "Resetlink voor {email} staat klaar om te versturen." (same shape as after inviting, decision OV-8). The
  confirmation dialog ("Resetlink sturen?", "Link sturen") stays unchanged.

### Origin of the choices

- **OV-14 — Reset link by an admin via the outbox?** Asked on 2026-11-29, decided on 2026-11-29: (b). `POST /api/accounts/:id/reset-link` (`resetLinkRoute`,
  `src/api/routes/accounts.ts` (withdrawn)) now sends synchronously after commit: `sendResetLink` (`src/core/api/auth/invitations.ts:95`) deletes the
  tokens via `afterCommit` and calls `requestPasswordReset`; an SMTP error stays invisible (route 200, notice "Resetlink verstuurd naar
  {email}.", accepted in accountbeheer-uitbreiding, edge case "Resetmail kan niet uit"). Roadmap ST-02 says "do not copy a synchronous mail path
  once the outbox becomes the valid route"; no ADR or spec decides whether this path falls under this spec (the previous version of this spec
  passed it on to accountbeheer-uitbreiding, which built it synchronously). Revoking sends no mail and does not fall under it.
  - (a) In this spec, part B: the reset link route calls `app.enqueue_mail('core.password_reset', id)` (already in the allowlist, OV-5);
    `sendResetLink` deletes the tokens before the commit, like `reinviteUser`; `sendCoreMail` sends for `core.password_reset` only for an
    active account. Still needs: an error code for "account no longer active" in `last_error` (or reuse of `NOT_FOUND`), a new
    `Notice` text instead of "Resetlink verstuurd naar {email}.", and new ACs (from AC-39) with a change of accounts/AC-16.
  - (b) In this spec as a separate part D after C, with the same content as (a); parts A–C do not wait for it.
  - (c) Out of scope; the reset link stays synchronous (without a leak thanks to `captureMailError`), a separate spec later.
  - Chosen: (b). It follows ST-02 without holding up parts A–C; not chosen: (a) and (c).

**Spec change 2026-10-19 after Codex review on #209:** OV-12 (claim identity in the mark functions, AC-35 to AC-37) and OV-13 (no raw
SMTP error in the Better Auth log, AC-38, AC-25 tightened) are adjustments by the architect/main session; the owner decided them on
2026-11-29 (see above).

- **OV-12 — Marking after an expired lease.** Codex review: if an SMTP call takes longer than the lease, another runner claims the row
  (`attempts` + 1), and a mark on `p_id` alone lets the slow attempt overwrite the outcome of the newer one. Chosen: claim =
  `(id, attempts)`; marking only with a valid claim of one's own (`locked_until > now()`), otherwise `false` without an error (part A). Alternatives,
  not chosen: a separate claim token (uuid column; more schema, same effect) or only `attempts` without a lease check (then an
  expired attempt can set "sent" after a re-invite that already invalidated the link). Also not chosen: SMTP timeouts below
  `MAIL_LEASE_SECONDS` (nodemailer has a default `socketTimeout` of 10 minutes, `src/core/api/mail/smtp.ts` sets no timeouts; a
  change would also affect the mails of an email change).
- **OV-13 — Raw SMTP error in the Better Auth log.** Codex review: `runInBackgroundOrAwait` logs the callback's error in full, so
  AC-25 was violated even though the worker logs only `SMTP_ERROR`. Chosen: the callback never rethrows the original error (part B).
  Not chosen: a sanitizing `logger` option for all of Better Auth. Outside this spec: the mails of an email change
  (`src/core/api/auth/mailing.ts`); spec [eigen-account](eigen-account.md), AC-37 and AC-38, applies the same solution to them.
- **OV-1 — Better Auth swallows an SMTP error.** `requestPasswordReset` calls `sendResetPassword` via `runInBackgroundOrAwait`, which catches
  every error and only logs it (`better-auth/dist/api/routes/password.mjs:82`, `context/create-context.mjs:215`). The worker therefore does not
  see an SMTP error, and ADR 0050 point 4 (retry, `failed_at`) then does not work; the current synchronous path does not fail on an SMTP error
  either. (a) the mail function records the outcome per call (e.g. `AsyncLocalStorage` in `src/core/api/auth`), `sendCoreMail` throws if it
  holds an error; (b) the worker creates the token itself (`internalAdapter.createVerificationValue` with `reset-password:` prefix and
  `INVITATION_TTL_SECONDS`) and mails itself, without `requestPasswordReset`. Chosen: (a), it stays on the ADR's path. (b) deviates from
  ADR 0050 point 4 and needs a correction.
- **OV-2 — Marking behind a try lock.** If marking runs via `withJob` with `pg_try_advisory_xact_lock`, it can be skipped while
  another instance is claiming; the row is then sent again after the lease. (a) `withJob` gets a waiting variant (`pg_advisory_xact_lock`,
  bounded by `statement_timeout`) for marking; (b) marking under its own job number with a try lock and retrying. Chosen: (a); the
  variant `{ wait: true }` was built with the spec achtergrondtaken (`src/core/api/db/with-job.ts`).
- **OV-3 — Numbers.** Chosen: `MAIL_MAX_ATTEMPTS = 5`, backoff 1, 5, 15 and 60 minutes, lease 5 minutes, 10 rows per claim.
- **OV-4 — `user_id` mandatory.** ADR 0020 leaves `not null` open. Chosen: `not null`; an app mail to a new address also belongs to an account.
- **OV-5 — `core.password_reset` in the allowlist already now.** No route used it yet; part D uses it for the reset link (OV-14). Chosen: yes (the ADR names it), with the same
  sending path.
- **OV-6 — Duplicate in the queue.** Re-inviting while a row is still waiting: (a) unique partial index, the second enqueue does nothing (the
  audit entry stays); (b) two rows, two mails. Original recommendation (a); chosen is the check in `app.enqueue_mail` (step 5), because
  with the index the admin sees "sent" for a dead link (alternatives under Edge cases).
- **OV-7 — Invitation for an account that has become active in the meantime or is gone.** Chosen: do not send; mark as `failed_at` with
  `ALREADY_ACTIVE` or `NOT_FOUND` respectively (the list shows the status only for invited accounts). Not chosen: a separate final status
  "skipped".
- **OV-8 — Texts.** The status texts and the new notice text after inviting and re-inviting ("Reuse and UX"); not chosen: a
  badge (`StatusBadge` `destructive`) for "mislukt".
- **OV-9 — Shape of the status.** Field `uitnodiging` (`wachtrij` | `verstuurd` | `mislukt` | null) only for invited accounts; no filter
  on this status (spec lijstpagina), not now. In English since the API contracts of [ADR 0116](../adr/0116-english-as-repository-language.md): `invitation` (`queued` | `sent` |
  `failed` | null).
- **OV-10 — Interval of the mail job.** At 60 s (`JOBS_INTERVAL_SECONDS`) an invitation waits up to a minute, and e2e and
  integration tests wait along. Chosen: a separate interval of 5 s for `core.mail` in `limits.ts`; integration tests call `runJobsOnce()`.
- **OV-11 — Error codes in `last_error`.** Chosen: a fixed list in core (`SMTP_ERROR`, `ALREADY_ACTIVE`, `NOT_FOUND`, `INTERNAL_ERROR`),
  no text from the SMTP server.

## Test plan

| Evidence | Kind | Location | AC |
|---|---|---|---|
| table, grants, policies by name, cascade, retention and purge | pgTAP + `check-policies` | `db/tests/mail_outbox.sql` | AC-1 to AC-3, AC-12 |
| `app.enqueue_mail`: allowlist, actor, MFA, rollback, duplicate (also concurrent) | pgTAP + integration (two connections) | same, `test/jobs/mail-enqueue.int.test.ts` | AC-4 to AC-7 |
| claim race, lease, backoff, failed, idempotent marking | pgTAP + integration (two connections) | same, `test/jobs/mail-claim.int.test.ts` | AC-8 to AC-10, AC-45 |
| bounded attempts with slow SMTP; one row per claim, backoff index | integration (fake mailer with delay, short lease) + unit | `test/jobs/mail-lease-race.int.test.ts` (new), `src/core/api/jobs/mail-job.test.ts` (new) | AC-46, AC-47 |
| marking with a replaced or expired claim: `false`, row unchanged | pgTAP (lease expired by setting `locked_until` in the past, in a rolled-back transaction) | `db/tests/mail_outbox.sql` | AC-35, AC-36 |
| function catalog | pgTAP | `db/tests/functies.sql` | AC-11 |
| view column and filter | pgTAP | `db/tests/accounts.sql` | AC-13 |
| secdef, snapshot, catalog | `pnpm check:secdef`, `pnpm check:snapshot`, `pnpm test:db` | `db/tests/invarianten.sql`, `db/tests/purge_expired.sql` | AC-14 |
| invite/reinvite via outbox, Mailpit, link valid/invalid | integration (real stack) | `test/api/mail-outbox.int.test.ts` (new) | AC-15, AC-19, AC-21, AC-23, AC-26 |
| SMTP outage (unreachable SMTP URL), 5 attempts, recovery | integration | same | AC-16, AC-17 |
| crash after claim, two runners, re-invite during sending | integration | same | AC-18, AC-20, AC-22, AC-34 |
| active/deleted account, no PII in row or log | integration | same | AC-24, AC-25 |
| race with expired lease (slow runner A, runner B succeeds or fails) | integration (two runners, fake mailer with delay, expired lease) | `test/jobs/mail-lease-race.int.test.ts` (new) | AC-37 |
| SMTP rejection with address: no text in the Better Auth or worker log; callback within and outside a context | integration + unit | `test/api/mail-outbox.int.test.ts` (new), `src/core/api/auth/mail-outcome.test.ts` (new) | AC-38 |
| e2e from inviting to password | e2e | `e2e/accounts.spec.ts` | AC-27 |
| runbook: headings finding, recovering, at-least-once | unit (reads the file) + review | `test/docs/mail-outbox-runbook.test.ts` (new) | AC-28 |
| contract, screen with three states, notice, axe | integration + e2e | `test/api/accounts.int.test.ts`, `e2e/mail-outbox.spec.ts` (new) | AC-29 to AC-33 |
| reset link via the outbox: row, tokens before the commit, refusals, non-active account, TTL from sending, duplicate, SMTP outage | integration (real stack, Mailpit, unreachable SMTP URL) | `test/api/mail-outbox-reset.int.test.ts` (new) | AC-39 to AC-43 |
| notice text and e2e reset link to new password | unit + e2e | `src/core/web/account/accounts/account-reset-link.test.tsx`, `e2e/account-reset-link.spec.ts` | AC-44 |

Gates per part: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm ratchet`, `pnpm test:unit`, `pnpm check:migrations` and
`pnpm check:secdef` (A), `pnpm test:db` and `pnpm check:snapshot` (all parts), `pnpm ui:check` (B, C, D); part D has no migration (OV-15 (a)).
