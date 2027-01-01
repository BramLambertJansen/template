---
status: approved # #484
namespace: eigen-account
---

# Own account: name, password, sessions and email address

> Approved by the agent under the owner's mandate (2026-10-11). Every open question was decided according to the recommendation
> with it; see the removed review `2026-10-11-keuzes-agent` (git history). The owner confirmed this (2026-11-23).

Do not omit a heading; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

## Goal

Every signed-in user manages their own name, password and sessions on `/account`, and changes their email address with a
confirmation via both the old and the new address (roadmap part 3e). A change of the second factor, the password or the email
address ends everything that was open on the account before it: other sessions, half-finished logins and reset links (R-AUTH-02).

## Roles and who sees what

| Role | Sees | May |
|---|---|---|
| anonymous | — (`/account` and `/email-bevestigen` send to `/login`, then back) | — |
| `user` | `/account` via the profile menu | own name, password, sessions and email address |
| `admin` (MFA) | same; without an MFA session the existing guard first sends them to the TOTP step | same; section "Herstelcodes" follows from spec `accountbeheer-uitbreiding` |

- Everything works only on the user's own account: the routes take the user from `ctx.actor`, never from the input.
- Session IDs of other users do not exist for the route: a foreign ID gives `NOT_FOUND`, not `FORBIDDEN` (no enumeration).
- **What the API enforces:** `me:*` requires MFA for an admin (`can()`). `/change-password`, `/change-email`, `/two-factor/get-totp-uri` and
  `/two-factor/disable` know no role: a before-hook refuses them if `twoFactorEnabled` and the session is not `mfa`. An admin without TOTP has
  no stronger factor; there only the UI guard works.

## Data changes (with grants)

- **No migration.** Name, email, `emailVerified` and sessions are already in `better_auth` (ADR 0010); only `auth_service` touches them.
- **Better Auth configuration** (`src/core/api/auth/options.ts`): `user.changeEmail.enabled: true` with `sendChangeEmailConfirmation` (mail to
  the old address) and `emailVerification.sendVerificationEmail` (mail to the new address); validity `EMAIL_CHANGE_TTL_SECONDS` (OV-5).
  Both mails link to `${APP_ORIGIN}/email-bevestigen?token=…` (own URL from the token); the `url` and `callbackURL` of Better Auth are dropped.
- **Hooks** (`hooks.before`/`after`, a test per rule):
  - before `/change-password`: `revokeOtherSessions !== true` → `VALIDATION` (the field comes from the body); reads the old session (strength,
    `createdAt`) for the after-hook, because by then it has been deleted. After: the new session (`ctx.context.newSession`) gets the strength and
    `createdAt` of the old one (OV-8); the response becomes `{ user }` without `token`.
  - before `/change-password`, `/change-email`, `/two-factor/get-totp-uri` and `/two-factor/disable`: `twoFactorEnabled` and strength ≠ `mfa` →
    `MFA_REQUIRED`, before the password check. The two `/two-factor/*` paths do not get the `revokeOtherSessions` check, like
    `/two-factor/generate-backup-codes` (ADR 0113). Without TOTP, or with an enrolment that is not confirmed yet, nothing changes there.
  - before `/change-email`: require a fresh session (Better Auth uses `sensitiveSessionMiddleware` here, not `freshAge`; OV-4). If the address
    is taken, the hook sends a neutral mail to the old address and itself responds `{ status: true }` (OV-9).
  - before `/verify-email`: session mandatory (safety net; otherwise Better Auth creates a session itself at step 2).
  - before `/reset-password`: the token counts only in the body. Better Auth takes `body.token || query.token`, and a token in a URL ends up in
    logs. A body token that is missing, is no text, is empty or holds a NUL character anywhere (Postgres refuses such a text) → 400
    `INVALID_TOKEN`, whatever the query holds; nothing is read or consumed. With any other body token the query is ignored; only a repeated `token` in the query is
    refused by Better Auth with a 400, and that consumes nothing.
  - after `/two-factor/verify-totp`, `/two-factor/verify-backup-code` and `/two-factor/disable`: the strength (`mfa`, `mfa`, `password`) and the
    login registration of ADR 0052 apply only when the endpoint succeeded **and** itself created the session, so
    `ctx.context.newSession` has another token than the session at the start (or there was none). Better Auth runs after-hooks on an error
    too, and a session that is due for its hourly refresh gets into `newSession` through the before-hook. Without this condition a wrong
    code raises such a session to `mfa` (role `user`) or signs an enrolling admin out, and a wrong password on `disable` lowers `mfa`.
    An existing session is never raised, refreshed or not: `mfa` is for a new session, at login and at enrolment (ADR 0043 point 4).
    The condition sits in `hooks.ts`, around the strength update and `lifecycle.afterEndpoint` for these paths; `/sign-in/email` keeps
    reaching `afterEndpoint`.
  - after `/two-factor/verify-totp` (only when it turns TOTP on), `/two-factor/disable` (only when TOTP was on), `/change-password` and
    `/reset-password`, each only on success: end what was open (next section).
- **`disabledPaths` added** (404, a test per path): `/update-user`, `/update-session`, `/list-sessions`, `/revoke-session`, `/revoke-sessions`,
  `/revoke-other-sessions`, `/send-verification-email` (anonymous: once `sendVerificationEmail` exists it mails every account with `emailVerified =
  false`, so every invitation) and `/verify-email` (GET; confirming goes via the own POST route). No new plugin (core of Better Auth 1.7.7).
- **Open and closed endpoints of Better Auth** (ticket 35, better-auth 1.7.31). Better Auth also registers endpoints the template does not use, and an update can add one. A
  test compares what is registered (every entry of `auth.api` with a `path`, per method) with two lists: `OPEN_ENDPOINTS`, next to `DISABLED_PATHS` in
  `src/core/api/auth/options.ts`, and the closed ones. Neither list may miss an endpoint or name one that no longer exists.
  - **Open**, verbatim: `GET /get-session`, `POST /get-session`, `POST /sign-out`, `POST /sign-in/email`, `POST /reset-password`, `POST /change-email`,
    `POST /change-password`, `POST /two-factor/enable`, `POST /two-factor/disable`, `POST /two-factor/get-totp-uri`, `POST /two-factor/verify-totp`,
    `POST /two-factor/verify-backup-code`, `POST /two-factor/generate-backup-codes`. The SPA does not call `get-session`, `disable` and `get-totp-uri`; they stay open
    because specs describe their behaviour (AC-19, AC-20) and the integration tests use them.
  - **Newly closed** in `disabledPaths`: `/sign-in/social`, `/link-social`, `/unlink-account`, `/list-accounts`, `/account-info`, `/refresh-token`, `/get-access-token`,
    `/verify-password`, `/delete-user/callback`, `/ok` and `/error`. In `DISABLED_PREFIXES`, because `disabledPaths` compares literally: `/callback/` (`GET` and `POST /callback/:id`).
  - No code in `src`, `scripts`, `test` or `e2e` uses a newly closed path. `/verify-password` lets a session guess its own password without the rules of `/change-password`.
    The redirects to `/error` come only from endpoints that are closed as well.
  - **`/ok` is no health check:** that is `GET /api/health` (`Dockerfile`, `HEALTHCHECK`). A host that probes `/api/auth/ok` gets a 404; the changelog names it.
  - **One exception:** `/two-factor/view-backup-codes` stays in `DISABLED_PATHS` (ADR 0113) although better-auth 1.7.31 registers it without a path (server-only).
    If an update gives it a path again, it is closed at once.
  - Internal calls through `auth.api.*` keep working, as now with `/request-password-reset`.
- `SessionInfo` in `src/core/api/auth/auth.ts` gets `sessionId`, so that a route knows which session is "this" one.

### When a mail of the email change cannot be sent

Better Auth does not pass on an error of a mail callback (spec [mail-outbox](mail-outbox.md), OV-1 and OV-13), so the outcome goes through
`src/core/api/auth/mail-outcome.ts`, as for the invitation and the reset mail. No new mechanism, error code, text or migration.

