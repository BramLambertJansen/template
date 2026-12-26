---
status: approved # door de agent onder mandaat van de eigenaar (2026-10-11), open vragen volgens de aanbeveling; bevestigd door de eigenaar (2026-11-23)
namespace: accounts
---

# Account management, extension: blocking, revoking an invitation, reset link and recovery codes

> Approved by the agent under the owner's mandate (2026-10-11). Every open question is decided according to the recommendation
> with it; see the removed review `2026-10-11-keuzes-agent` (git history). The owner has confirmed this (2026-11-23).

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
  app.current_user_id()` (`OWN_ACCOUNT`) and an account without a credential (`ACCOUNT_INVITED`), takes the advisory lock of the last-admin rule and
  then checks the admin again (ticket 35, spec [rollenregister](rollenregister.md), "Admin check around the lock"), fails with `LAST_ADMIN` when no active, unblocked admin remains, and sets `blocked_at`.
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
  (`src/core/api/auth/auth.ts`); `invitations.ts` and `src/core/api/account/services.ts` call it. The guard uses a dedicated pool of two connections per process
  with a 1 s acquisition timeout and 2 s statement timeout. Either timeout rolls back acceptance and returns
  HTTP 503 `AUTH_BUSY`. The user can retry with the same link.
  `:id` via `accountIdInput` (contract, min 1, max `MAX_ID_LENGTH`), validated by `defineRoute` before the handler; invalid → `VALIDATION`.
  Order in the route, like the reinvite route: first the audit row `core.account.revoke` in the route transaction, then the service. If the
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
  `/reset-password` ends what was open (spec `eigen-account`, "Ending what was open"): it raises `session_version`, so that a login attempt
  that began with the old password (snapshot of ADR 0052) lapses, and removes the other open reset links of the account. The owner decided the
  raise on 26 November 2026 for accounts that already had a credential, and on 22 December 2026 that the other links also lapse at the first
  password through an invitation; the raise there follows from the shared mechanism (eigen-account OV-12). The token
  counts only in the body (eigen-account/AC-22). A reset changes only the
  password: TOTP and recovery codes stay, and logging in still asks for the second step afterwards.
  Order in the route like the reinvite route: status from `app.accounts`, audit row `core.account.reset_link` in the route transaction, then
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
  step `verifyBackupCode`: `INVALID_TWO_FACTOR_COOKIE` → `UNAUTHENTICATED` (back to the password form with the notice of an ended session),
  `TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE` → `RATE_LIMITED`, every other error → `INVALID_BACKUP_CODE`. That includes the server code `UNAUTHENTICATED` (ADR 0113,
  "Consequences"); step `verifyTotp` has `INVALID_TOTP` as its rest, and there the server code `UNAUTHENTICATED` stays `UNAUTHENTICATED`. After an accepted code whose `GET /api/me` fails, pressing again sends no code; step `generateBackupCodes`: `INVALID_PASSWORD` → `WRONG_PASSWORD`, `MFA_REQUIRED` stays.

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
- **accounts/AC-13** — Given two admins of which one is blocked, when something blocks or demotes the other, then that fails with `LAST_ADMIN`;
  when the blocked admin tries it himself, with 42501 (ticket 35).
  Test: `db/tests/account_blocking.sql`
- **accounts/AC-14** — Given an admin, when he views his own row, then "Blokkeren" is not in the menu, and the API refuses with `OWN_ACCOUNT`.
  Test: `test/api/account-blocking.int.test.ts`, `e2e/account-blocking.spec.ts`
- **accounts/AC-15** — Given an invitation, when the admin confirms "Intrekken", then the account disappears from the list, the link gives
  `INVITATION_INVALID` and the same address can be invited again. Test: `test/api/account-revoke.int.test.ts`,
  `e2e/account-revoke.spec.ts`, `src/core/web/account/accounts/account-revoke.test.tsx`
- **accounts/AC-16** — Given an active `user`, when the admin sends a reset link, then there is a `core.password_reset` row in `app.mail_outbox` and after a
  round of the worker the reset mail in Mailpit (an earlier link no longer works; mail-outbox/AC-39); after setting a new password the old sessions are gone and only the new password works; the token row expires
  at the latest after `RESET_LINK_TTL_SECONDS`, also right after the mail has arrived; a login attempt that began with the old password before the reset
  gives no session after the reset. Test: `test/api/account-reset-link.int.test.ts`, `e2e/account-reset-link.spec.ts`,
  `src/core/web/account/accounts/account-reset-link.test.tsx`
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
| The last two unblocked admins block each other at the same time | exactly one succeeds; the other is blocked itself by then (rollenregister/AC-10) | `FORBIDDEN`, or `UNAUTHENTICATED` when its session is already gone |
| Logging in during the blocking | the session may come into being, but the next request gives 401 | `UNAUTHENTICATED` |
| Revoking while the invitee accepts at the same time | exactly one succeeds (see Routes; remaining window: 500) | `ALREADY_ACTIVE` or `INVITATION_INVALID` |
| Revoking an account that has meanwhile become active, blocked or deactivated | refused | `ALREADY_ACTIVE` |
| Re-inviting and revoking at the same time | a mail with a dead link may still arrive; the token row (no FK) expires by itself | `INVITATION_INVALID` |
| Revoking: the service commits, the route commit fails | account gone without the audit row `core.account.revoke`; known gap as with inviting (ADR 0051) | `INTERNAL_ERROR` |
| Unknown or already deleted account | refused | `NOT_FOUND` |
| Blocked or deactivated account with an open invitation or reset link (also when it happened between the status check and the mail) | setting the password succeeds, logging in does not | `ACCOUNT_BLOCKED` / `ACCOUNT_DEACTIVATED` |
| Reset link older than `RESET_LINK_TTL_SECONDS` or already used | message on `/uitnodiging?soort=reset` | `RESET_LINK_INVALID` |
| Two reset links requested at the same time | no token row expires later than now + `RESET_LINK_TTL_SECONDS`; one or two mails arrive, and with two both links work until one of them is used (eigen-account/AC-21); accepted | — |
| Reset mail cannot go out (no `sendMail`, or the token row is already gone) | no mail (fail-closed); the worker records the error (SMTP errors: `SMTP_ERROR` with new attempts, mail-outbox/AC-43); the route gives 200 and the UI reports "staat klaar om te versturen" (mail-outbox/OV-16); recovery is sending a reset link again | — |
| Recovery code with spaces or lower case | spaces removed; case-sensitive like the plugin | `INVALID_BACKUP_CODE` |
| All recovery codes used up and phone lost | an admin: `pnpm admin:create`; any account, without touching the role: `pnpm account:recover` (runbook, spec [accountbeheer](accountbeheer.md)) | — |
| Too many attempts with recovery codes | plugin: 5 per challenge; Better Auth: 3 per 10 s per IP on `/two-factor/*` | `RATE_LIMITED` |

## Also affects

- `src/shared/permissions.ts`: `accounts:manage` (OV-2); error codes `OWN_ACCOUNT`, `ACCOUNT_INVITED`, `ACCOUNT_BLOCKED`, `RESET_LINK_INVALID`,
  `INVALID_BACKUP_CODE` with texts; `RESET_LINK_TTL_SECONDS` in `src/core/shared/limits.ts`; contract `meOutput` gets `twoFactor` (AC-27); contract `accountItem.status` gets `geblokkeerd`
  (affects spec [lijstpagina](lijstpagina.md), filter "Status").
- `src/core/api/auth` (options, `auth.ts`: `getSession` checks `blockedAt`; `invitations.ts`: `revoke`, `sendResetLink`), `src/core/api/account/services.ts`
  (translation of the new errors), reset mail in `src/core/api/mail/` (snapshot of the layout test), search schema of `/uitnodiging` (`soort`) and
  of `/login` (`gewijzigd`), the after hook on `/reset-password` that ends what was open.
  `src/core/web/lib/auth.ts`: `authErrorCode` now turns every 4xx at login (step `signIn`) into `INVALID_CREDENTIALS`; that stays (OV-5), added are the recovery code and
  the step `resetPassword` (the same call as `setPassword`): `PASSWORD_TOO_SHORT`/`PASSWORD_TOO_LONG` → `VALIDATION`, every other 4xx →
  `RESET_LINK_INVALID`; `setPassword` stays `INVITATION_INVALID`. The new mutations (`useRevokeInvitation`, later the one of the reset link)
  invalidate `accounts` in `onSettled` (like `useInvite` and `useBlock`): also after an error the actual list. The existing hooks stay as they are.
  The dialog of an action stays open until the user closes it, also when the status of the row changes after the refetch (otherwise the error disappears).
- The separate button "Opnieuw uitnodigen" of an invited row (`src/core/web/account/accounts/row-actions.tsx`) becomes an item in the menu
  "Acties voor {naam}". Behaviour change in existing tests (reason in the PR, R-TEST-02): `e2e/rate-limit.spec.ts` opens the menu per attempt and
  chooses the item "Opnieuw uitnodigen"; `src/core/web/account/accounts/account-lifecycle.test.tsx` expects for `uitgenodigd` the items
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

## Invitee guard and auth pool starvation (issue #1348)

Implemented option D with B’s error (OV-8 and OV-9, 2026-12-11). The reproduction and alternatives below describe
the original implementation and the decision behind the change.

### Goal

Accepting an invitation must not starve the `auth_service` pool, whatever the number of simultaneous acceptances, while
the AC-15 behaviour (revoke against accept: `ALREADY_ACTIVE` or `INVITATION_INVALID`, no deadlock) stays.

### Roles and who sees what

n/a — no role or visibility change; it concerns the invitee on `/uitnodiging` and every auth request that shares the pool.

### Data changes (with grants)

n/a — no migration; the guard keeps reading `better_auth."user"` as `auth_service`.

### Routes and error codes

No new route. `/api/auth/reset-password` (Better Auth) gets, for options B and D, one new outcome: the guard cannot get a
connection within its bound and refuses, fail-closed. The code and its web text are OV-9.

### Integration

n/a — no external service.

### Copy the shape of

n/a — core auth internals; there is no shape in `docs/gouden-pad.md` for a database hook.

### Reuse and UX

n/a — no new screen; for options B and D only an error text on `/uitnodiging` (OV-9).

### The mechanism (read from code, not proven by a run)

- `resetCredentialPassword` (better-auth 1.7.27, `node_modules/better-auth/dist/utils/password.mjs:31-45`) runs
  `consumeResetToken`, the session delete, `findCredentialAccount` and `createAccount` in one `runWithTransaction`, so the
  transaction holds connection 1 of the auth pool. `createAccount` calls `databaseHooks.account.create.before`
  (`src/core/api/auth/options.ts:236`), and `createInviteeGuard` (`src/core/api/auth/revoke-invitation.ts:55`) calls
  `database.query(…)` on the same pool (`options.ts:208`): connection 2, while 1 is held.
- With `AUTH_POOL_SIZE = 3` (`src/core/api/auth/auth.ts:18`, `:25-26`): three acceptances inside the transaction at the same time hold
  all three connections and each waits in JS for a fourth. Postgres sees no cycle. After `connectionTimeoutMillis`
  (10 s) every waiting guard gets a plain `Error` from `pg`, which a database hook turns into a 500; the transactions roll
  back (the token survives). During those 10 s every other auth request on that pool (login, `getSession`) waits too.
- Condition: starvation needs enough acceptances inside the transaction phase at the same time. The first CI run (below)
  showed it at K = P + 1 = 4 and not at K = P = 3, so the exact threshold depends on timing; it is not proven to be K ≥ P.
- Evidence (CI, job `gate:slow (test:db)`, head 57aa30a, one run): `test/auth/invitee-guard-pool.int.test.ts`
  (new), pool 3. `control` (2 at once) green in 146 ms; `invitee-guard-pool/AC-1` (3 at once) green in 107 ms, so
  pool size alone did NOT starve in that run; `invitee-guard-pool/AC-2` (4 at once = pool + 1) red after 10112 ms:
  Better Auth logged `timeout exceeded when trying to connect` (pg-pool, from `password.mjs:161`), and Postgres ended
  other transactions with `terminating connection due to idle-in-transaction timeout`, so stuck transactions are also
  cut off mid-flight. One run is not a measurement of how often it happens. The test could not be run in the sandbox it was written in (no docker).
- Second run (CI, head 741b3e5, invitations over real SMTP): all three tests green, including 4 at once. So that version
  of the reproduction is timing-dependent: red once, green once. The test was therefore rewritten with a barrier that
  holds every guard call until `min(N, pool size)` guards are waiting (so that many transactions each hold a connection)
  and then releases them. Its `invitee-guard-pool/AC-1` and `AC-2` are marked `test.fails` (owner approved
  expected-to-fail); the build flips them. CI run on head 20dc7a2 (one run): `AC-1` (3 at once) and `AC-2` (4 at once)
  both failed as expected after about 10.1 s (the pool acquire timeout), so both starve with the barrier; Postgres then
  ended the stuck transactions (`idle-in-transaction timeout`, 25P03) about a minute later, which the test pool did not
  handle and vitest reported as uncaught exceptions; the next push registers the error listeners on the test pool.

### Options

**A. The guard reads in Better Auth's own transaction.** What better-auth 1.7.27 offers: the hook gets only
`(account, endpointContext)` (`node_modules/better-auth/dist/db/with-hooks.mjs:17`), but
`getCurrentAdapter(ctx.context.adapter)` from `@better-auth/core/context` returns the transaction adapter from an
`AsyncLocalStorage` (`@better-auth/core` 1.7.27 `dist/context/transaction.mjs:22-28`, `:77-83`); `with-hooks.mjs:26` itself
uses that for the insert. That adapter only offers CRUD (`findOne`, `count`, `update`, …): no row-lock clause and no raw
SQL. The Kysely `Transaction` sits in a closure (`createCustomAdapter(trx, true)`, `@better-auth/kysely-adapter`
`dist/index.mjs:771-777`); the adapter exposes only its config (`options: config`, `:755`). So the `for key share` read cannot run on the
transaction connection without reaching into internals.
- A1, plain `findOne` on the transaction adapter: no second connection, so no starvation at any pool size. Loses the
  lock: a revoke that holds the user row uncommitted is invisible to the read, the insert's FK check then waits for it and
  fails with 23503 (500), which the guard was built to prevent (Test plan (d) goes red as written). Whether the real
  revoke can still reach that state depends on whether Better Auth's `consumeResetToken` blocks on the verification row
  that the revoke deletes first; if it does, the revoke is committed before the read and the read sees the user gone.
  Not verified.
- A2, `update` of the user row with an unchanged value as a lock: waits like `for key share` (stronger, for no key
  update), same lock order as the revoke (verification row, then user row). A write used as a lock; fragile.
- Cost: an import from `@better-auth/core/context`, which is not a direct dependency today (new dependency: owner
  approval, R-SEC-06) and an API the upgrade policy must follow. Remaining race window: A1 wider (the whole revoke, not
  only read to insert), A2 the same as now.

**B. A bounded wait that fails closed.** `lock_timeout` or `statement_timeout` do not help: the wait is in the pool,
not in Postgres. A per-call acquire timeout does not exist on one `pg` pool (`connectionTimeoutMillis` is per pool and is
already 10 s); a `Promise.race` around `connect()` leaves a queued acquire behind that must be released when it arrives.
What B can be: keep the pool, catch the acquire timeout in the guard and throw an `APIError` with a clear code (OV-9).
- Cost: small. Wrong: the starvation stays, only the 500 becomes a clear refusal after 10 s, and all auth traffic still
  waits those 10 s. Lock order and race window: unchanged.

**C. Accept and document a minimum pool size.** Each acceptance holds 1 connection and needs 1 more briefly. With a cap K
on simultaneous acceptances, P ≥ K + 1 is free of starvation (one connection is always left for a guard, and a guard
releases it without waiting on the pool); P ≥ 2K means acceptances never queue on each other. Today P = 3 is safe for
K ≤ 2. But `/reset-password` is public and nothing caps K per process (the rate limit is per IP and window), so no P
is safe; C only lowers the chance.
- Cost: none in code, more connections. Wrong: a burst of K ≥ P (several invitees, or one attacker with valid tokens
  from different IPs) stalls all auth for 10 s. Lock order and race window: unchanged.

**D. A separate small pool for the guard (new).** The guard gets its own `pg` pool (same `auth_service` URL, for example
`max: 2`, a short `connectionTimeoutMillis`, built in the closure of `createAuth` like the auth pool). Transaction
connections never wait on the guard pool for each other, and a guard connection waits only on Postgres locks (the
revoke runs on one connection without waiting in JS), so no cycle exists at any K. Under load, guards queue on their own
pool and fail closed at its bound (B's error, OV-9), never blocking login or `getSession`.
- Cost: one more pool and up to 2 more Postgres connections per process; the sentence "The same pool, not a second
  one." under Routes changes; R-ARCH-06 ("a small pool") still holds. Wrong: a revoke that holds the user row for long
  occupies a guard connection for that time; then other acceptances get the refusal instead of waiting. Lock order:
  unchanged (the same query, the same order: verification row, then user row). Race window: unchanged.

**E. A per-process limiter on acceptance (new).** A semaphore of P − 1 around the transaction phase of `/reset-password`
(before hook takes, after hook releases). Cost: a release on every error path, which Better Auth hooks do not guarantee
(a leak blocks acceptance for good); it also throttles reset links, which take the same route but create no account.
Lock order and race window: unchanged. Not recommended.

Recommendation: D, with B's clear error at the guard pool's bound; A1 only if the build shows that `consumeResetToken`
already serializes behind the revoke, because then the lock and the second connection are both unnecessary. The choice
is the owner's (OV-8).

### Acceptance criteria

- **accounts/AC-28** — Given an `auth_service` pool of 3 connections and four invitees with valid links, when all four
  set their password at the same time, then every request ends within the guard's bound (account created, or the
  refusal of OV-9 with the token still valid); with three at the same time on that pool, all three accounts are created.
  Test: `test/auth/invitee-guard-pool.int.test.ts`

### Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| More simultaneous acceptances than the guard can serve (B, D) | refused, transaction rolled back, the link stays valid | OV-9 |
| Revoke holds the user row while acceptances wait (D) | guard waits on the lock, then `INVALID_TOKEN`; others may get the refusal | `INVITATION_INVALID` / OV-9 |
| Revoke and accept at the same time | as AC-15 and Test plan (d), (e); unchanged for B, C, D, A2 | `ALREADY_ACTIVE` or `INVITATION_INVALID` |

### Also affects

`src/core/api/auth/revoke-invitation.ts` (guard, comments on lock order), `src/core/api/auth/auth.ts` and `options.ts`
(pool wiring, `createDatabaseHooks`), the "Routes" text of this spec ("The same pool, not a second one."), for OV-9 the
error mapping in `src/core/web/lib/auth.ts` (`setPassword`, `resetPassword`) and possibly an error code with text;
for A a new dependency. Owner path: `src/core/**` (risk work: auth).

### Out of scope

Raising `AUTH_POOL_SIZE` as a fix on its own (option C), and the remaining 23503 window between the guard read and the
insert (already accepted under Routes).

### Test plan

- Run `test/auth/invitee-guard-pool.int.test.ts` with two, three and four concurrent acceptances.
- Keep Test plan (d) and (e) above green for the chosen option (for A1: (d) shows whether the lock can go).
- For B and D: a test where the guard pool is exhausted gives the OV-9 refusal, and the token works afterwards.

## Open questions

- **OV-8** — Which option for the invitee guard and pool starvation (section above): A1, A2, B, C, D or E?
  Recommendation: D with B's error; the choice is the owner's. **Decided (owner, 2026-12-11, in the session): D with B's
  error**, chosen as best for the future of the framework.
- **OV-9** — Which code and web text for the fail-closed refusal of B and D? Options: a 503 with a new code such as
  `AUTH_BUSY` and a text "Het lukt nu even niet. Probeer het over een minuut opnieuw.", or the existing
  `INVITATION_INVALID` (misleading: the link is still valid). Recommendation: the new retryable code, because the link
  stays valid. **Decided (owner, 2026-12-11, in the session): the new code `AUTH_BUSY`, HTTP 503.**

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
