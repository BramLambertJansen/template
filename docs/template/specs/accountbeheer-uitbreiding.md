---
status: approved # door de agent onder mandaat van de eigenaar (2026-10-11), open vragen volgens de aanbeveling; bevestigd door de eigenaar (2026-11-23)
namespace: accounts
---

# Account management, extension: blocking, revoking an invitation, reset link and recovery codes

> Approved by the agent under the owner's mandate (2026-10-11). Every open question is decided according to the recommendation
> with it; see `docs/reviews/2026-10-11-keuzes-agent.md`. The owner has confirmed this (2026-11-23).

Leave out no heading; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

## Goal

An admin with MFA blocks and unblocks accounts, revokes an open invitation and sends a reset link; a user with TOTP
has recovery codes, so that a lost phone can be solved not only through `pnpm admin:create` (roadmap phase 1, part 3e). Builds on spec
[accountbeheer](accountbeheer.md); the AC numbers therefore continue from AC-11.

## Roles and who sees what

| Role | Sees | May |
|---|---|---|
| `user` | nothing new; with TOTP: section "Herstelcodes" on `/account` (spec [eigen-account](eigen-account.md)) | create and use own recovery codes |
| `admin` (MFA) | in `/admin/accounts` per row the menu "Acties"; status "Geblokkeerd" | block, unblock, revoke an invitation, send a reset link; own recovery codes |
| blocked account | `/login` with the ordinary login error "E-mailadres of wachtwoord klopt niet." (OV-5) | nothing |

- An admin cannot block himself; the last active, unblocked admin cannot be blocked or demoted (`LAST_ADMIN`, OV-7).
- Blocking works immediately: `authGateway.getSession` refuses every session of a blocked account, also a session that came into being during the blocking.

## Data changes (with grants)

According to the recommendation of OV-1 (one new migration; protected-path changes under "Also affects"):

- **`better_auth."user".blocked_at timestamptz null`** via Better Auth `user.additionalFields` (`input: false`, column name `blocked_at`),
  by `auth generate` in the migration. Better Auth reads the field along with every session lookup; only the function below writes it.
- **Grants to `app_definer`** (allowlist in `db/tests/invarianten.sql` added): `select (blocked_at)` and `update (blocked_at)` on `better_auth."user"`.
  No grant on `better_auth.session`: revoking sessions goes through Better Auth (ADR 0043 excludes sessions for `app_definer`).
- **`app.set_account_blocked(p_user_id text, p_blocked boolean) returns void`** — `security definer`, owner `app_definer`, `search_path = ''`,
  execute to `app_authenticated`, class `client` in the function catalogue. Requires `app.is_mfa_admin()` (otherwise 42501), refuses `p_user_id =
  app.current_user_id()` (`OWN_ACCOUNT`) and an account without a credential (`ACCOUNT_INVITED`), takes the advisory lock of the last-admin rule,
  fails with `LAST_ADMIN` when no active, unblocked admin remains, and sets `blocked_at`.
- **`app.user_roles_keep_one_admin()`** (new migration, `create or replace`): counts only admins with a credential account and `blocked_at is null`
  (now an invited admin counts, who cannot log in; OV-7).