- **Every mail that the user waits for** goes through `captureMailError`: `confirmOld` and `verifyNew` (`emailChangeOptions` in `options.ts`) and
  `taken` (`answerTakenAddress` in `hooks.ts`). The error of the mail server stays inside that function; Better Auth never gets it.
- **`expected` of `runWithMailOutcome` becomes optional.** Without it `mailMatchesExpectation` is always true and `skipped` stays false. The
  existing callers keep passing it.
- **Request:** `authGateway.handler` runs `auth.handler` inside `runWithMailOutcome`, for every path and not only for `/change-email`, so that no spelling of a
  path falls outside it. If `failed`, it throws `MailSendError` instead of returning the response. `onError` of the app then answers 500
  `{ code: 'INTERNAL_ERROR', requestId }` and logs only the error class. A free and a taken address get their answer from this one place.
  `/change-email` is the only open endpoint that sends a mail. Whoever opens another one that does decides there what a failure may show; for an
  anonymous caller an error can reveal that an account exists.
- **Step 1 of `confirmEmail`** (`profile.ts`) runs only `auth.api.verifyEmail` inside `runWithMailOutcome`. If `failed`, it throws `MailSendError`,
  outside the `try` that makes `EmailLinkInvalidError`. The service layer does not translate it, so it becomes `INTERNAL_ERROR`.
- **The notice after step 2** stays outside: the address has already changed, so a failure is only logged (`veilige-runtime-logging/AC-4`). It is
  sent inside the transaction of the route; a mail server that hangs is under "Edge cases" and does not change here.

After a failure the address, the password, `session_version` and every session are as they were. After a failed request nothing has to be undone. After
a failed step 1 the first link is used up (ADR 0075); the user requests the change again, and the new link works. No automatic retry (OV-16).

**Session cookie:** the 500 on `/change-email` has no `Set-Cookie`, for a free and for a taken address, like the other 500s of `/api/auth/*`
(AC-23). A session can only be due for its refresh here in an app with an idle time under 2 hours, because `/change-email` asks for a session of at most 10
minutes old. It is then extended on the server and keeps its old cookie, which stays valid until its own end; a later refresh renews it.
On `/api/me/email/confirm` the cookie of a refreshed session does go out with the 500, as with every error of an own route.

### Ending what was open

One mechanism for every change: `endOpenAccess(userId, keepSessionId | null)` in `src/core/api/auth/end-open-access.ts`, in the form of
`createRevokeInvitation` (a factory on the pool of `auth_service`, R-LAYER-05). No migration: `auth_service` already writes these tables.

| Change | Counts when | Session that stays |
|---|---|---|
| TOTP on | `/two-factor/verify-totp` succeeds with a session whose user had `twoFactorEnabled` not `true` at the start | the new session of the caller |
| TOTP off | `/two-factor/disable` succeeds and `twoFactorEnabled` was `true` at the start | the new session of the caller |
| Password | `/change-password` succeeds | the new session of the caller |
| Email address | step 2 (`nieuw`) of `confirmEmail` succeeds; replaces `revokeOtherSessions` there | the session of the caller |
| Reset | `/reset-password` succeeds, also the first password through an invitation (OV-12) | none |

The commands `admin:create` and `account:recover` call the same function outside a request, with no session that stays, after they disable the
password or clear 2FA (spec [accountbeheer](accountbeheer.md), "Emergency recovery with `admin:create`" and the section after it).

No change of the factor, so nothing ends: `verify-totp` as a login step, `verify-totp` with a session while TOTP is already on, a wrong code,
`/two-factor/enable` (only prepares) and new recovery codes (ADR 0113). The before-hook records the state at the start;
`ctx.context.newSession` is no proof of a change, because Better Auth also sets it when it refreshes a session.

**In one transaction, in this order:**

1. delete the rows `reset-password:%` of the user in `better_auth.verification`;
2. raise `session_version` of the user by 1. A waiting login holds the old version (ADR 0052), so its second step gives `UNAUTHENTICATED`;
3. give the session that stays the new version, but only if it had the version from just before step 2. So a session that a block or another
   change ended in the meantime does not come back (ADR 0052 point 2);
4. delete every session of the user that does not have the new version.

Verification rows before the user row: the lock order of `revoke-invitation.ts` and of accepting. If the user row is gone, there is nothing
left to do and that is no error.

**After everything else in the after-hook:** first strength and `createdAt` (OV-8), then the login registration of ADR 0052 (`recordLogin`), then
this. `recordLogin` compares with the version from the start: the other order would refuse an admin who has just enrolled TOTP.

**When it fails:** Better Auth has already committed the change, and that stays. This transaction rolls back as a whole. What is then still open
differs per change:

| Change | Already ended by Better Auth | Still open | What the caller gets |
|---|---|---|---|
| Password | every other session | waiting logins, reset links | 500, signed out |
| Reset | every session, and the used link | waiting logins, the other reset links | 500, was not signed in |
| TOTP on or off | only the old session of the caller | other sessions, waiting logins, reset links | 500, signed out |
| Email address | nothing | other sessions, waiting logins, reset links | `INTERNAL_ERROR`, current session intact, no mail to the old address |

The database error passes through the after-hook untranslated (no `APIError`); then Better Auth answers with an empty 500 without `Set-Cookie`,
as it does today when raising the version after a reset fails. So the caller does not get the new session and signs in again with the
new password or factor. No automatic retry. Recovery is making the change again, or a new reset: every change that succeeds ends all of it.
"Alle andere sessies beëindigen" is no recovery: it closes no waiting login and no reset link, and that stays so (OV-13).

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|
| PATCH | `/api/me` `{ name }` → `null` | `me:update` (`user`, `admin`) | `VALIDATION`, `UNAUTHENTICATED`, `MFA_REQUIRED` |
| POST | `/api/auth/change-password` `{ currentPassword, newPassword, revokeOtherSessions: true }` → `{ user }` | signed in; with TOTP `mfa` | `WRONG_PASSWORD`, `VALIDATION`, `MFA_REQUIRED`, `RATE_LIMITED` |
| GET | `/api/me/sessions` → `{ items: [{ id, device, createdAt, lastActiveAt, current }] }` | `me:read` | `UNAUTHENTICATED`, `MFA_REQUIRED` |
| DELETE | `/api/me/sessions/:id` → `null` | `me:update` | `NOT_FOUND`, `VALIDATION` |
| POST | `/api/me/sessions/revoke-others` → `null` | `me:update` | — |
| POST | `/api/auth/two-factor/get-totp-uri` `{ password }` (Better Auth) | signed in; with TOTP `mfa` | `MFA_REQUIRED`, `INVALID_PASSWORD` (Better Auth), `RATE_LIMITED` |
| POST | `/api/auth/two-factor/disable` `{ password }` (Better Auth) | signed in; with TOTP `mfa` | `MFA_REQUIRED`, `INVALID_PASSWORD` (Better Auth), `RATE_LIMITED` |
| POST | `/api/auth/reset-password` `{ token, newPassword }` (Better Auth) | anonymous, token in the body | `INVALID_TOKEN` (Better Auth; the SPA makes it `INVITATION_INVALID` or `RESET_LINK_INVALID`) |
| POST | `/api/auth/change-email` `{ newEmail }` (Better Auth) | signed in, fresh session; with TOTP `mfa` | `VALIDATION`, `SESSION_NOT_FRESH`, `MFA_REQUIRED`, `RATE_LIMITED`, `INTERNAL_ERROR` (mail cannot be sent) |
| POST | `/api/me/email/confirm` `{ token }` → `{ step: 'old' \| 'new' }` (until AC-50 `/api/me/email/bevestigen` → `{ stap: 'oud' \| 'nieuw' }`) | `me:update` | `EMAIL_LINK_INVALID`, `VALIDATION`, `INTERNAL_ERROR` (mail 2 cannot be sent) |

- **Name** via an own route (zod from `src/core/shared/account/contracts.ts`, limit `MAX_NAME_LENGTH`) and `ctx.services.profile.rename`
  (`internalAdapter.updateUser`), not via `/update-user`: that also accepts `image` and does not know our limits (OV-2).
