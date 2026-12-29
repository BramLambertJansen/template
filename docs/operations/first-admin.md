# First admin and emergency exit

There is always a way in, but only for whoever administers the database (spec accountbeheer). There is no fixed
password in the code; locally there are the seed accounts (in the template `docs/app-reference.md`).

## When

- A new environment (staging, production) has no admin yet.
- An admin has lost their password or their TOTP phone and there is no other admin who can help. If only the phone
  is lost, they first log in with a recovery code (login screen: "Gebruik een herstelcode"; ADR 0113) and then create new codes on
  `/account`. `--reset-mfa` is the way without usable codes.
- All admins have become unusable (for example blocked through the database, or without a working password). The app does not let the last counted admin be blocked, demoted or deleted (LAST_ADMIN); `admin:create` does not remove a block, so unblock such an account first through the account list or the database (clear `blocked_at`).

## Prerequisites

- Access to the environment variables of that environment: `APP_ORIGIN`, `AUTH_SECRET`, `AUTH_DATABASE_URL`, `SMTP_URL`,
  `MIGRATOR_DATABASE_URL` (only for administrators; never in the app) and, if the API has it, `MAIL_FROM` with the same
  value.
- A checkout of exactly the version that runs in that environment.
- A terminal of your own, outside any agent session.

## A database that is not local or test

`admin:create` and `account:recover` ask `Type the host name to continue, or press Enter to stop:`. Type the host name of the database, exactly
as in the URL; with two different hosts (pooler and direct) it asks once per host. Anything else stops the command and
nothing changes (spec production-database-guard).

- It refuses without asking in an agent session, also a `!` command or a terminal inherited from one: open a separate
  terminal.
- Over `ssh` it needs a terminal: use `ssh -t`.
- The URL takes only the parameters `sslmode`, `sslrootcert`, `channel_binding`, `connect_timeout` and
  `application_name`, and a host name, not a remote IPv6 address. Unset `PGHOSTADDR` and `PGSERVICE`.
- Migrations go the same way, only as a step of a release (R-REL-01, R-DB-07): staging first, production from a checkout of the
  release tag that the owner approved, not of the running version. `scripts/db-migrate.sh <env file> up` (also `migrate` and
  `status`; every other command is refused there). An exported `MIGRATOR_DATABASE_URL` wins over the file.

## Steps

| Situation | Command | Then |
|---|---|---|
| New admin | `pnpm admin:create --email jij@bedrijf.nl --name "Je Naam"` | Open the mail, set a password (≥ 12 characters), log in, set up TOTP |
| Password lost | `pnpm admin:create --email jij@bedrijf.nl --reset-password` | Reset mail "Nieuw wachtwoord instellen" (link valid for 1 hour); all sessions end after the password is set |
| TOTP phone lost, no recovery code left | `pnpm admin:create --email jij@bedrijf.nl --reset-mfa` | Log in with the password, set up TOTP again |
| Both lost | `pnpm admin:create --email jij@bedrijf.nl --reset-mfa --reset-password` | First the password, then TOTP |

Locally the command reads `.env.local`; in a real environment you set the variables in the shell (not in a file in the repo).

`--reset-mfa` ends at once all sessions, login attempts waiting for their second step and open reset and invitation
links, and leaves an audit row `core.account.reset_mfa`. With both flags the old password is also unusable before 2FA is
cleared; if the reset link expires unused, run again with `--reset-password` or let another admin send one. With only
`--reset-password` nothing changes until the new password is set through the mailed link; then all of the above ends.
If there is another admin with MFA, they send the link faster through `/admin/accounts` ("Resetlink sturen",
same mail). An account that never had a password (invited) gets the invitation valid for 7 days; `--reset-mfa` alone ends
its open invitation, so send a new one with `--reset-password`. A block or deactivation is not lifted. A mailed link that
does not work: run the command again.

## A user who lost phone and recovery codes

`pnpm account:recover --email <address>` gives an account access again **without** changing its role. It always ends everything: the old
password, the second factor, sessions, waiting logins and open links. Then it mails a link to set a new password (valid for 1 hour;
an account that never had a password gets the invitation again, valid for 7 days).
After that the mailbox alone opens the account, so the check of the person comes first.