- **`app.accounts`** (`create or replace view`): status `blocked` when `blocked_at` is set, before `active`/`invited`.
- **Recovery codes**: column `backupCodes` already exists (table `twoFactor`, plugin two-factor); 10 codes, stored encrypted (the plugin's default).

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|
| POST | `/api/accounts/:id/block` → `null` | `accounts:manage` | `NOT_FOUND`, `OWN_ACCOUNT`, `ACCOUNT_INVITED`, `LAST_ADMIN`, `FORBIDDEN`, `MFA_REQUIRED` |
| POST | `/api/accounts/:id/unblock` → `null` | `accounts:manage` | `NOT_FOUND`, `FORBIDDEN`, `MFA_REQUIRED` |
| DELETE | `/api/accounts/:id/invitation` → `null` | `accounts:invite` | `NOT_FOUND`, `ALREADY_ACTIVE`, `FORBIDDEN`, `MFA_REQUIRED` |
| POST | `/api/accounts/:id/reset-link` → `null` | `accounts:manage`, `rateLimit: 'duur'` (sends mail) | `NOT_FOUND`, `ACCOUNT_INVITED`, `ACCOUNT_BLOCKED`, `ACCOUNT_DEACTIVATED`, `VALIDATION`, `RATE_LIMITED`, `FORBIDDEN`, `MFA_REQUIRED` |
| POST | `/api/auth/two-factor/generate-backup-codes` `{ password }` (Better Auth) | logged in with TOTP, session `mfa` | `WRONG_PASSWORD`, `MFA_REQUIRED`, `RATE_LIMITED` |
| POST | `/api/auth/two-factor/verify-backup-code` `{ code }` (Better Auth) | half logged in (no session) | `INVALID_BACKUP_CODE`, `VALIDATION`, `RATE_LIMITED`; from the plugin also `INVALID_TWO_FACTOR_COOKIE`, `TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE`, `ACCOUNT_TEMPORARILY_LOCKED`, `CONFLICT`; from ADR 0052 `ACCOUNT_DEACTIVATED`, `UNAUTHENTICATED` (web: see Recovery codes) |
| POST | `/api/auth/sign-in/email`, `/two-factor/verify-totp`, `/two-factor/verify-backup-code` (existing and new) | — | added: `ACCOUNT_BLOCKED` (server; at login the web shows `INVALID_CREDENTIALS`, for a recovery code `INVALID_BACKUP_CODE`) |

- **Blocking without the admin plugin** (ADR 0043 rejected it; OV-1): (1) `app.set_account_blocked` in the transaction of the route; (2) then
  `ctx.services.sessions.revokeAll` (`internalAdapter.deleteUserSessions`), cleaning up; (3) the guarantee: `authGateway.getSession` sees
  `user.blockedAt` (additional field, comes along with the session, no extra query), deletes the session and returns no session, as with the absolute
  7 days. A login between (1) and (2) is dead this way too. `databaseHooks.session.create.before` refuses new sessions (login, TOTP, recovery code,
  invitation, dev login) with `new APIError('FORBIDDEN', { code: 'ACCOUNT_BLOCKED' })`; an ordinary `Error` in a database hook becomes a 500.
- **Revoking an invitation** through `ctx.services.invitations.revoke`, in one transaction on the pool of `auth_service` (`src/core/api/auth`, the same
  exception as Better Auth itself): first open `reset-password:*` tokens gone, then `select … for update` on the user row (the same
  lock order as accepting; the reverse gave a deadlock through a second pool connection that Postgres does not see), credential present →
  `ALREADY_ACTIVE`, otherwise delete the user (cascade on `user_roles`). Accepting at the same time: credential first → `ALREADY_ACTIVE`;
  revoking first → `INVITATION_INVALID` (token gone, `USER_NOT_FOUND`, or the new `databaseHooks.account.create.before`, only for
  `providerId = 'credential'`, reads the user with `select 1 from better_auth."user" where id = $1 for key share` on the pool of `auth_service`:
  that read waits for an open revocation and then does not find the user → `APIError` `BAD_REQUEST` `INVALID_TOKEN`, also when the revoking began
  during the hashing). Only a revocation that locks and commits between the end of that read and the insert still gives a 23503 (500); accepted.
  Build: the pool is in the closure of `createAuth`; `createAuth` hangs `revokeInvitation` on `Auth`, like `claimOnce`
  (`src/core/api/auth/auth.ts`); `invitations.ts` and `src/api/services.ts` call it. The hook read builds `createAuthOptions` from its
  `database` parameter in the database hooks, like `createClaimOnce(database)`. The same pool, not a second one.
  `:id` via `accountIdInput` (contract, min 1, max `MAX_ID_LENGTH`), validated by `defineRoute` before the handler; invalid → `VALIDATION`.
  Order in the route, like `reinviteRoute`: first the audit row `core.account.revoke` in the route transaction, then the service. If the
  route commit fails after the service, the account is gone without an audit row (known gap, as with inviting; ADR 0051, R-DB-15).
- **Reset link** through `ctx.services.invitations.sendResetLink`: old `reset-password:*` tokens gone (like `reinviteUser`), then
  `auth.api.requestPasswordReset` server-side (`/request-password-reset` stays closed, ADR 0043). Better Auth creates the row with 7 days and waits for
  `sendResetPassword` before the answer; so `sendResetPassword` itself sets the TTL, before the mail. `sendResetPassword` reads on the pool of
  `auth_service` (the `database` parameter of `createAuthOptions`, like `createInviteeGuard`) whether there is a credential account
  (`select 1 from better_auth.account where "userId" = $1 and "providerId" = 'credential'`). If so: `update better_auth.verification set
  "expiresAt" = least("expiresAt", now() + RESET_LINK_TTL_SECONDS) where identifier = 'reset-password:' || token`; if that gives no row, then no
  mail and an error (fail-closed); then the reset mail to `/uitnodiging?token=…&soort=reset`. If not: the invitation (7 days) as now.
  Reset mail in core next to the mails of the email change (`src/core/api/mail/`, through `createMailing` with `appName`); without `sendMail` the branch
  with a credential gives an error, no fallback to the invitation. On use `revokeSessionsOnPasswordReset` revokes the sessions, and an after hook on
  `/reset-password` for an account that already had a credential raises `session_version` with an update on the pool of `auth_service`
  (like revoking; Better Auth rows fall under `src/core/api/auth`, R-LAYER-05; no migration) (owner, 26 November 2026), so that a login attempt that began with the old password (snapshot of ADR 0052) lapses. A reset changes only the
  password: TOTP and recovery codes stay, and logging in still asks for the second step afterwards.
  Order in the route like `reinviteRoute`: status from `app.accounts`, audit row `core.account.reset_link` in the route transaction, then
  `services.invitations.sendResetLink(id)`: tokens gone before the commit; then `app.enqueue_mail('core.password_reset', id)` and the worker creates the link and sends it (mail-outbox, part D). `:id` via `accountIdInput`.
- **RLS safety net:** revoking and reset link run as `auth_service`, outside RLS. The route first reads in its transaction the row from `app.accounts`
  (only for an admin with MFA): no row → `NOT_FOUND`. Revoking: `invited` → the service (which tests again for a credential with `for update`);
  `active`, `blocked`, `deactivated` → `ALREADY_ACTIVE`. Reset link: `invited` → `ACCOUNT_INVITED`, `blocked` → `ACCOUNT_BLOCKED`,
  `active` → the service; `deactivated` → `ACCOUNT_DEACTIVATED` (owner, 26 November 2026: activate first, then the link).
- **Recovery codes**: `/two-factor/verify-backup-code` and `/two-factor/generate-backup-codes` out of `disabledPaths`; `/view-backup-codes` stays closed.
  `/two-factor/enable` already returns 10 codes: the enrolment screen shows them. Hooks (a test per rule): before `generate-backup-codes`: an own
  rule, not through `MFA_PATHS` (which requires `revokeOtherSessions`): session present and with TOTP not `mfa` → `MFA_REQUIRED` (Better Auth only requires
  a session and a password); before `verify-backup-code`: a full session (then the plugin counts no attempts), or `disableSession` or
  `trustDevice` present and not `false` → `VALIDATION` (unlike `/verify-totp`, which keeps `TRUST_DEVICE_DISABLED`); after: `mfa`, like
  `/verify-totp`. Decision: [ADR 0113](../adr/0113-herstelcodes-voor-totp.md).
  Logging in with a recovery code is a login like `/verify-totp`: the login rules of ADR 0052 (`src/core/api/auth/account-lifecycle.ts`:
  `prepareChallenge` with the snapshot of `session_version` from `/sign-in/email`, `completeLogin` with `last_login_at`) also apply to
  `/two-factor/verify-backup-code`.
  Single-use also with two simultaneous requests: the lasting single use comes from the plugin (compare-and-swap on `backupCodes`); a claim
  only decides the race. The claim (`backup-code:` plus sha256 of user and code, only when the code has the form `^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$`,
  otherwise no claim and the plugin refuses) runs after the checks on the session, `trustDevice` and `disableSession`, only for an HTTP request
  with a valid challenge (like `attemptUserId` in `totp-claim.ts`), with TTL `TOTP_REUSE_BLOCK_SECONDS`, also for a wrong code. A claimed
  code gives `INVALID_BACKUP_CODE`, the same answer as a wrong one. If the request fails after the claim without the plugin using up the code
  (for example the attempt limit), that valid code is unusable until the end of the TTL (accepted).
  Web: `enableTotp` returns `{ totpURI, backupCodes }`; the codes are only in the state of the component (no storage) until after the first correct
  TOTP code; then the screen "Herstelcodes"; "Ik heb ze bewaard" calls the existing completion (continue to the app). `GET /api/me`
  gets the field `twoFactor` (boolean, from `twoFactorEnabled` of the session user); the section "Herstelcodes" on `/account` is shown
  only with `twoFactor: true`, whatever the role (owner, 26 November 2026). On `/account`
  the list after "Nieuwe herstelcodes maken" replaces the form in the section; after "Ik heb ze bewaard" the form comes back. `authErrorCode`
  step `verifyBackupCode`, like `verifyTotp`: `INVALID_TWO_FACTOR_COOKIE` → `UNAUTHENTICATED` (back to login), every other error →
  `INVALID_BACKUP_CODE`; step `generateBackupCodes`: `INVALID_PASSWORD` → `WRONG_PASSWORD`, `MFA_REQUIRED` stays.

## Integration

n/a — no external service; only Better Auth within the own API.

## Copy the shape of

n/a — built before this heading was in the template; the shape follows `docs/gouden-pad.md` (accountbeheer).

## Reuse and UX

- **Existing components:** `Table`, `DropdownMenu` (menu "Acties" per row), `ConfirmDialog` (block, revoke an invitation, reset link),
  `Notice`, `Form`/`FormField`, `Input`, `Button`, `Section`, `CenteredCard`; the reset screen is the invitation page itself: `/uitnodiging?token=…&soort=reset` (owner, 26 November 2026: no new
  public route, R-EXC-03 stays unchanged). The search schema of `/uitnodiging` gets `soort: 'uitnodiging' | 'reset'` (default
  `uitnodiging`); title, error code and message after success follow `soort`, also with a missing token. A token of the one kind technically works on
  the other screen (the same Better Auth token); only the text and the error code differ.
- **States per screen:** actions: dialog open, busy (`busy`, closing blocked), success (dialog closed, `Notice` above the table), error (`Notice` in the dialog).
  Recovery codes: shown once after creating; busy; error per field. Recovery code at login: like the TOTP screen. Loading/empty: unchanged. Stale: n/a.
- **All visible text verbatim:**

| Place | Text |
|---|---|
| Accounts | status "Geblokkeerd"; menu button per row with accessible name "Acties voor {naam}"; items: active "Resetlink sturen", "Blokkeren", "Deactiveren" (in that order); blocked "Deblokkeren"; invited "Opnieuw uitnodigen", "Uitnodiging intrekken" (own row: no "Blokkeren" and no "Resetlink sturen"; own password through `/account`; the API does allow a reset link for the own account, owner 26 November 2026) |
| Block (ConfirmDialog) | title "{naam} blokkeren?"; text "{naam} wordt direct overal uitgelogd en kan niet meer inloggen tot je het account deblokkeert."; buttons "Blokkeren", "Annuleren"; success "{naam} is geblokkeerd." |
| Unblock (directly, no dialog) | success "{naam} is gedeblokkeerd." |
| Revoke an invitation (ConfirmDialog) | title "Uitnodiging intrekken?"; text "De link aan {email} werkt niet meer en het account verdwijnt uit de lijst."; buttons "Intrekken", "Annuleren"; success "De uitnodiging aan {email} is ingetrokken."; error `ALREADY_ACTIVE` in the dialog "Dit account is inmiddels actief; de uitnodiging is al gebruikt." (own text, `copy.accounts.revokeDialog`; the general text stays for re-inviting) |
| Reset link (ConfirmDialog, not red) | title "Resetlink sturen?"; text "{naam} krijgt een mail met een link om een nieuw wachtwoord in te stellen. Het huidige wachtwoord blijft werken tot dan."; buttons "Link sturen", "Annuleren"; success "Resetlink voor {email} staat klaar om te versturen." (mail-outbox/OV-16); error `ACCOUNT_DEACTIVATED` in the dialog "Dit account is gedeactiveerd. Activeer het eerst." (own text, the general one stays the login error) |
| Reset mail | subject "Nieuw wachtwoord instellen voor {appnaam}"; text "Een beheerder heeft een link voor je aangevraagd om een nieuw wachtwoord in te stellen. De link is 1 uur geldig."; button "Wachtwoord instellen" |
| `/uitnodiging?soort=reset` | title "Nieuw wachtwoord instellen"; fields and button as `/uitnodiging`; after success to `/login?gewijzigd=true`, and `/login` then shows in the existing `Notice` "Je wachtwoord is gewijzigd. Log in om verder te gaan." |
| Show recovery codes (after enrolling or creating again) | heading "Herstelcodes"; explanation "Bewaar deze codes op een veilige plek. Elke code werkt één keer, als je je authenticator-app niet bij de hand hebt. Je ziet ze maar één keer."; button "Ik heb ze bewaard" |
| Recovery codes on `/account` | section heading "Herstelcodes"; explanation "Nieuwe codes maken maakt de oude ongeldig."; field "Wachtwoord"; button "Nieuwe herstelcodes maken" |
| TOTP screen | link "Gebruik een herstelcode"; title "Herstelcode"; explanation "Voer een van je herstelcodes in."; field "Herstelcode"; button "Bevestigen"; back "Gebruik je authenticator-app" |
| Error texts | `OWN_ACCOUNT` "Dit kan niet bij je eigen account."; `ACCOUNT_INVITED` "Dit account is nog niet actief. Nodig opnieuw uit of trek de uitnodiging in."; `ACCOUNT_BLOCKED` (only in the admin list) "Dit account is geblokkeerd. Deblokkeer het eerst."; `RESET_LINK_INVALID` "Deze link is verlopen of al gebruikt. Vraag een beheerder om een nieuwe."; `INVALID_BACKUP_CODE` "Deze herstelcode klopt niet of is al gebruikt."; `WRONG_PASSWORD` from spec eigen-account |

- **Focus order and keyboard:** menu "Acties" with the arrow keys, Esc closes (focus back on the button); `ConfirmDialog` starts on "Annuleren", after closing
  back on the menu button of the row (or on the table, the focusable region "Accounts", when the row is gone; if the list is empty after that, on the button
  "Account uitnodigen"); the dialog and its error state do not hang on the row, also not when a status filter removes the row after the refetch; recovery codes as a list, the button "Ik heb ze bewaard" gets the focus only after the list.

## Acceptance criteria

- **accounts/AC-11** — Given an admin with MFA and an active `user` with two sessions, when the admin confirms "Blokkeren", then both sessions
  give 401 on the next request, the status is "Geblokkeerd" and the `user` sees "E-mailadres of wachtwoord klopt niet." at login.
  Test: `test/api/account-blocking.int.test.ts`, `e2e/account-blocking.spec.ts`
- **accounts/AC-12** — Given that blocked account, when the admin chooses "Deblokkeren", then the `user` can log in again and the status is "Actief".
  Test: `test/api/account-blocking.int.test.ts`, `e2e/account-blocking.spec.ts`
- **accounts/AC-13** — Given two admins of which one is blocked, when something blocks or demotes the other, then that fails with `LAST_ADMIN`.
  Test: `db/tests/account_blocking.sql`
- **accounts/AC-14** — Given an admin, when he views his own row, then "Blokkeren" is not in the menu, and the API refuses with `OWN_ACCOUNT`.
  Test: `test/api/account-blocking.int.test.ts`, `e2e/account-blocking.spec.ts`
- **accounts/AC-15** — Given an invitation, when the admin confirms "Intrekken", then the account disappears from the list, the link gives
  `INVITATION_INVALID` and the same address can be invited again. Test: `test/api/account-revoke.int.test.ts`,
  `e2e/account-revoke.spec.ts`, `src/web/features/accounts/account-revoke.test.tsx`
- **accounts/AC-16** — Given an active `user`, when the admin sends a reset link, then there is a `core.password_reset` row in `app.mail_outbox` and after a
  round of the worker the reset mail in Mailpit (an earlier link no longer works; mail-outbox/AC-39); after setting a new password the old sessions are gone and only the new password works; the token row expires
  at the latest after `RESET_LINK_TTL_SECONDS`, also right after the mail has arrived; a login attempt that began with the old password before the reset
  gives no session after the reset. Test: `test/api/account-reset-link.int.test.ts`, `e2e/account-reset-link.spec.ts`,
  `src/web/features/accounts/account-reset-link.test.tsx`
- **accounts/AC-17** — Given an admin who sets up TOTP, when the code is correct, then he sees 10 recovery codes; with one of them (instead of TOTP)
  he gets an MFA session, and the same code no longer works after that (`INVALID_BACKUP_CODE`). Test: `e2e/backup-codes.spec.ts`,
  `test/auth/backup-codes.int.test.ts`
- **accounts/AC-18** — Given a user with TOTP on `/account`, when he creates new recovery codes with his password, then the old ones no longer work.
  Test: `e2e/backup-codes.spec.ts` (with an admin: `/account` has no TOTP enrolment yet), `test/auth/backup-codes.int.test.ts`
- **accounts/AC-19** — Given a `user` or an admin without MFA, when he calls one of the four new account routes, then `FORBIDDEN` / `MFA_REQUIRED`.
  Test: `test/api/account-blocking.int.test.ts` (block, unblock), `test/api/account-revoke.int.test.ts` (revoke),
  `test/api/account-reset-link.int.test.ts` (reset link)
- **accounts/AC-20** — Given a half logged-in user, when he sends a recovery code with `trustDevice: true` or `disableSession: true`,
  then `VALIDATION`, no session and no trust-device cookie; with a full session `verify-backup-code` is refused too.
  Test: `test/auth/backup-codes.int.test.ts`
- **accounts/AC-21** — Given a TOTP user with a session of strength `password`, when he calls `generate-backup-codes`, then
  `MFA_REQUIRED` and the old codes stay valid. Test: `test/auth/backup-codes.int.test.ts`
- **accounts/AC-22** — Given a blocked account with a session that came into being after the blocking (in the test directly through
  `internalAdapter.createSession`), when that session makes a request, then 401 and the session row is gone.
  Test: `test/api/account-blocking.int.test.ts`
- **accounts/AC-23** — Given a blocked account, when it logs in with the correct password, then Better Auth answers with a 4xx and
  code `ACCOUNT_BLOCKED` (not a 500), and the web shows the ordinary login error. Test: `test/api/account-blocking.int.test.ts`,
  `e2e/account-blocking.spec.ts`
- **accounts/AC-24** — Given one active admin and an invited admin, when something demotes or blocks the active admin, then `LAST_ADMIN`.
  Test: `db/tests/account_blocking.sql`
- **accounts/AC-25** — Given a half logged-in user with recovery codes, when two requests send the same valid recovery code to
  `verify-backup-code` at the same time, then exactly one gets a session and the other `INVALID_BACKUP_CODE`. Test: `test/auth/backup-codes.int.test.ts`
- **accounts/AC-26** — Given a user with recovery codes, when he logs in with a recovery code, then `last_login_at` is updated as after
  TOTP; if his `session_version` was raised after the password step, then `UNAUTHENTICATED` and no session; if his account was deactivated after the password step,
  then `ACCOUNT_DEACTIVATED` and no session (ADR 0052). Test: `test/auth/backup-codes.int.test.ts`
- **accounts/AC-27** — Given a logged-in user, when he requests `GET /api/me`, then `twoFactor` is `true` with TOTP and `false` without,
  also for a `user` without an admin role; and `/account` shows the section "Herstelcodes" only with `twoFactor: true`.
  Test: `test/api/me-tweestap.int.test.ts`, `src/web/account-herstelcodes.test.tsx`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Blocking an account that is already blocked, unblocking an active one | no error, nothing changes (idempotent) | — |
| Blocking or a reset link for an invited account | refused; revoke or re-invite | `ACCOUNT_INVITED` |
| Reset link for a blocked account | refused | `ACCOUNT_BLOCKED` |
| The last two unblocked admins block each other at the same time | exactly one succeeds | `LAST_ADMIN` |
| Logging in during the blocking | the session may come into being, but the next request gives 401 | `UNAUTHENTICATED` |
| Revoking while the invitee accepts at the same time | exactly one succeeds (see Routes; remaining window: 500) | `ALREADY_ACTIVE` or `INVITATION_INVALID` |
| Revoking an account that has meanwhile become active, blocked or deactivated | refused | `ALREADY_ACTIVE` |
| Re-inviting and revoking at the same time | a mail with a dead link may still arrive; the token row (no FK) expires by itself | `INVITATION_INVALID` |
| Revoking: the service commits, the route commit fails | account gone without the audit row `core.account.revoke`; known gap as with inviting (ADR 0051) | `INTERNAL_ERROR` |
| Unknown or already deleted account | refused | `NOT_FOUND` |
| Blocked or deactivated account with an open invitation or reset link (also when it happened between the status check and the mail) | setting the password succeeds, logging in does not | `ACCOUNT_BLOCKED` / `ACCOUNT_DEACTIVATED` |
| Reset link older than `RESET_LINK_TTL_SECONDS` or already used | message on `/uitnodiging?soort=reset` | `RESET_LINK_INVALID` |
| Two reset links requested at the same time | no token row expires later than now + `RESET_LINK_TTL_SECONDS`; one or two mails arrive, and with two both links may work (as with re-inviting); accepted | — |
| Reset mail cannot go out (no `sendMail`, or the token row is already gone) | no mail (fail-closed); the worker records the error (SMTP errors: `SMTP_ERROR` with new attempts, mail-outbox/AC-43); the route gives 200 and the UI reports "staat klaar om te versturen" (mail-outbox/OV-16); recovery is sending a reset link again | — |
| Recovery code with spaces or lower case | spaces removed; case-sensitive like the plugin | `INVALID_BACKUP_CODE` |
| All recovery codes used up and phone lost | `pnpm admin:create` (runbook) | — |
| Too many attempts with recovery codes | plugin: 5 per challenge; Better Auth: 3 per 10 s per IP on `/two-factor/*` | `RATE_LIMITED` |

## Also affects

- `src/shared/permissions.ts`: `accounts:manage` (OV-2); error codes `OWN_ACCOUNT`, `ACCOUNT_INVITED`, `ACCOUNT_BLOCKED`, `RESET_LINK_INVALID`,
  `INVALID_BACKUP_CODE` with texts; `RESET_LINK_TTL_SECONDS` in `src/core/shared/limits.ts`; contract `meOutput` gets `twoFactor` (AC-27); contract `accountItem.status` gets `geblokkeerd`
  (affects spec [lijstpagina](lijstpagina.md), filter "Status").
- `src/core/api/auth` (options, `auth.ts`: `getSession` checks `blockedAt`; `invitations.ts`: `revoke`, `sendResetLink`), `src/api/services.ts`
  (translation of the new errors), reset mail in `src/core/api/mail/` (snapshot of the layout test), search schema of `/uitnodiging` (`soort`) and
  of `/login` (`gewijzigd`), the after hook on `/reset-password` that raises `session_version`.
  `src/core/web/lib/auth.ts`: `authErrorCode` now turns every 4xx at login into `INVALID_CREDENTIALS`; that stays (OV-5), added are the recovery code and
  the step `resetPassword` (the same call as `setPassword`): `PASSWORD_TOO_SHORT`/`PASSWORD_TOO_LONG` → `VALIDATION`, every other 4xx →
  `RESET_LINK_INVALID`; `setPassword` stays `INVITATION_INVALID`. The new mutations (`useRevokeInvitation`, later the one of the reset link)
  invalidate `accounts` in `onSettled` (like `useInvite` and `useBlock`): also after an error the actual list. The existing hooks stay as they are.
  The dialog of an action stays open until the user closes it, also when the status of the row changes after the refetch (otherwise the error disappears).
- The separate button "Opnieuw uitnodigen" of an invited row (`src/web/features/accounts/row-actions.tsx`) becomes an item in the menu
  "Acties voor {naam}". Behaviour change in existing tests (reason in the PR, R-TEST-02): `e2e/rate-limit.spec.ts` opens the menu per attempt and
  chooses the item "Opnieuw uitnodigen"; `src/web/features/accounts/account-lifecycle.test.tsx` expects for `uitgenodigd` the items
  "Opnieuw uitnodigen" and "Uitnodiging intrekken". An error on re-inviting (without a dialog) stays in the `Notice` above the table (`role=alert`).
- **Protected paths** (new ADR through `feiten.mjs`): ADR 0043 (backup codes closed, revised by ADR 0113; admin plugin rejected); ADR 0043 (allowlist; "no sessions"
  stays); framework §6 and ADR 0041 (`better_auth` closed except `auth_service`, now `update (blocked_at)` for `app_definer`); `db/tests/invarianten.sql`.
- **Audit log:** decided in [ADR 0051](../adr/0051-audit-log-en-avg.md), worked out in spec [audit-log](audit-log.md): blocking, unblocking, role, invite and
  reinvite write a row. Revoking (`core.account.revoke`) and reset link (`core.account.reset_link`) get their row when those routes are built (audit-log OV-C1).

## Out of scope

Changing a role and deleting accounts through the UI, blocking with an end date or a reason, the admin plugin of Better Auth, "forgot password",
showing the number of remaining recovery codes (`/view-backup-codes` is server-side only), downloading or printing recovery codes.

## Test plan

- **Unit:** `can()` for `accounts:manage` × role × session strength; contract schemas; the choice of reset mail or invitation in `sendResetPassword`;
  `authErrorCode` (also `ACCOUNT_BLOCKED` → `INVALID_CREDENTIALS`); `getSession` with `blockedAt`; copy.
- **pgTAP:** `app.set_account_blocked`: admin with MFA yes, `user` and admin without MFA 42501, own account, invited account, `LAST_ADMIN`;
  `user_roles_keep_one_admin` with a blocked and with an invited admin (AC-24); `app.accounts` status `blocked`; function catalogue
  (class `client`); allowlist invariant with the new columns and without a grant on `better_auth.session`.
- **Integration (`pnpm test:db`):** per new route a test per forbidden role (`user` → `FORBIDDEN`, admin without MFA → `MFA_REQUIRED`) and invalid
  input; race test "last two admins"; revoking against accepting in both orders (credential first → `ALREADY_ACTIVE`; user gone before
  `createAccount` → `INVITATION_INVALID`, not a 500). Worked out: (a) credential first → `ALREADY_ACTIVE`; (b) revoking first →
  `INVITATION_INVALID` (token gone); (c) `USER_NOT_FOUND`: leave the verification row, delete the user, then reset-password; (d) hook: a
  test connection holds `select … for update` on the user row and does `delete`; reset-password starts and waits in the hook; commit; expect 400
  `INVALID_TOKEN`, not a 500; (e) lock order: a test connection holds the `reset-password:*` row as accepting does; the revoking
  waits for it without locking the user row yet (`for key share nowait` succeeds), then 200; AC-20 to AC-23; `session.create.before` at login, TOTP, recovery code and dev login;
  reset link: old token invalid, new one expires after the TTL; `/view-backup-codes` 404; `verify-backup-code` gives `mfa`; AC-25 (two
  simultaneous requests) and AC-26 (login rules of ADR 0052).
- **E2E (`pnpm ui:check`, real stack, CSP on):** AC-11 to AC-18, mails from Mailpit; axe at 375 and 1280 px for accounts (with the menu open and every
  `ConfirmDialog`), showing recovery codes, `/account` section Herstelcodes, `/uitnodiging?soort=reset` and the recovery code screen at login.

## Open questions

All seven decided according to the recommendation (owner, 23 November 2026); OV-1, OV-5, OV-6, OV-7 and the blocking part of OV-2 (`accounts:manage`) are already built.

- **OV-1** — Where is "blocked" stored? Recommendation: `better_auth."user".blocked_at`, written by a function of `app_definer` (atomic with the
  last-admin rule), read by Better Auth at every session. Needs a grant outside ADR 0043 and writing in `better_auth` (ADR 0041), so an
  ADR. Alternatives: a column in `public.user_roles` (Better Auth cannot read it) or the admin plugin (ADR 0043 rejected it; ADR needed).
- **OV-2** — One permission `accounts:manage` for blocking and reset link, revoking under `accounts:invite`? Recommendation: yes; separate permissions only when an app divides roles differently.
- **OV-3** — Recovery codes also for `user` (as soon as that role can set up TOTP) or only for admins? Recommendation: for everyone with TOTP; it costs nothing extra.
- **OV-4** — Validity of the reset link? Recommendation: 1 hour (`RESET_LINK_TTL_SECONDS`, `expiresAt` shortened in `sendResetPassword` before the mail), the invitation stays 7 days:
  a reset link hands over an active account (consequence in ADR 0043).
- **OV-5** — Does a blocked account (after a correct password) see "Dit account is geblokkeerd." or the ordinary login error? Recommendation: the ordinary
  login error (OWASP). An own message confirms to an attacker that the password is correct (an oracle for leaked passwords); the price: the
  user hears it from the administrator.
- **OV-6** — Unblocking without confirmation? Recommendation: yes, it is not destructive and can be undone right away.
- **OV-7** — Does the last-admin rule count only active, unblocked admins, or do we let invited admins count (out of scope)?
  Recommendation: only active and unblocked ones; an invited admin cannot log in, so otherwise the last usable admin can go.
