# Mail outbox: finding and repairing invitations

Runbook for ADR 0050 point 4 and the spec [mail-outbox](../template/specs/mail-outbox.md). Inviting and inviting again put, in
the admin's transaction, only `{kind, user_id}` into `app.mail_outbox` (`app.enqueue_mail`, `src/core/api/account/actions.ts`). The
job `core.mail` (number 3, `src/core/api/jobs/mail-job.ts`) runs every 5 s (`MAIL_JOBS_INTERVAL_SECONDS`), claims per round
at most 10 rows, each with its own lease of 5 min, creates the link only when sending (`sendCoreMail`,
`src/core/api/auth/core-mail.ts`) and marks the outcome. The row never holds an address, link, token or text of the
mail server; neither does the job's log.

## Finding a failed invitation

For an invited account the account list shows "Uitgenodigd · mail mislukt" if the last invitation has failed for good,
and "Uitgenodigd · mail in de wachtrij" as long as it is still in the queue (spec mail-outbox, part C). The list reads the column
`invitation` of `app.accounts` (`queued`, `sent`, `failed`) and shows it as `uitnodiging` (`wachtrij`, `verstuurd`, `mislukt`);
with `verstuurd` or no row it shows only "Uitgenodigd". The list does not refresh by itself.

In the database (as the owner of the migrations) the cause is in `last_error` of the user's newest `core.invitation` row:
`select attempts, send_after, sent_at, failed_at, last_error from app.mail_outbox where user_id = '<id>' order by
created_at desc limit 1`.

The job's log gives one JSON line per failed send with only the code, for example
`{"job":"core.mail","outcome":"mail_failed","error":"SMTP_ERROR"}`, and `"outcome":"lease_lost"` if a slow attempt had lost its lease
(a newer attempt then decides the outcome).

## What the final codes mean

- `SMTP_ERROR`: the mail server refused the mail or was unreachable. Nothing arrived. After 5 attempts the row is set to
  failed; repair the mail server and then invite again.
- `INTERNAL_ERROR`: the last attempt had no outcome (the lease expired or the job stopped between sending and marking), so the
  mail may still have arrived; or the worker hit an unexpected error (for example the database), and then no
  mail went out. Which of the two it was cannot be seen from the row. So first have the user's mailbox checked whether the
  invitation was received after all; only if it is not there, invite again.
- `ALREADY_ACTIVE`: the account has a password by now (an earlier link was used). No mail went out; nothing to do.
- `NOT_FOUND`: the account no longer exists. No mail went out; nothing to do.

## Repair

In the account list, choose "Opnieuw uitnodigen" in the action menu of the row. That invalidates the previous link at once and puts a
new row in the outbox; if a waiting row is still there (also one in backoff), that one goes in the next round, without a second
row. The mail goes out within a few seconds.

## SMTP outage

If the mail server is unreachable, inviting still succeeds (the route only writes the row). The job retries each row
after 1, 5, 15 and 60 minutes (`MAIL_BACKOFF_SECONDS`), 5 attempts in total (`MAIL_MAX_ATTEMPTS`); after that the row is set to failed
with `SMTP_ERROR`. If SMTP is repaired within those attempts, the mail goes out by itself at the next attempt; after that, inviting
again is needed.

## Stopping with a hanging SMTP connection

The SMTP connection has no timeouts (decision OV-12, `src/core/api/mail/smtp.ts`). If a send hangs, `stop()`
of the runner waits for that round (together with the drain of running requests) and the pools are closed only after that. Waiting and
closing fall together within one deadline of `SHUTDOWN_TIMEOUT_MS` (`src/core/api/http/serve.ts`): at the deadline the
pools close anyway and the hanging send rolls back when the process ends; if the process does not stop after that, the host stops it hard. That is safe: the claimed row is not marked, the lease expires and a next round (on this or
another instance) sends the mail again (at-least-once, below).

## At-least-once: a mail can go out twice

The outbox sends at-least-once: if the job stops between sending and marking, or a send takes longer than the lease, the
same invitation can go out twice. Each send creates a new link and clears the old one, so only the newest link
works; an older one gives "link ongeldig" (`INVITATION_INVALID`). If a user asks about a link that does not work: use the newest
mail, or invite again. At most 5 sends go out per row.

## Cleanup

`core.purge` purges rows older than 30 days (`app.retention`); the status in the list then falls back to "Uitgenodigd".

## Reset links

"Link sturen" for an active account also goes through the outbox (`core.password_reset`, spec mail-outbox, part D;
`src/core/api/account/actions.ts`, `src/core/api/auth/core-mail.ts`). A reset link that does not arrive is not shown in the account list
(the column `invitation` reads only `core.invitation`); find the row with `kind = 'core.password_reset'` in `app.mail_outbox`.
`NOT_FOUND` here also means that the account is no longer active by now (blocked, deactivated or invited again).
Repair: send a reset link again (action menu, "Link sturen"); that invalidates the previous link.