- **Password** via `changePassword` (checks the current one; revoking other sessions is mandatory, framework §6); errors via `authErrorCode`.
- **Sessions** via own routes and `ctx.services.sessions` (`internalAdapter.listSessions`/`deleteSession`; `/list-sessions` sends tokens to
  the browser, OV-3). The list leaves out sessions older than `SESSION_ABSOLUTE_SECONDS` (`authGateway.getSession` already refuses those).
- **`device` holds no word of a language** (OV-17, OV-18; spec [ui-language](ui-language.md), point 11). `describeDevice`, a parser without a
  dependency, gives `<browser>, <system>`, for example `Firefox, Windows`, or `null` when it does not recognise both. Contract:
  `z.string().nullable()`. Both names come only from the fixed lists in `src/core/api/auth/user-agent.ts` (`Edge`, `Opera`, `Firefox`, `Chrome`,
  `Safari`; `Windows`, `Android`, `iOS`, `macOS`, `Linux`), never from the user agent, so the browser gets no raw user agent (R-AUTH-02).
  For `null` the web shows its own text `unknownDevice`.
- **Email**: flow "change-email-confirmation": mail 1 to the old address, then mail 2 to the new one; after step 2 the address is changed and
  `emailVerified` is true. The button on `/email-bevestigen` POSTs to `/api/me/email/confirm` (framework §6: GET links confirm with a POST);
  `ctx.services.profile.confirmEmail` calls `auth.api.verifyEmail({ query: { token }, headers })` server-side, without `callbackURL` (no
  redirect). `TOKEN_EXPIRED`, `INVALID_TOKEN`, `USER_NOT_FOUND`, `INVALID_USER` and a 23505 from `updateUserByEmail` explicitly become
  `EMAIL_LINK_INVALID` (not `ALREADY_EXISTS`). After step 2 the service ends what was open and mails the old address (OV-7).
- **Links are JWTs** (HS256, Better Auth secret) that each work once (spec `inloggat-dichten`, ADR 0075): a second confirmation
  of the same link gives `EMAIL_LINK_INVALID`, so link 1 sends mail 2 once. Revoking is not possible; hence a short TTL (OV-5). After a
  password or 2FA change an open email link still exists, but only works for a signed-in session of the account, and the others have ended.

## Integration

n/a — no external service; only Better Auth within the own API.

## Copy the shape of

n/a — built before this heading was in the template; the shape follows `docs/golden-path.md` (accountbeheer).

## Reuse and UX

- **Existing components:** `PageHeader`, `Section`, `Card`, `Form`/`FormField`, `Input`, `Button`, `Notice`, `Table`, `AsyncView`, `ConfirmDialog`,
  `CenteredCard` (for `/email-bevestigen`). No new component.
- **States per screen:** the page loading: gray lines from one `AsyncView` for the user and the sessions (spec [loading-and-messages](loading-and-messages.md)); name/password/email: empty, busy (button off, "Bezig…"), error per field or message, success (`Notice`). Sessions: loading, error
  via `AsyncView` (empty is impossible: the current session is always listed), busy per row. `/email-bevestigen`: ready, busy, success, error. Stale: n/a.
- **All visible text verbatim:**

| Place | Text |
|---|---|
| Profile menu | menu item "My account" (above "Sign out") |
| Page | title "My account" |
| Name | section heading "Name"; field "Name"; button "Save name"; success "Your name has been saved." |
| Password | section heading "Password"; fields "Current password", "New password", "Repeat new password"; help text "At least 12 characters. You will be signed out on your other devices."; button "Change password"; success "Your password has been changed. Your other sessions have ended."; mismatch "The passwords do not match." |
| Sessions | section heading "Sessions"; columns "Device", "Signed in on", "Last active"; label "This device"; action "End"; button "End all other sessions"; unknown device (`device` is `null`) "Unknown device"; hidden column heading "Actions" |
| End session (ConfirmDialog) | title "End session?"; text "The device {device} will be signed out.", with the text for an unknown device when `device` is `null`; buttons "End", "Cancel"; success "The session has ended." |
| Other sessions (ConfirmDialog) | title "End all other sessions?"; text "You will stay signed in on this device only."; buttons "End", "Cancel"; success "Your other sessions have ended." |
| Email address | section heading "Email address"; current "Current email address: {email}"; field "New email address"; button "Change email address"; success "We have sent a confirmation link to {current email address}. Once you have confirmed it, we will send a link to your new address."; same address (client-side, case-insensitive, no request) "This is already your email address." |
| Mail old address | subject "Confirm the change to your email address"; text "Someone requested to change the email address for your {appName} account to {new email address}. If this was you, use the button to confirm. If it was someone else, change your password immediately."; button "Confirm change" |
| Mail old address, address taken (OV-9) | subject "Your email address has not changed"; text "Someone requested to change the email address for your {appName} account to {new email address}, but that address already belongs to another account. Nothing changed. If it was someone else, change your password immediately." |
| Mail new address | subject "Confirm your new email address"; text "Confirm that this is your new email address for {appName}."; button "Confirm email address" |
| Mail old address, after the change (OV-7) | subject "Your email address has changed"; text "The email address for your {appName} account is now {new email address}. Your other sessions have ended. If you did not make this change, contact an administrator immediately." |
| `/email-bevestigen` | title "Confirm email address"; button "Confirm"; after step 1 "Done. Now open the link that we have sent to your new email address."; after step 2 "Your email address has been changed." with link "Go to My account" |
| Error texts | `WRONG_PASSWORD` "Your current password is incorrect."; `SESSION_NOT_FRESH` "Sign in again to change this."; `EMAIL_LINK_INVALID` "This link has expired or has already been used. Request the change again." |

- **Focus order and keyboard:** sections in the order of the table; Enter submits the form of the section that has the focus; after an
  error the focus moves to the message (`role="alert"`); `ConfirmDialog` puts the focus on "Annuleren" and returns it to the button on close.

## Acceptance criteria

- **eigen-account/AC-1** — Given a signed-in `user`, when they choose "Mijn account" in the profile menu, then they see `/account` with the four sections. Test: `e2e/start-screens.spec.ts`
- **eigen-account/AC-2** — Given `/account`, when they change their name to "New Name", then the message shows "Je naam is opgeslagen." and
  the profile menu (initials) and `/api/me` show the new name. Test: `e2e/own-account.spec.ts`, `e2e/start-screens.spec.ts`
- **eigen-account/AC-3** — Given two sessions of the same user, when they set a new password with the correct current password,
  then the other session is gone (next request 401), they stay signed in themselves, the response contains no `token` and only the new password works. Test: `e2e/own-account.spec.ts`
- **eigen-account/AC-4** — Given an admin with an MFA session, when they change their password, then their new session has strength `mfa` and
  the same `createdAt` as the old one, and `/admin/accounts` works without a new TOTP code. Test: `e2e/own-account.spec.ts`
- **eigen-account/AC-5** — Given a wrong current password, when they submit, then they see "Je huidige wachtwoord klopt niet." and nothing has changed. Test: `e2e/own-account.spec.ts`
- **eigen-account/AC-6** — Given two sessions, when they end the other session via the dialog, then it disappears from the list and a
  request with that session gives 401; the own session has no button "Beëindigen" but the label "Dit apparaat". Test: `e2e/own-account-part2.spec.ts`
- **eigen-account/AC-7** — Given three sessions, when they confirm "Alle andere sessies beëindigen", then only "Dit apparaat" remains in the list. Test: `e2e/own-account-part2.spec.ts`
- **eigen-account/AC-8** — Given `gebruiker@template.test` with two sessions, when they request `nieuw@template.test`, open both links (Mailpit)
  and click "Bevestigen" each time, then their address is `nieuw@template.test`, they sign in with it and no longer with the old one, the other
  session is gone and the mail "Je e-mailadres is gewijzigd" is at the old address. Test: `e2e/own-account-part2.spec.ts`
- **eigen-account/AC-9** — Given an email address of another account, when they request it, then they see the same message as for a free
  address, the new address receives nothing and the old address receives "Je e-mailadres is niet gewijzigd". Test: `e2e/own-account-part2.spec.ts`
