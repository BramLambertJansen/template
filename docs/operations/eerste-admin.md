# First admin and emergency exit

There is always a way in, but only for whoever administers the database (spec accountbeheer). There is no fixed
password in the code; locally there are the seed accounts (README).

## When

- A new environment (staging, production) has no admin yet.
- An admin has lost their password or their TOTP phone and there is no other admin who can help. If only the phone
  is lost, they first log in with a recovery code (login screen: "Gebruik een herstelcode"; ADR 0113) and then create new codes on
  `/account`. `--reset-mfa` is the way without usable codes.
- All admins have become unusable (for example blocked through the database, or without a working password). The app does not let the last counted admin be blocked, demoted or deleted (LAST_ADMIN); `admin:create` does not remove a block, so unblock such an account first through the account list or the database (clear `blocked_at`).

## Prerequisites

- Access to the environment variables of that environment: `APP_ORIGIN`, `AUTH_SECRET`, `AUTH_DATABASE_URL`, `SMTP_URL` and
  `MIGRATOR_DATABASE_URL` (only for administrators; never in the app).
- A checkout of exactly the version that runs in that environment.
- A terminal of your own, outside any agent session.

## A database that is not local or test

`admin:create` asks `Type the host name to continue, or press Enter to stop:`. Type the host name of the database, exactly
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

`--reset-mfa` revokes all existing sessions at once. With only `--reset-password` the sessions end only after
the administrator has set a new password through the mailed link; a login attempt that started with the old password
then ends too. If there is another admin with MFA, they send the link faster through `/admin/accounts` ("Resetlink sturen",
same mail). An account that never had a password (invited) gets the invitation valid for 7 days.

## Verification

- The command ends without an error (exit code 0). The message `✓ <adres>: role admin` confirms the role assignment;
  any recovery steps follow after it and must succeed too.
- For a new account the output reports `new admin account; invitation sent`.
- With `--reset-mfa` follows `2FA cleared and sessions revoked`; with `--reset-password` follows
  `link to set a new password sent`.
- The invitation and the link go out directly, not through the mail outbox: this command also runs when the API (and so the worker)
  is not running. If the mail cannot go out (SMTP), it ends with exit code 1 and the message `✗ <adres>: … could not be
  sent (SMTP)`; the role has then already been assigned. Repair `SMTP_URL` and run the command again with `--reset-password`.
- After logging in with TOTP, `/admin` opens. Without TOTP the app first asks "Tweestapsverificatie instellen".

The output and order are in [admin-create.mjs](../../scripts/admin-create.mjs).

## What the command does not do

- It sends no password and shows no link in the terminal: the link goes only to the email address.
- It creates no admin without an email; without a working `SMTP_URL` it fails.
