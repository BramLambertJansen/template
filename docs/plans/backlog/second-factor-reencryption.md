# Proposal: retiring an old `AUTH_SECRET` and clearing a lost second factor

**Status:** part A is a proposal, the owner decides (bottom of this page). Part B is built as option 1: `pnpm account:recover`, spec `accountbeheer`. Belongs to
[ticket 44](framework-refactor-tickets/44-before-production-data.md); found while writing the runbook
[rotating `AUTH_SECRET`](../../operations/auth-key-rotation.md).

## Two gaps, not one

| | A. The old secret can never go | B. An ordinary user is locked out for good |
|---|---|---|
| When | after a rotation of `AUTH_SECRET` | phone lost and no recovery code left; no rotation needed |
| Who notices | the administrator, once in a while | the user, at once; in any app with real users this happens sooner than A |
| Before | the old secret stays in the environment until everyone has set up TOTP again | the only command, `pnpm admin:create --reset-mfa`, also made the account admin |

## A. Re-encrypting

Facts, from better-auth 1.7.30:

- Only two columns are encrypted: `secret` and `"backupCodes"` of `better_auth."twoFactor"`. Cookies are signed, not stored.
- `better-auth/crypto` exports `symmetricDecrypt` and `symmetricEncrypt`; the template already uses the second one
  (`src/core/api/dev/ensure-account.ts`). A key set holds the versions and the old `AUTH_SECRET` together, so one read and one write
  moves a value.
- Tried with invented secrets, outside the database: a value from before the rotation cannot be read without the old secret;
  after decrypting and encrypting again it carries `$ba$1$` and is readable with only the new one. 1,000 values took 0.14 s.
- Using a recovery code writes only when `"backupCodes"` still holds the value that was read. A re-encryption with the same condition
  never brings a used code back; at worst the user gets one error and tries again.
- Encrypted again does not mean safe again: whoever has the old secret **and** an old copy of the database keeps the TOTP secrets.
  After such a leak only a new second factor helps, as the runbook says.

| Option | For | Against |
|---|---|---|
| 1. Leave it | no code | the old secret stays needed for years; every rotation adds one |
| 2. A command, `pnpm auth:reencrypt` | finishes everyone at once, also who never signs in; no change in sign-in | about one small PR on the ultra route |
| 3. Re-encrypt at sign-in | nothing to run | changes the sign-in path, and never finishes: who stays away keeps the old secret alive |
| 4. Everyone sets up TOTP again | the only one that helps after a leak | a burden for every user; who knows a password can be first |

**Recommendation: option 2, but only when an app plans its first rotation.** Until then there is nothing to re-encrypt, and the runbook
already keeps everyone working. Sketch, for the spec that comes first:

- Reads the same `AUTH_SECRET` and `BETTER_AUTH_SECRETS` as the API; refuses without `BETTER_AUTH_SECRETS`.
- Goes through `guardDatabase` like `admin:create`: on a real database only a person in their own terminal.
- Without a flag it only counts per version; `--write` moves the rows that are not on the first version.
- Per row one statement: `update … where id = $1 and secret = $2 and "backupCodes" = $3`. No row changed: read it again, at most three times.
- Can be stopped and run again. A row it cannot read stays as it is, is counted, and gives exit code 1.
- Never prints a secret, a code or an address; the audit log gets one line with the counts.
- The runbook then ends with: run it, see 0 on the old version, wait until no backup from before the rotation is kept, remove the secret.
- Proof: an integration test next to `test/auth/key-rotation.int.test.ts`: after `--write` an app with **only** the new secret accepts
  TOTP and recovery codes from before, and a code used halfway stays used.

## B. Clearing a second factor without making someone admin

| Option | For | Against |
|---|---|---|
| 1. A command for any account, without touching the role | small: the steps exist in `scripts/admin-create.mjs` | needs whoever administers the database for every lost phone |
| 2. A button on `/admin/accounts` | an administrator helps at once | the strongest target in the app: a hijacked administrator session can strip anyone's second factor |

**Recommendation: option 1, before the first real users.** It is needed without any rotation. The command takes the locks,
the audit row and the ending of sessions and links from `--reset-mfa`, clears the password too by default (otherwise whoever knows the
password sets up their own authenticator), and never assigns a role. The administrator checks first, outside the app, that the request
really comes from that person. Option 2 can follow when the number of requests asks for it, with its own spec.

## Owner decisions

- [ ] A: build `pnpm auth:reencrypt` when the first rotation is planned (recommended), now, or never
- [x] B: build the command for ordinary accounts before the first real users: yes (25 December 2026)

Each is a change around sign-in: ultra, with its own spec (R-WORK-04).