- **eigen-account/AC-10** — Given a session older than 10 minutes, when they request an email change, then they see "Log opnieuw in om dit te wijzigen." Test: `e2e/own-account-part2.spec.ts`
- **eigen-account/AC-11** — Given an anonymous visitor or another signed-in user, when they open a confirmation link and click "Bevestigen",
  then nothing changes (anonymous: first `/login`; other user: `EMAIL_LINK_INVALID`). Test: `e2e/own-account-part2.spec.ts`
- **eigen-account/AC-12** — Given a signed-in user, when they call `/api/auth/change-password` without `revokeOtherSessions` or with
  `false`, then `VALIDATION` and the password and other sessions stay unchanged. Test: `test/api/own-account.int.test.ts`
- **eigen-account/AC-13** — Given an anonymous visitor, when they call `/api/auth/send-verification-email` with the address of an
  invited account, then 404 and no mail; `/api/auth/verify-email` and `/api/auth/update-session` also give 404. Test: `test/api/own-account.int.test.ts`
- **eigen-account/AC-14** — Given a user with TOTP and a session with strength `password`, when they call `/change-password` or `/change-email`,
  then `MFA_REQUIRED` and nothing changes. Test: `test/api/own-account.int.test.ts`
- **eigen-account/AC-15** — Given a signed-in `user`, when they request `GET /api/me` and `GET /api/me/sessions`, then the response has
  exactly the English keys `id`, `name`, `email`, `role`, `twoFactor` and `staySignedIn` (since spec stay-signed-in) and per session `id`, `device`, `createdAt`, `lastActiveAt`, `current`
  (ADR 0116, glossary); and `PATCH /api/me` with `{ name }` succeeds, with the old key `{ naam }` it fails with `VALIDATION` and the name stays
  unchanged (hard switch, OV-10).
  Test: `test/api/me-english-fields.int.test.ts`
- **eigen-account/AC-16** — Given a user without TOTP who is signed in in browsers A and B, when A confirms the TOTP enrolment with a correct code,
  then the next request of B gives 401, and A keeps working with strength `mfa` without signing in again. The same for an admin, whose
  `last_login_at` is then filled. Test: `test/api/end-open-access.int.test.ts`
- **eigen-account/AC-17** — Given a user with TOTP and an `mfa` session in browsers A and B, when A turns TOTP off with the correct password,
  then the next request of B gives 401, and A keeps working with strength `password`. Test: `test/api/end-open-access.int.test.ts`
- **eigen-account/AC-18** — Given a user with sessions in browsers A and B and an open reset link, when A does something that is no change of the
  factor (TOTP on: `verify-totp` with a correct code, `disable` with a wrong password; TOTP off: `enable`, `verify-totp` with a wrong code,
  `disable` with the correct password), then B keeps working, `session_version` is unchanged and the link still exists. A login with TOTP in B
  leaves A working too. Test: `test/api/end-open-access.int.test.ts`
- **eigen-account/AC-19** — Given a user with TOTP and a session with strength `password`, when they call `/two-factor/get-totp-uri` or
  `/two-factor/disable` with the correct password, then 403 `MFA_REQUIRED`, no `totpURI` in the response, TOTP stays on and the sessions are unchanged.
  With an `mfa` session both give 200 without `revokeOtherSessions` in the body; during an unconfirmed enrolment `get-totp-uri` gives 200
  with strength `password`. Test: `test/api/end-open-access.int.test.ts`
- **eigen-account/AC-20** — Given a user with TOTP and a login in browser B that waits for its second step, when browser A changes the password or
  confirms step 2 of an email change, then a correct TOTP code in B gives 401 `UNAUTHENTICATED`, B has no session and `last_login_at` is
  unchanged. The same for a correct recovery code in a separate waiting login. A login that starts after the change succeeds. Test: `test/api/end-open-access.int.test.ts`
- **eigen-account/AC-21** — Given a user with two open reset links, when they change the password, confirm step 2 of an email change, turn TOTP on
  or off, or use one of the two links, then no `reset-password:%` row of that user is left and a remaining link gives 400 `INVALID_TOKEN`
  (an invited account: AC-29).
  Sessions and reset links of another user are unchanged. Test: `test/api/end-open-access.int.test.ts`
- **eigen-account/AC-22** — Given an open reset link, when `/api/auth/reset-password` gets its token only in the query, or in the query next to an empty
  `token` in the body, then 400 `INVALID_TOKEN`; the link, the password, the sessions and `session_version` are unchanged. The same token in
  the body then gives 200 and raises `session_version`, also with another token in the query. Test: `test/api/end-open-access.int.test.ts`
- **eigen-account/AC-23** — Given a user with an open reset link, when the password change succeeds but ending what was open fails on a lock, then
  the response is 500 without `Set-Cookie`, the new password works and the old one does not, and `session_version` and the reset link are
  both unchanged. Test: `test/api/end-open-access-races.int.test.ts`
- **eigen-account/AC-24** — Given a transaction that holds a reset-link row of the user, when a password change waits for that row, then the user
  row can still be locked `for no key update nowait`; after the release the change gives 200. Test: `test/api/end-open-access-races.int.test.ts`
- **eigen-account/AC-25** — Given a session whose version is already behind that of the user, when `endOpenAccess` runs with that session as
  the one that stays, then that session is gone too. Test: `test/api/end-open-access-races.int.test.ts`
- **eigen-account/AC-26** — Given a session with strength `password` that is due for its refresh, when `/two-factor/verify-totp` gets a wrong code,
  then 401 `INVALID_CODE` and the session keeps working with strength `password`. For a `user` with TOTP on, for a `user` who is
  enrolling, and for an admin who is enrolling (who is not signed out). Test: `test/api/second-factor-strength.int.test.ts`
- **eigen-account/AC-27** — Given a session with strength `mfa` that is due for its refresh, when `/two-factor/disable` gets a wrong password, then
  400 `INVALID_PASSWORD`, TOTP stays on and the session keeps working with strength `mfa`. Test: `test/api/second-factor-strength.int.test.ts`
- **eigen-account/AC-28** — Given a user or an admin with TOTP on and an existing session with strength `password`, when `/two-factor/verify-totp` gets a
  correct code, then 200, the session keeps working and the strength stays `password`, whether the session is due for its refresh or not.
  Test: `test/api/second-factor-strength.int.test.ts`
- **eigen-account/AC-29** — Given an invited account with two open invitation links, when one of them sets the first password, then the other gives
  400 `INVALID_TOKEN`, only the password that was set works, and `session_version` is raised by 1. Test: `test/api/end-open-access.int.test.ts`
- **eigen-account/AC-30** — Given a user with sessions in browsers A and B and an open reset link, when A confirms step 2 of an email change and ending
  what was open fails on a lock, then `INTERNAL_ERROR`, the address is changed, A and B keep working, `session_version` and the link are
  unchanged, and there is no mail "Je e-mailadres is gewijzigd" at the old address. Test: `test/api/end-open-access-races.int.test.ts`
- **eigen-account/AC-31** — Given the endpoints that `createAuthOptions` registers, with `sendMail`, then each method and path is either in `OPEN_ENDPOINTS` or closed by
  `DISABLED_PATHS` or `DISABLED_PREFIXES`, never both, and every entry of the three lists matches a registered endpoint, except `/two-factor/view-backup-codes`. The comparison names the endpoint when a plugin adds
  one that is on no list, when a listed path is not registered, and when an open path gets a second method. Test: `src/core/api/auth/endpoints.test.ts`
- **eigen-account/AC-32** — Every closed endpoint gives 404 with its own registered method (not only with `POST`; `/two-factor/view-backup-codes` with `POST`), also with a valid session; `:id` and `:token` are filled in. The same
  session still gets a 200 from `GET /get-session`. Test: `test/auth/auth.int.test.ts`
- **eigen-account/AC-33** — Given a user with sessions in browsers A and B and a mail server that cannot be reached, when A requests a change to a free
  address, then 500 with exactly `code` `INTERNAL_ERROR` and `requestId`; the address and `session_version` are unchanged and A and B keep working.
  Once the mail server works, the same request gives 200 and the first mail is at the old address. Test: `test/api/account-mail-failure.int.test.ts`
