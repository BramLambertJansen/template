# 0115 — Admin overviews for audit log, mail outbox and background jobs

Status: accepted

Revised: 2026-12-22: changed by [0124](0124-account-module-in-core.md) point 8, point 7: the overviews belong to the account module in core; what is not built yet when that module exists is built there directly

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Changes [0051](0051-audit-log-en-avg.md) point 7 (a screen in the template after all) and
[0050](0050-achtergrondtaken-en-mail-outbox.md) point 4 (the admin sees more than the status of the last invitation).
Threshold: A3 (an admin reads outbox rows and restarts mails and jobs) and A4.
Decision of the owner, 2026-11-30: three overviews with a grid in the admin area; application logs not; the audit screen
separate from ST-17; one roadmap item under Next (ST-22); the admin can restart a stuck mail or job.

## Context

An admin can now not see which mails the app sent, whether a background job ran or failed, and which admin actions were
recorded. The data partly exists: `app.audit_log` (0051) and `app.mail_outbox` (0050, part A of spec mail-outbox). Job
runs are only logged to stdout; there is no table. 0051 point 7 excluded an audit screen in the template and moved it on
to ST-17 (account management as a core module). 0050 point 4 limits what the admin sees of the outbox to the invitation
status in `app.accounts`.

## Decision

1. **Three overviews.** The template gets, under the admin area, an overview of the audit log, of the mail outbox and of
   the runs of background jobs. Each is a grid with the existing kit components (table, filter bar), newest first, with
   cursor pagination. The audit log is read only; no export.
2. **Only an admin with MFA.** Each overview has its own permission; reading goes via `withUser()` and a view or function
   with a select policy `to app_definer` and the check `app.is_mfa_admin()`, like `app.accounts` (0050 point 4). No
   policy for `app_authenticated` on the source tables.
3. **No content or personal data beyond what is already allowed.**
   - Audit log: as 0051 point 7: names on reading, a deleted account shows "verwijderd account".
   - Mail: kind, account (name or "verwijderd account"), state (queue, sent, failed), attempts, error code and times.
     Never `recipient`, link, token or SMTP text; not even while the row waits.
   - Jobs: per run job name, start, end, outcome (succeeded, skipped, failed), counts and error code; no payload.
4. **Job runs are recorded.** A new table for job runs, written by `app_jobs` via a function of class `job` (0050 point
   5), with RLS, grants, pgTAP and a row in the retention catalogue (0051 point 14). Retention period and columns are set
   by the spec. Recording may not make a run fail or slow it down beyond the job's own transaction.
5. **Restarting what is stuck.** An admin with MFA can kick off again a mail or job that is stuck, with its own permission
   per kind, an audit row in the same transaction and a rate limit. What "stuck" is (e.g. failed, or a run without an end
   after a fixed time) is set by the spec.
   - Mail: a new row via `app.enqueue_mail` for the same kind and user; the old row stays as history. The rules of 0050
     point 4 apply: double check, link only on sending, no mail to an account that is no longer active.
   - Job: a request the runner picks up at its next run, under the same lock as the scheduled run (0050), so that a job
     never runs twice at the same time. The API does not run the job itself.
   - A succeeded row or run is not restarted.
6. **Application logs stay outside the app.** Log lines of API and runner go to stdout and the host; the template does
   not store them and does not show them (decision of the owner).
7. **Place and order.** Routes and screens are starter code next to account management (`src/api/routes`,
   `src/web/features`) until ST-17 takes them into the core module; ST-17 then also takes these overviews along. First
   the audit log (the data exists), then the job runs, then the mail outbox after part B of spec mail-outbox. One spec
   with a part per overview.

## Alternatives

- **Wait for ST-17 (0051 point 7):** the audit screen then hangs on a decision PR about zones that is not yet planned.
- **Also store application logs:** needs storage, a retention period and a PII filter for free text; the host already
  does this.
- **Keep the outbox visible via `app.accounts`:** shows only the last invitation, not reset mails or earlier attempts.
- **Read only, restart via a script:** the owner wants it from the admin area; a script needs database access an admin
  does not have.
- **Putting the old mail row back instead of a new row:** erases the history of attempts and clashes with the claim
  identity from spec mail-outbox.
- **Deriving job runs from stdout:** the app cannot read the host logs without a provider integration (R-PRIN-05).

## Consequences

- New permissions, routes, contracts, a migration and screens: spec before the build, risk work (roles and RLS), with a
  test per forbidden role (R-TEST-03) and a pgTAP test per policy.
- An app inherits the overviews; an app audit action (`defineAuditActions`) and an app mail kind appear without a core
  change.
- Accepted: the admin sees more metadata (who got which kind of mail when); that falls within the purpose of
  administration and is in the app's processing register (0051 point 15).
