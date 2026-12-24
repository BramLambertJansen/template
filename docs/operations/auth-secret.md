# Rotating `AUTH_SECRET`

For whoever manages the secrets of an environment. A new value in `AUTH_SECRET` alone locks out everyone with a second
factor. Better Auth has versioned secrets for this; they work today through an environment variable, without a code change.
Every effect below is pinned on a real database in `test/auth/secret-rotation.int.test.ts` (better-auth 1.7.30).

## What the secret protects

| What | How | After a rotation by this runbook |
|---|---|---|
| Session cookie | signed | every session ends; everyone signs in again |
| A sign-in waiting for its second step | signed cookie | start signing in again |
| Links of an email change (valid for 1 hour) | signed | invalid; ask for the change again |
| TOTP secrets and recovery codes (`better_auth."twoFactor"`) | encrypted | keep working, as long as the old secret stays available |
| Invitation and reset links | random token in the database | keep working |
| Passwords | hashed, without this secret | keep working |

## When

- The secret leaked or may have leaked: a log, a chat, a repository, a laptop, a former administrator.
- You have to end every session at once: the template has no other command for that.
- A planned rotation, on a schedule the app chooses.

A leaked secret together with a copy of the database, or a backup, gives usable sessions and readable TOTP secrets.
Rotating ends the sessions, but the TOTP secrets in that copy stay known: see "After a leak".

## Before you start

- The old secret. Lost? See "The old secret is gone".
- Access to the secret manager of the host, and a way to stop and start all instances of the API.
- An administrator with a working second factor who can test.
- A moment when it is fine that everyone is signed out.

## Steps

Try it in staging first. For a leak in production: go straight on.

1. Make the new secret in your own terminal, never in an agent session, and put it straight into the secret manager:

   ```bash
   openssl rand -base64 48
   ```

2. Leave `AUTH_SECRET` as it is and add `BETTER_AUTH_SECRETS` next to it, as `<version>:<secret>`:

   | Rotation | `BETTER_AUTH_SECRETS` |
   |---|---|
   | First | `1:<new>` |
   | Second | `2:<newest>,1:<previous>` |

   The first entry signs and encrypts from now on, the others only decrypt. `AUTH_SECRET` reads what was stored before the
   first rotation. Never reuse a version number and never drop an entry while rows still use it.
3. Stop **all** instances, then start them with the new variables. No rolling restart: old and new instances refuse each
   other's cookies, and an old instance answers 500 to someone who set up TOTP on a new one.
4. Check the result (next section).
5. Store both secrets wherever the app keeps its secrets for a restore: a backup from before the rotation needs the old one.

`env()` does not know `BETTER_AUTH_SECRETS`: the rules for `AUTH_SECRET` (at least 32 bytes, no demo value) are not enforced
on it, and a typing error in the **name** changes nothing without any message. Better Auth itself refuses a wrong shape, a
double version and an empty value; for a short secret it only logs a warning. So the check below is not optional.

## Check

- A browser that was signed in before the restart is signed out. Still signed in: the variable did not arrive.
- An administrator signs in with password and TOTP, with the authenticator entry they already had.
- `GET /api/ready` answers 200, and the log shows no `invalid tag` or `Secret version … not found`.

## Going back

Do not remove `BETTER_AUTH_SECRETS`: whoever set up TOTP or used a recovery code since then would get a 500. Put the old value
in front as a **new** version instead, and restart all instances: `2:<old>,1:<new>`. After a leak you do not go back; make
another new secret.

## Retiring the old secret

Signing in does not re-encrypt a TOTP secret. A row moves only when it is written again: the codes when someone uses a
recovery code or makes new codes, the TOTP secret only when someone sets up TOTP again. Count what still needs the old one,
as `app_migrator` in your own terminal:

```sql
select count(*) filter (where secret not like '$ba$%') as totp,
       count(*) filter (where "backupCodes" not like '$ba$%') as recovery_codes
from better_auth."twoFactor";
```

- Both 0, and no backup from before the rotation is kept any more: `AUTH_SECRET` may get the value of the newest version. It
  stays mandatory.
- Not 0: keep `AUTH_SECRET`. That is safe as long as the old secret did not leak together with the data.
- To retire version 1 later, count the rows that start with `$ba$1$` in the same way.

## After a leak

1. Rotate at once by the steps above; that ends every session.
2. Could someone also have read the database or a backup? Then treat every TOTP secret and recovery code in it as known.
   Administrators set up TOTP again: `pnpm admin:create --email <address> --reset-mfa`
   ([administrator runbook](eerste-admin.md)).
3. Go through [incidents](incidents.md), also for the question whether personal data leaked.

Do **not** run `admin:create` for an ordinary user: it gives the account the role admin. See "Not there yet".

## The old secret is gone

Then no stored TOTP secret or recovery code can be read; signing in with a second factor answers 500. Put a new value in
`AUTH_SECRET`, restart all instances and let administrators set up TOTP again with `--reset-mfa`. Accounts without a second
factor only sign in again; for an ordinary user with one there is no way yet ("Not there yet").

## Not there yet

- No command re-encrypts the stored TOTP secrets, so the old secret stays until everyone has set up TOTP again.
- No screen or command clears the second factor of an ordinary user without making them admin.
- `env()` does not check `BETTER_AUTH_SECRETS`.

Each is a change in sign-in and so needs its own spec and decision (R-WORK-04).