- **eigen-account/AC-34** — Given the same mail server, when a user requests a change to a free address and to the address of another account, then both
  answers are the same: status 500, the same keys, `code` `INTERNAL_ERROR` and no `Set-Cookie`, also when the session is due for its refresh.
  The session keeps working. Test: `test/api/account-mail-failure.int.test.ts`
- **eigen-account/AC-35** — Given link 1 and a mail server that cannot be reached, when the user in browser A confirms that link, then 500 `INTERNAL_ERROR` and
  not `EMAIL_LINK_INVALID`; the address and `session_version` are unchanged and A and B keep working. Test: `test/api/account-mail-failure.int.test.ts`
- **eigen-account/AC-36** — Given the failed step 1 of AC-35 and a mail server that works again, when the user confirms link 1 once more, then `EMAIL_LINK_INVALID` and
  no mail at the new address; when they then request the same change again, both new links work and the address is changed. Test: `test/api/account-mail-failure.int.test.ts`
- **eigen-account/AC-37** — Given a mail server whose refusal holds the old and the new address, when a change to a free or to a taken address is requested, then
  neither the answer nor any log line holds an address or text of that refusal, and each request gives one line `unexpected error`, with `errorClass`
  `MailSendError`. A free and a taken address are two test cases, because they take different code paths. Test: `src/core/api/auth/email-change-mail-failure.test.ts`
- **eigen-account/AC-38** — Given the same refusal, when step 1 is confirmed, then `confirmEmail` rejects with a `MailSendError` without `cause` and without text
  of the refusal, and Better Auth logs nothing about it. Test: `src/core/api/auth/email-change-mail-failure.test.ts`
- **eigen-account/AC-39** — Given `/account`, when the request for an email change gets a 500 `INTERNAL_ERROR`, then "Er ging iets mis. Probeer het later opnieuw."
  shows as an alert, the typed address is still in the field, and the text "We hebben een bevestigingslink gestuurd naar …" does not show, also when
  an earlier request succeeded. Test: `src/web/email-change-mail-failure.test.tsx`
- **eigen-account/AC-40** — Given `/email-bevestigen` with a token, when "Bevestigen" gets a 500 `INTERNAL_ERROR`, then the same text shows as an alert, neither
  success text shows and the button can be used again. Test: `src/web/email-change-mail-failure.test.tsx`
- **eigen-account/AC-41** — Given a user agent with a browser and a system from the fixed lists, when `describeDevice` reads it, then it gives exactly
  `<browser>, <system>`, such as `Firefox, Windows`, `Edge, Windows`, `Safari, iOS` and `Chrome, Android`. Test: `src/core/api/auth/user-agent.test.ts`
- **eigen-account/AC-42** — Given no user agent, an empty one, one without a known browser and system, one with only a known browser or one with
  only a known system, when `describeDevice` reads it, then it gives `null`. Test: `src/core/api/auth/user-agent.test.ts`
- **eigen-account/AC-43** — Given a user agent with markup or other text around a known browser and system, when `describeDevice` reads it, then it
  gives only the two fixed names. Test: `src/core/api/auth/user-agent.test.ts`
- **eigen-account/AC-44** — Given a session from Firefox on Windows and one without a user agent, when the user calls `GET /api/me/sessions`, then the
  first has `device` `Firefox, Windows` and the second has the key `device` with the value `null`. Test: `test/api/own-account-part2.int.test.ts`
- **eigen-account/AC-45** — The contract `sessionItem` accepts a text and `null` for `device`, and refuses an item without `device` or with a value that is
  neither. Test: `src/core/shared/account/me-sessions.test.ts`
- **eigen-account/AC-46** — Given a session with `device` `null`, when the list of sessions shows, then the cell of its row holds `unknownDevice` of the set, in
  both languages. Test: `src/core/web/account/own-account/sessions-unknown-device.test.tsx`
- **eigen-account/AC-47** — Given that session next to the current one, then the accessible name of its button is `revoke` and `unknownDevice` of the set
  with a space between them, in both languages. Test: `src/core/web/account/own-account/sessions-unknown-device.test.tsx`
- **eigen-account/AC-48** — Given that session, when the user presses its button, then the text of the dialog is `revokeDialog.description(unknownDevice)` of
  the set, in both languages. Test: `src/core/web/account/own-account/sessions-unknown-device.test.tsx`
- **eigen-account/AC-49** — Given a user agent with a known browser and system only after the first 512 characters, when `describeDevice` reads it,
  then it gives `null`. Test: `src/core/api/auth/user-agent.test.ts`

English names of the confirmation (ADR 0116). The path and the answer change together, on purpose: a caller of before then gets a 404 before anything reads
the link. With only a new answer it would use up the link and then not understand the result.

- **eigen-account/AC-50** — Given a signed-in user who requested an email change, when they confirm the link of step 1 and then that of step 2 with
  `POST /api/me/email/confirm`, then the answers are exactly `{ step: 'old' }` and `{ step: 'new' }`, and the address has changed after the second.
  Test: `test/api/me-english-confirm.int.test.ts`
- **eigen-account/AC-51** — Given an unused link of step 1, when the signed-in user sends it to the old path `/api/me/email/bevestigen`, then 404 with
  `NOT_FOUND`, no mail to the new address, and the same link afterwards works on `/api/me/email/confirm` (hard switch, OV-10).
  Test: `test/api/me-english-confirm.int.test.ts`
- **eigen-account/AC-52** — The output schema of `confirmEmailContract` accepts `{ step: 'old' }` and `{ step: 'new' }`, and refuses `{ stap: 'old' }`,
  `{ step: 'oud' }`, `{ step: 'nieuw' }` and an answer with both keys. Test: `src/core/shared/account/me-sessions.test.ts`
- **eigen-account/AC-53** — Given `/email-bevestigen` with a token, when "Bevestigen" gets `{ step: 'old' }`, then the text after step 1 shows, the text after step 2
  does not, and the button is gone. Test: `src/core/web/account/own-account/email-confirm-page.test.tsx`
- **eigen-account/AC-54** — Given that page, when "Bevestigen" gets `{ step: 'new' }`, then the text after step 2 shows with the link to the account page, and
  the queries of `me` and of the account list are fetched again. Test: `src/core/web/account/own-account/email-confirm-page.test.tsx`
- **eigen-account/AC-55** — The links in both mails still go to the page `/email-bevestigen?token=…`, so a link from a mail sent before the update opens
  the page and can be confirmed (OV-19). A guard: it holds today too. Test: `src/core/api/auth/mailing.test.ts`
- **eigen-account/AC-56** — Given `/email-bevestigen` with a token, when "Bevestigen" gets 404 `NOT_FOUND`, then the text of `NOT_FOUND` shows as an alert,
  neither done text shows, and the button is still there and sends the same token again. A guard: it holds today too.
  Test: `src/core/web/account/own-account/email-confirm-page.test.tsx`

A reset token that the database cannot read:

- **eigen-account/AC-57** — Given an open reset link, when `/api/auth/reset-password` gets in the body its token with a NUL character at the start, in the
  middle or at the end, or a token of only that character, then 400 `INVALID_TOKEN`, also with the good token in the query; the link, the password, the
  sessions and `session_version` are unchanged. The link's own token then gives 200. Test: `test/api/end-open-access.int.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Old Dutch key `naam` in `PATCH /api/me` (before ADR 0116) | refused, no alias (OV-10) | `VALIDATION` |