1. Try a recovery code first ("Gebruik een herstelcode" on the login screen). Is there one? Then you do not need this.
2. Check the person, outside the app. Someone who asks for this can be an impostor.
   - Reach them through a contact detail you had before the request. Never by answering the request, or with a number from it.
   - Ask whether the mailbox is still only theirs. In doubt: stop.
   - Compare the address of the account with the one you know. Someone with a session may have changed it.
3. Note who asked, how you checked it and who ran the command. The audit log has a row only when a second factor was cleared, and never by whom.
4. Run the command, with the prerequisites above:

   ```bash
   pnpm account:recover --email <address>
   ```

5. The person opens the mail, sets a password and signs in. Then they set up TOTP and new recovery codes on `/account`; for an admin that is
   mandatory, for a user a strong advice.

- `no account with this address`: nothing was changed; check the address.
- A line that the account is blocked or deactivated: the command ran, but signing in works only after an administrator lifts that.
- A mail that does not arrive, a link that expired, or `stopped halfway`: fix the cause and run the same command again. `✓ link … sent` but still
  no mail, and then `no account with this address`? The address changed or the account is gone: stop and check the person again. A new run also ends a
  password the person set in the meantime.
- The person no longer has the mailbox: this command cannot help; the link goes only to the address of the account.

### A request that turns out to be false

The attacker then reads the mailbox, so a new link alone lets them in again.

1. Block the account on `/admin/accounts`; its sessions end at once. Then compare its address with the one you know. Did it change? Then a new link
   goes to the attacker: do not run the command, the account stays blocked. Is it the only administrator? The app does not block that one: first make another
   administrator with `admin:create`, on an address you trust, and let them block this one.
2. Reach the real person through the contact detail you know. Run `account:recover` again only once they confirm that the mailbox is theirs alone again.
   Can they not get it back? Then the account stays blocked.
3. Unblock only after they confirm, through that same contact detail, that they set the new password themselves. Link expired? Run
   the command again, still blocked.
4. Go through [incidents](incidents.md): personal data may have leaked.

## The mail server check

Before any connection `admin:create` and `account:recover` refuse when `APP_ORIGIN` or a database is not local while `SMTP_URL` points to a
local mail server (`localhost`, `127.*`, `[::1]`, `0.0.0.0`, `mailpit`, `test-mailpit`): a variable that the shell does
not set can come from `.env.local`. A real mail server on the same machine or behind a tunnel: use its full host name.

To a mail server that is not local they demand TLS, also when the target is local: without STARTTLS (or with
`smtps:`, without TLS) or with a certificate that does not match, the mail does not go out, and `SMTP_URL` may hold no `?`
or `#` (write them as `%3F` and `%23` in a user name or password). A local mail server may do without TLS and have a
query, except `service`.

The sender is `MAIL_FROM`, otherwise `no-reply@<host of APP_ORIGIN>`. It must be one plain address, without a name; the
command refuses another value before any connection.

## Verification of `admin:create`

- The command ends without an error (exit code 0). The message `✓ <adres>: role admin` confirms the role assignment;
  any recovery steps follow after it and must succeed too.
- For a new account the output reports `new admin account; invitation sent`.
- With both flags follows `✓ old password disabled; sessions, waiting logins and open password links ended.` (not for
  an account without a password).
- With `--reset-mfa` follows `✓ 2FA cleared; sessions, waiting logins and open password links ended; at the next login the
  admin sets up TOTP again.`; with `--reset-password` follows `link to set a new password sent`.
- A `✓` appears only when its step is complete. On `✗ <adres>: stopped halfway; …` (exit code 1, followed by the error
  class and code or the reason) fix the cause and run the same command again.
- The invitation and the link go out directly, not through the mail outbox: this command also runs when the API (and so the worker)
  is not running. If the mail cannot go out (SMTP), it ends with exit code 1 and the message `✗ <adres>: … could not be
  sent (SMTP)`; the role has then already been assigned. Repair `SMTP_URL` and run the command again with `--reset-password`.
- After logging in with TOTP, `/admin` opens. Without TOTP the app first asks "Tweestapsverificatie instellen".

The output and order are in [admin-create.mjs](../../scripts/admin-create.mjs) and [recovery-steps.mjs](../../scripts/db/recovery-steps.mjs).

## What `admin:create` does not do

- It sends no password and shows no link in the terminal: the link goes only to the email address.
- It creates no admin without an email; without a working `SMTP_URL` it fails.
