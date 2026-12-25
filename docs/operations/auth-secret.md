# Rotating `AUTH_SECRET`

For whoever manages the secrets of an environment. A new value in `AUTH_SECRET` alone locks out everyone with a second
factor. Better Auth has versioned secrets for this; they work today through an environment variable, without a code change.
`test/auth/secret-rotation.int.test.ts` proves on a real database what happens to sessions, TOTP and recovery codes, also when
going back. The rest of this page was read from the code of better-auth 1.7.30: check it again after an update.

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
Rotating ends the sessions, but the rest of that copy stays usable: see "After a leak".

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

A typing error in the **name** of the variable changes nothing and gives no message, so the check below is not optional.

### The API refuses the value

`env()` stops the start with a line like `BETTER_AUTH_SECRETS: entry 1: shorter than 32 bytes`, never with the value. It checks the
shape of every entry, and in staging and production also the strength of the first one (at least 32 bytes, no demo value).
How to correct it depends on whether an instance ever ran with that entry:

| Situation | Correction |
|---|---|
| No instance ran with this entry | Correct or drop that entry freely. Remove the whole variable only if no instance ever ran with it |
| It ran, and entry 1 is too short or a demo value | Never replace that secret under its own version. Put a new secret with a **new version** in front and keep the weak one behind it: `1:<weak>` becomes `2:<new>,1:<weak>`. Everyone signs in again |
| It ran, and a version is refused (in any entry) | Write the number the stored rows carry (query below), without changing the secret: `01:<secret>` becomes `1:<secret>` |

The versions in the stored rows, as `app_migrator` in your own terminal:

```sql
select distinct split_part(value, '$', 3) as version
from better_auth."twoFactor", unnest(array[secret, "backupCodes"]) as value
where value like '$ba$%';
```

No rows: any number will do. More than one number: match them to the entries by the order of your rotations; the library reads only the
leading digits of a version (`1x` and `01` are 1, `2026-12-25` is 2026).

With another correction the app starts, but whoever set up TOTP under the refused entry gets a 500. The old value is still refused, so
do not put it back; bring its **secret** back through the right row of the table. After a wrong `1:<new>` that is
`2:<new>,1:<weak>`: TOTP set up during the wrong correction is lost. An administrator sets it up again with `--reset-mfa`; for an ordinary user run
[`account:recover`](eerste-admin.md#a-user-who-lost-phone-and-recovery-codes). Leave `AUTH_SECRET` as it is. After a wrong `2:<secret>` it is
`1:<secret>,2:<secret>`, and nothing is lost.

## Check

- A browser that was signed in before the restart is signed out. Still signed in: the variable did not arrive.
- An administrator signs in with password and TOTP, with the authenticator entry they already had.
- `GET /api/ready` answers 200, and the log shows none of these: `invalid tag` (a wrong secret),
  `Secret version … not found` (an entry was dropped) and `Input string must contain hex characters in even length` (an instance
  without the variable).

## Going back

Do not remove `BETTER_AUTH_SECRETS` once an instance has run with it: whoever set up TOTP or used a recovery code since then
would get a 500. Put the old value in front as a **new** version instead, and restart all instances: `2:<old>,1:<new>`. After a
leak you do not go back; make another new secret.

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
2. Could someone also have read the database or a backup? Then the rotation is not enough. Treat all of this as known:
   - **Open invitations** (valid for 7 days): the link in the copy still works, and whoever uses it has the account. Choose
     "Opnieuw uitnodigen" for every invited account on `/admin/accounts`; that ends the old link at once.
   - **Open reset links** (valid for 1 hour): send a new one, which ends the old one, or keep the app offline for that hour.
   - **TOTP secrets, recovery codes and password hashes.** For every administrator, both flags:
     `pnpm admin:create --email <address> --reset-mfa --reset-password` ([administrator runbook](eerste-admin.md)). With only
     `--reset-mfa`, someone who cracks the password can set up their own authenticator.
   - **Ordinary users with a second factor.** For each one [`account:recover`](eerste-admin.md#a-user-who-lost-phone-and-recovery-codes):
     it ends the password and the TOTP secret at once.
   - **Ordinary users without one.** Send each a reset link ("Resetlink sturen"); the old password works until they use it.
3. Go through [incidents](incidents.md), also for the question whether personal data leaked.

Do **not** run `admin:create` for an ordinary user: it gives the account the role admin.

## The old secret is gone

Then no stored TOTP secret or recovery code can be read; signing in with a second factor answers 500. Put a new value in
`AUTH_SECRET`, restart all instances and let administrators set up TOTP again with `--reset-mfa`. Accounts without a second
factor only sign in again; for each ordinary user with one run
[`account:recover`](eerste-admin.md#a-user-who-lost-phone-and-recovery-codes).

## Not there yet

- No command re-encrypts the stored TOTP secrets, so the old secret stays until everyone has set up TOTP again.

It is a change in sign-in and so needs its own spec and decision (R-WORK-04); in the template the proposal is in
`docs/plans/backlog/second-factor-reencryption.md`.