| Name empty or > `MAX_NAME_LENGTH` | field error "Vul een naam in." / "Hooguit 100 tekens." | `VALIDATION` |
| New password < 12 or > 128 characters | field error "Minstens 12 tekens." / "Hooguit 128 tekens." | `VALIDATION` |
| New password equal to the current one | allowed (Better Auth does not check it; OV-6) | — |
| Too many attempts with a wrong current password | message of `RATE_LIMITED` (Better Auth rule: 3 per 10 s per IP and path) | `RATE_LIMITED` |
| Session ID of another user or unknown | refused, same response | `NOT_FOUND` |
| Ending the own current session via `DELETE` | refused: "Uitloggen" is for that | `VALIDATION` |
| New address equal to the current one (also with different capitals) | client-side "Dit is al je e-mailadres."; the server refuses it too | `VALIDATION` |
| Confirmation link expired, forged or of another account; link 2 already used | one message | `EMAIL_LINK_INVALID` |
| Link 1 opened again within the validity | refused, one message; mail 2 was already sent once (spec `inloggat-dichten`) | `EMAIL_LINK_INVALID` |
| New address is taken by another account between request and confirmation | 23505 on update; nothing changed | `EMAIL_LINK_INVALID` |
| Sending the mail fails on the request, for a free or a taken address | the same answer for both; nothing changed; requesting again is possible (AC-33, AC-34) | `INTERNAL_ERROR` |
| Sending mail 2 fails (step 1) | nothing changed, but link 1 is used up; the user requests the change again (AC-35, AC-36) | `INTERNAL_ERROR`; link 1 again: `EMAIL_LINK_INVALID` |
| The mail server refuses the new address for good, for example after a typing error (step 1) | the same as every failed mail 2; trying later does not help, requesting the change with the right address does | `INTERNAL_ERROR` |
| The notice to the old address after step 2 is refused within 10 s | the change stays and succeeds; only logged (`veilige-runtime-logging/AC-4`) | — |
| The mail server hangs longer than 10 s on that notice | the change stays, but the database ends the idle transaction of the route and the user sees an error; accepted, existing behaviour | `INTERNAL_ERROR` |
| The mail server reports an error but still delivers the mail | the user saw an error; the link is an ordinary link (AC-8, AC-11) | — |
| Invited account (no password yet) | cannot sign in, so n/a | — |
| Turning TOTP off while a login waits for its second step | the code is refused with a 4xx, no session; logging in again needs only the password | `TOTP_NOT_ENABLED` for a TOTP code (Better Auth) |
| Two changes of the same account at the same time | the later one can end the session of the earlier one too; both browsers may have to sign in again, no old session stays | `UNAUTHENTICATED` |
| Block or deactivation between the change and ending what was open | the session of the caller ends as well, also after unblocking | `UNAUTHENTICATED` |
| Login that passed the password check just before the change and creates its session or challenge just after it | accepted race of milliseconds (OV-14): that login takes the new version and stays; the same as with a reset today. With TOTP on at the password check the code is still asked; otherwise the session has strength `password` | — |
| Admin's reset link still in the mail outbox (or being sent) during the change | accepted (OV-14): the link comes into being after the change and works; the mail goes to the address of the account at that moment | — |
| Block, deactivation or other change while a TOTP enrolment is being completed | the enrolment gives 401 and ending what was open does not run: the other change already raised `session_version`, so old sessions and waiting logins are dead. After a block or deactivation an open reset link stays; it sets a password but gives no login | `UNAUTHENTICATED` |
| Two reset links of one account used at the same moment | accepted (OV-14): both can succeed, the last password counts; no session and no link stays | — |
| Wrong code or wrong password on a session that is due for its refresh | the session is refreshed, its strength does not change | `INVALID_CODE` / `INVALID_PASSWORD` (Better Auth) |
| Ending what was open fails after the change | change stays, error to the caller; what is still open: table in "Ending what was open" | 500 or `INTERNAL_ERROR` |
| Only the browser or only the system is recognised | unknown, as before: `device` is `null` (AC-42) | — |
| Two sessions with an unknown device | two rows and buttons with the same name, as before; the times tell them apart | — |
| A tab from before the update asks the updated API | an unknown device has an empty cell and "null" in the name of its button until a reload; ending the session works, because it goes by ID | — |
| A new tab asks an API from before the update, for example after a rollback | the row shows the Dutch text of that API; nothing fails | — |
| `/email-bevestigen` was opened before the update and "Bevestigen" is pressed after it | "Deze pagina of dit item bestaat niet (meer)." as an alert; the link is not used, and after a reload it works (AC-51) | `NOT_FOUND` |
| The new page asks an API from before the update (rolling deploy or a rollback) | the same alert, the link is not used; pressing again works as soon as a new API answers | `NOT_FOUND` |
| A mail with a link was sent before the update | the page and the token are the same, so the link works within its hour (AC-55) | — |
| Session expires while filling in | to `/login` with a message, then back to `/account` | `UNAUTHENTICATED` |
| An update of Better Auth adds, renames or removes an endpoint | AC-31 is red until someone puts it on a list; the update does not land unseen | — |
| An app needs a closed endpoint (such as social login) | core is closed for an app: a template change with an ADR (R-AUTH-01) | — |

## Also affects

- `src/core/shared/permissions.ts`: `me:update`; contracts in `src/core/shared/account/contracts.ts`; error codes `WRONG_PASSWORD`, `SESSION_NOT_FRESH`,
  `EMAIL_LINK_INVALID` with texts in `src/core/web/copy/errors.ts`; limit `EMAIL_CHANGE_TTL_SECONDS` in `src/core/shared/limits.ts`.
- `src/core/api/auth` (options, hooks, `SessionInfo.sessionId`, services `profile` and `sessions`), `src/core/web/lib/auth.ts` (new steps in
  `authErrorCode`), mail layout (four new mails), `AuthConfig` gets a general `sendMail` next to `sendInvitation`.
- Mutations invalidate `me` and `me/sessions`; after an email change also `accounts`.
- **Protected paths:** new ADR (number via `facts.mjs`) as an addition to ADR 0013 for `changeEmail`, `disabledPaths` and hooks; framework §6:
  `session_strength` is no longer set "only in the after-hook on 2FA verification", but is also carried over on `/change-password`.
- **English field names (ADR 0116, OV-10):** `src/core/api/account/own-account.ts`, the web (`src/core/web/account/own-account/`, `src/web/lib/session.ts`,
  `src/web/features/layout/app-layout.tsx`, `src/web/dev/queries.ts`), tests with hand-made `/api/me` responses, e2e and
  `test/security/` follow the contract in the same PR; a changelog fragment with "Bij een update" names the old and new names for an app's own callers.
- **Ending what was open and the strength condition (AC-16 to AC-30):** `hooks.ts`, `reset-password.ts` (`createResetSessionBump` gives way to the shared mechanism),
  `profile.ts` (`confirmEmail`), `options.ts` (wiring), `auth.ts` (`endOpenAccess` on `Auth`, like `revokeInvitation`). Risk work and critical
  (auth). No migration, permission, error code or text; so `check:migrations`, `check:secdef`, the pgTAP policies and
  `test/security/resources.ts` stay as they are.
  - Callers: the SPA already sends the token in the body (`src/core/web/lib/auth.ts`, `setPassword` and `resetPassword`) and calls neither `disable` nor
    `get-totp-uri`. Every app gets the behaviour with the core update; an app that calls `/reset-password` with a query token, or
    these two paths without an `mfa` session, must change that: changelog fragment with "Bij een update".
  - Every accepted invitation and reset uses one more connection of the auth pool, after the commit and without another lock, so the
    analysis of spec `accountbeheer-uitbreiding` (AC-28) still holds.
  - Docs: spec [accountbeheer](accountbeheer.md) (route table), spec [accountbeheer-uitbreiding](accountbeheer-uitbreiding.md) (reset link),
    `docs/framework.md` R-AUTH-02 and R-AUTH-08, and the verbatim copy of R-AUTH-02 in `.claude/rules/api.md`.
  - Existing tests that change with this behaviour: `test/api/account-blocking.int.test.ts` (a session made outside a request has version 0,
    while the first password now raises that of the account), `src/core/api/auth/runtime-warning-log.test.ts` (its `Auth` fixture expects
    `internalAdapter.deleteSessions` in `confirmEmail`) and `test/api/account-delete.int.test.ts` (`seededTarget` expects two sessions after
    enrolling TOTP in one of them).
- **Open and closed endpoints (AC-31, AC-32):** `src/core/api/auth/options.ts`; risk work (auth). No migration, permission or error code.
  - Existing test that changes: `CLOSED` in `test/auth/auth.int.test.ts` sends `POST` to every path, also to the ones that only know `GET`; it takes the registered method. No
    assertion gets weaker.
  - `docs/framework.md` R-AUTH-04: every endpoint is on the open or on the closed list, with this spec next to ADR 0043. No new ADR: ADR 0043 point 3 stays,
    and no login method, plugin or session rule changes.
  - Changelog fragment with "Bij een update": the closed paths, for an app that calls one itself or probes `/api/auth/ok`.
- **Mail that cannot be sent (AC-33 to AC-40):** `mail-outcome.ts`, `options.ts`, `hooks.ts`, `auth.ts` and `profile.ts` in `src/core/api/auth/`; risk work
  (auth). No migration, permission, route, error code, text or dependency; `mailing.ts` and the screens do not change. No ADR: it applies the
  decision of spec [mail-outbox](mail-outbox.md) (OV-13) to these mails, and that spec now refers here.
  - `test/auth/harness.ts`: `TestAppOptions` gets `smtpUrl`, without it `SMTP_URL`. No existing test changes.
  - Changelog fragment with "Bij een update": an app that calls `/api/auth/change-email` itself handles a 500 `INTERNAL_ERROR`.
- **Device without words (AC-41 to AC-49):** `src/core/api/auth/user-agent.ts`, the type `device: string | null` in `src/core/api/auth/profile.ts`,
  `src/core/shared/account/contracts.ts`, and the cell and the button name in `src/core/web/account/own-account/sessions-section.tsx` (the
  dialog already falls back to `unknownDevice`). Ultra: a path of `src/core/api/auth`. No migration, permission, route, error code, new text
  or dependency. No ADR: no login method, session rule or provider changes.
  - Abuse: the user agent is input that a caller chooses. The limit of 512 characters, the fixed names and "never raw to the browser" stay; a
    caller can still only choose which fixed names their own list shows. The export of spec [privacy](privacy.md) (OV-7) stays raw.
  - Undo: the value is made per request and stored nowhere, so going back is a revert without a data step.
  - Update of an app: a Dutch app shows "Firefox, Windows" where it showed "Firefox op Windows". The screen of core needs nothing. An app with
    its own caller of `/api/me/sessions` handles `null` and no longer looks for " op " or "Onbekend apparaat". An `unknownDevice` that an app
    overrides now also shows in the list. Changelog fragment with "Bij een update".
  - Existing tests that change, because the value changes (R-TEST-02): `user-agent.test.ts` (names with a comma, `null`, and the hostile case
    compares the exact value instead of a length), `user-agent-ios.test.ts` (names with a comma) and `test/api/own-account-part2.int.test.ts`
    (its own schema takes `null`, the case on the device, and the text of the mail for a taken address, now whole from `mailTexts`). Tests with a made-up `device` such as `Chrome op Windows` stay as they are: to the
    web it is any text, and `src/web/account-part2.test.tsx` passing unchanged shows that a known device needs no change in the web.
- **English names of the confirmation (AC-50 to AC-56):** `confirmEmailContract` in `src/core/shared/account/contracts.ts`, `createConfirmEmailRoute` in
  `src/core/api/account/own-account.ts`, the values `old` and `new` in `src/core/api/account/services.ts` and `src/core/api/auth/profile.ts`, and
  `queries.ts` and `email-confirm-page.tsx` in `src/core/web/account/own-account/`. Ultra: a path of `src/core/api/auth`. The rename changes no check, claim,
  mail, permission, rate limit or error code. No migration and no data step: the step comes from `requestType` in the token of Better Auth, and
  the key of a used link (`emailLinkKey`) holds no step.
  - `docs/english-conversion.md` (withdrawn), "API contracts": `stap`, the path and the dev login field move from the open box to a ticked one (these criteria and
    accountbeheer AC-61 to AC-63); the export names stay open.
  - Existing tests that change, names only and no assertion weaker (R-TEST-02). Path and answer: `me-sessions.test.ts` and `contracts.test.ts` in
    `src/core/shared/account/`, `email-confirm-page.test.tsx`, `src/web/account-part2.test.tsx`, `test/api/account-mail-failure.int.test.ts`,
    `test/api/own-account-part2.int.test.ts`, `test/auth/one-time.int.test.ts`, `test/auth/stay-signed-in-role.int.test.ts`. Only the path:
    `src/core/api/account/registry.test.ts`, `src/web/email-change-mail-failure.test.tsx`, `test/api/end-open-access-harness.ts`,
    `test/auth/session-read-failure.int.test.ts`, `test/security/resources.ts`, `test/security/app-parts-template.test.ts`, `test/scripts/facts-route-source.test.ts`. Only the value `new`:
    `src/core/api/auth/runtime-warning-log.test.ts`. `e2e/own-account-part2.spec.ts` stays as it is and proves the whole flow.
  - Update of an app: the page and the caller are in core, so nothing for an app without its own caller. Changelog fragment with "Bij een update": the
    old and new path and answer, and that a tab with the page open needs a reload.
- **A reset token with a NUL character (AC-57):** `reset-password.ts`; ultra (auth). No migration, permission, error code or text, and no existing test
  changes. An app changes nothing; changelog fragment without "Bij een update".
- **Session token in JSON:** `authGateway.handler` strips every `token` from JSON responses of `/api/auth/*` (spec `inloggat-dichten`, ADR 0075).

## Out of scope

Profile photo (`image`), deleting the account yourself (`/delete-user` stays closed), a screen for turning TOTP on or off yourself for `user`, "forgot password",
IP per session (OV-3), mail on a new sign-in, an automatic retry or the outbox for the mails of an email change (OV-16). The emergency command `admin:create`: spec [accountbeheer](accountbeheer.md), AC-29 to AC-43. An English path for the page `/email-bevestigen` (OV-19).
The English names of the export: spec [privacy](privacy.md), part D.

## Test plan

- **Unit:** zod schemas of `me.ts` (limits from `limits.ts`); user-agent parser (table test); `authErrorCode`; `confirmEmail` (every Better
  Auth code and 23505 → `EMAIL_LINK_INVALID`); `can()` for `me:update` × role × session strength; copy word list.
- **pgTAP:** n/a (no migration); the existing invariant "`better_auth` closed" stays green.
- **Integration (`pnpm test:db`):** own routes: per forbidden situation (anonymous, admin without MFA) and invalid input; another user's session →
  `NOT_FOUND`; own session via `DELETE` → `VALIDATION`; session older than 7 days not in the list; AC-12, AC-13 (every newly closed path 404) and
  AC-14; after `change-password` strength and `createdAt` equal to the old ones, no `token`; taken address: only the neutral mail; address taken
  in between → `EMAIL_LINK_INVALID`; AC-15 (English keys, old key `naam` → `VALIDATION`) in `test/api/me-english-fields.int.test.ts`.
- **Integration, ending what was open:** AC-16 to AC-30 on `createAccountTestApp` with two `Browser`s per account; only in CI for whoever has no
  Docker. Reset and invitation links as rows in `verification` through `authDb`. AC-18 is a guard: it also passes on the code from before this
  change; it uses three codes of one secret: `ensureTotpMargin` first. AC-19 sets the strength to `password` through `authDb`, like the
  test of AC-14. AC-20: one waiting login per kind of code and per change, because the first correct code consumes the challenge; enrolment, the
  refused code and the login afterwards are three codes, so `ensureTotpMargin` there too. AC-23: an app with
  `lockTimeoutMs` and a second connection that holds the user row `for no key update` (this lets the change itself through and stops only
  step 2, after the links were deleted, so it proves the rollback); release before the checks. AC-24 as part (e) of
  `test/api/account-revoke.int.test.ts`, but not with `for key share`: that lock goes together with a raised `session_version` and proves nothing.
  AC-25 calls the function directly. AC-30: hold the reset-link row `for update`, not the user row, because the email change itself updates
  that one. The existing tests on `last_login_at` at enrolment
  (`test/auth/login-tracking.int.test.ts`) guard the order in the after-hook.
- **Integration, strength (AC-26 to AC-28):** a session is due for its refresh when `"expiresAt"` is less than `SESSION_IDLE_SECONDS -
  SESSION_REFRESH_SECONDS` away; set it through `authDb` as `test/auth/login-tracking.int.test.ts` does (`ageSession` alone does not do it), and
  check afterwards that `"updatedAt"` moved, otherwise the test proves nothing. AC-26 and AC-27 fail on the code from before this change; of
  AC-28 only the refreshed variants do.
- **Endpoints (AC-31, AC-32):** AC-31 needs no database (a pool that never connects) and tests its own comparison with an extra plugin endpoint and with a removed path.
  AC-32 replaces the loop over `CLOSED`; the existing tests on inviting and resetting prove that internal calls keep working.
- **Mail that cannot be sent, integration (AC-33 to AC-36):** two apps on the same database and secret: one from `createAccountTestApp`, one from
  `createTestApp` with `smtpUrl` on a closed port of `127.0.0.1`. Accounts and link 1 come from the first; `callWith` with `app`, or a `Browser` on the second with
  the same cookies, sends the failing request. AC-34 makes the session due for its refresh through `authDb`, as in AC-26, and
  does so in a `Browser` of its own: failed requests count for the rate limit too (3 per 10 s per IP). AC-36: a link is a JWT with
  a time in whole seconds, so a new request in the same second gives the same, already used link; the test waits for the next second first.
- **Mail that cannot be sent, unit (AC-37, AC-38):** a refused connection holds no address, so these use a `sendMail` that rejects with a text that does, on the real
  Better Auth with a memory adapter, and catch every `console` method. AC-37 sends the request through `createApp`, because `onError` writes the line.
  In `src/core/api/auth/mail-outcome.test.ts` a case without `expected`: both kinds of mail match and `skipped` is false.
- **Mail that cannot be sent, screens (AC-39, AC-40):** guards; the screens already do this. No e2e: the stack of `pnpm ui:check` has a working mail server and e2e
  does not mock; AC-33 to AC-36 cover the API on the real stack.
- **Device without words (AC-41 to AC-49):** AC-41 to AC-43 and AC-49 compare exact values. AC-44 reads the parsed JSON, so that a missing key is not
  taken for `null`. AC-46 to AC-48 run per language with `accountTextSets.en` and `.nl` through `createAccountWeb`, as
  `account-page.test.tsx` does; they read the set, and `src/core/web/copy/account.test.ts` pins
  "Onbekend apparaat" and "Unknown device". AC-48 is a guard: the dialog already does this. No new e2e: the tests of
  AC-6 in `e2e/own-account-part2.spec.ts` already compare the name in the row, the button and the dialog with each other, for any device.
- **English names of the confirmation (AC-50 to AC-56):** a separate tester writes them first. AC-50 and AC-51 on the real stack with the links from Mailpit; AC-51
  reads that no mail reached the new address before it uses the new path. AC-55 and AC-56 pass on the code of before. No new e2e: AC-8 and AC-11 in
  `e2e/own-account-part2.spec.ts` walk both links through the page, unchanged.
- **A reset token with a NUL character (AC-57):** a separate tester writes it first, on the real stack. On the code of before every case fails on a 500.
- **E2E (`pnpm ui:check`, real stack, CSP on):** AC-1 to AC-11 (mails from Mailpit); axe at 375 and 1280 px for `/account` (also with an open
  `ConfirmDialog`) and `/email-bevestigen`. Better Auth counts per IP and path (locally one IP): `/sign-in/*`, `/change-password` and `/change-email`
  have 3 per 10 s; tests on those paths run serially, the rest signs in via the dev login (server-side, no limit), otherwise they flake.

## Open questions

- **OV-1** — Path and name of the screen: `/account` with title "Mijn account"? Recommendation: yes, short and in line with the profile menu.
- **OV-2** — Name via `PATCH /api/me` (`/update-user` closed) or via `/update-user`? Recommendation: own route (zod, `limits.ts`, no `image`).
- **OV-3** — Sessions via own routes (no tokens to the browser) or via `/list-sessions`? Show the IP address? Recommendation: own routes, no IP.
- **OV-4** — Email change: fresh session (`freshAge` 10 min) or current password? Recommendation: fresh session; the old address is the second barrier.
- **OV-5** — Validity of the links? Recommendation: 1 hour (Better Auth default, cannot be revoked), as `EMAIL_CHANGE_TTL_SECONDS`.
- **OV-6** — Do we refuse a new password that equals the current one? Recommendation: no in this spec (no requirement in framework §6).
- **OV-7** — Does an email change revoke the other sessions, and does the old address get a notice? Recommendation: both yes (otherwise
  a taken-over address is a taken-over account, and the account holder notices it nowhere).
- **OV-8** — Does the new session after a password change get the strength and `createdAt` of the old one, or only strength `password` (TOTP again)?
  Recommendation: carry over both; with a new `createdAt` every password change extends an MFA session (absolute 7 days, `freshAge`).
- **OV-9** — Taken address: equalise timing by sending a (neutral) mail to the old address then as well, or no mail (like Better Auth)?
  Recommendation: neutral mail; without a mail a taken address is measurably faster (enumeration), and this way the account holder also sees the attempt.
- **OV-10** — English field names of `/api/me` and `/api/me/sessions` (ADR 0116): does the API keep accepting the old Dutch keys for a while?
  Owner decision (2026-12-06): no, hard switch. SPA and API move together and output fields cannot be doubled under `.strict()`; an app's own
  callers follow the update step in the changelog fragment.
- **OV-11** — Does a change of the second factor and of the email address also remove open reset links and end waiting logins, or only a password
  change? Recommendation: every change does everything; one mechanism, and the account holder does not have to know which door stays open.
- **OV-12 ✅ decided** — The first password through an invitation uses the same mechanism: the other open links of the account lapse
  (owner, 2026-12-22); that `session_version` goes up too follows from the shared mechanism. This widens the decision of 2026-11-26, which covered only accounts with a credential.
  Without it a second invitation link could still set a new password for up to 7 days after activation.
- **OV-13** — What does the user see when the change succeeded but ending what was open failed, and does "Alle andere sessies beëindigen" then also close
  waiting logins and reset links? Recommendation: an error, and no: a success message would hide what is still open, and making the change again
  (or a new reset) closes everything.
- **OV-14** — Do we accept the three races from "Edge cases": a login that passed the password check just before the change, a reset link that is still
  in the mail outbox during the change, and two reset links used at the same moment? Recommendation: accept; the first and third last milliseconds
  and the first exists with a reset today; the second goes only to the address of the account, after a request by an admin.
- **OV-15** — A test that compares the lists, or a gateway that refuses every endpoint outside `OPEN_ENDPOINTS` at runtime? Recommendation: the test, as ticket 35 asks: it is a
  mandatory check on every update, and closing stays in one mechanism (ADR 0043 point 3).
- **OV-16 ✅ decided** — What does the user see when a mail of the email change cannot be sent? The existing text of `INTERNAL_ERROR`, for the request
  (free and taken address alike) and for step 1; no automatic retry and no new text. After a failed step 1 the user requests the change again (owner, 2026-12-26).
- **OV-17** — How does the API send a device without a word of a language: one text with a comma, or browser and system as two fields that the text
  set joins ("Firefox op Windows", "Firefox on Windows")? Recommendation: one text. It changes one value in the contract instead of two fields and
  needs no new text; the price is that a Dutch app loses the word "op". Two fields can still come later. Taken without an answer of the
  owner, so that deel D2 of [ui-language](ui-language.md) can follow; landing the PR confirms it.
- **OV-18** — What does the API send for an unknown device: `null`, an empty text or a code such as `unknown`? Recommendation: `null`. The type
  checker then points out every caller that forgets the case, and no text can be taken for a device name. No transition with both forms, as in
  OV-10. Taken in the same way.
- **OV-19** — Does the page `/email-bevestigen` become English together with the API path? Recommendation: no, leave it out. It is no name in the API: a
  user sees it in the address bar, links in mails already sent point to it, and an app can choose its own path through `AccountPaths`
  (spec [account-module](account-module.md)). `/uitnodiging` and `/bestanden` are the same case, so one later decision can cover all
  page paths, with a redirect from the old ones.
