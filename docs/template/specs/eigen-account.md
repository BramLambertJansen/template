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
confirmation via both the old and the new address (roadmap part 3e).

## Roles and who sees what

| Role | Sees | May |
|---|---|---|
| anonymous | — (`/account` and `/email-bevestigen` send to `/login`, then back) | — |
| `user` | `/account` via the profile menu | own name, password, sessions and email address |
| `admin` (MFA) | same; without an MFA session the existing guard first sends them to the TOTP step | same; section "Herstelcodes" follows from spec `accountbeheer-uitbreiding` |

- Everything works only on the user's own account: the routes take the user from `ctx.actor`, never from the input.
- Session IDs of other users do not exist for the route: a foreign ID gives `NOT_FOUND`, not `FORBIDDEN` (no enumeration).
- **What the API enforces:** `me:*` requires MFA for an admin (`can()`). `/change-password` and `/change-email` know no role: a before-hook
  refuses them if `twoFactorEnabled` and the session is not `mfa`. An admin without TOTP has no stronger factor; there only the UI guard works.

## Data changes (with grants)

- **No migration.** Name, email, `emailVerified` and sessions are already in `better_auth` (ADR 0010); only `auth_service` touches them.
- **Better Auth configuration** (`src/core/api/auth/options.ts`): `user.changeEmail.enabled: true` with `sendChangeEmailConfirmation` (mail to
  the old address) and `emailVerification.sendVerificationEmail` (mail to the new address); validity `EMAIL_CHANGE_TTL_SECONDS` (OV-5).
  Both mails link to `${APP_ORIGIN}/email-bevestigen?token=…` (own URL from the token); the `url` and `callbackURL` of Better Auth are dropped.
- **Hooks** (`hooks.before`/`after`, a test per rule):
  - before `/change-password`: `revokeOtherSessions !== true` → `VALIDATION` (the field comes from the body); reads the old session (strength,
    `createdAt`) for the after-hook, because by then it has been deleted. After: the new session (`ctx.context.newSession`) gets the strength and
    `createdAt` of the old one (OV-8); the response becomes `{ user }` without `token`.
  - before `/change-password` and `/change-email`: `twoFactorEnabled` and strength ≠ `mfa` → `MFA_REQUIRED`.
  - before `/change-email`: require a fresh session (Better Auth uses `sensitiveSessionMiddleware` here, not `freshAge`; OV-4). If the address
    is taken, the hook sends a neutral mail to the old address and itself responds `{ status: true }` (OV-9).
  - before `/verify-email`: session mandatory (safety net; otherwise Better Auth creates a session itself at step 2).
- **`disabledPaths` added** (404, a test per path): `/update-user`, `/update-session`, `/list-sessions`, `/revoke-session`, `/revoke-sessions`,
  `/revoke-other-sessions`, `/send-verification-email` (anonymous: once `sendVerificationEmail` exists it mails every account with `emailVerified =
  false`, so every invitation) and `/verify-email` (GET; confirming goes via the own POST route). No new plugin (core of Better Auth 1.7.7).
- `SessionInfo` in `src/core/api/auth/auth.ts` gets `sessionId`, so that a route knows which session is "this" one.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|
| PATCH | `/api/me` `{ name }` → `null` | `me:update` (`user`, `admin`) | `VALIDATION`, `UNAUTHENTICATED`, `MFA_REQUIRED` |
| POST | `/api/auth/change-password` `{ currentPassword, newPassword, revokeOtherSessions: true }` → `{ user }` | signed in; with TOTP `mfa` | `WRONG_PASSWORD`, `VALIDATION`, `MFA_REQUIRED`, `RATE_LIMITED` |
| GET | `/api/me/sessions` → `{ items: [{ id, device, createdAt, lastActiveAt, current }] }` | `me:read` | `UNAUTHENTICATED`, `MFA_REQUIRED` |
| DELETE | `/api/me/sessions/:id` → `null` | `me:update` | `NOT_FOUND`, `VALIDATION` |
| POST | `/api/me/sessions/revoke-others` → `null` | `me:update` | — |
| POST | `/api/auth/change-email` `{ newEmail }` (Better Auth) | signed in, fresh session; with TOTP `mfa` | `VALIDATION`, `SESSION_NOT_FRESH`, `MFA_REQUIRED`, `RATE_LIMITED` |
| POST | `/api/me/email/bevestigen` `{ token }` → `{ stap: 'oud' \| 'nieuw' }` | `me:update` | `EMAIL_LINK_INVALID`, `VALIDATION` |

- **Name** via an own route (zod from `src/shared/contracts/me.ts`, limit `MAX_NAME_LENGTH`) and `ctx.services.profile.rename`
  (`internalAdapter.updateUser`), not via `/update-user`: that also accepts `image` and does not know our limits (OV-2).
- **Password** via `changePassword` (checks the current one; revoking other sessions is mandatory, framework §6); errors via `authErrorCode`.
- **Sessions** via own routes and `ctx.services.sessions` (`internalAdapter.listSessions`/`deleteSession`; `/list-sessions` sends tokens to
  the browser, OV-3). The list leaves out sessions older than `SESSION_ABSOLUTE_SECONDS` (`authGateway.getSession` already refuses those). `device`:
  short description from the user agent ("Firefox op Windows"), parser without a dependency.
- **Email**: flow "change-email-confirmation": mail 1 to the old address, then mail 2 to the new one; after step 2 the address is changed and
  `emailVerified` is true. The button on `/email-bevestigen` POSTs to `/api/me/email/bevestigen` (framework §6: GET links confirm with a POST);
  `ctx.services.profile.confirmEmail` calls `auth.api.verifyEmail({ query: { token }, headers })` server-side, without `callbackURL` (no
  redirect). `TOKEN_EXPIRED`, `INVALID_TOKEN`, `USER_NOT_FOUND`, `INVALID_USER` and a 23505 from `updateUserByEmail` explicitly become
  `EMAIL_LINK_INVALID` (not `ALREADY_EXISTS`). After step 2 the service revokes the other sessions and mails the old address (OV-7).
- **Links are JWTs** (HS256, Better Auth secret) that each work once (spec `inloggat-dichten`, ADR 0075): a second confirmation
  of the same link gives `EMAIL_LINK_INVALID`, so link 1 sends mail 2 once. Revoking is not possible; hence a short TTL (OV-5).

## Integration

n/a — no external service; only Better Auth within the own API.

## Copy the shape of

n/a — built before this heading was in the template; the shape follows `docs/gouden-pad.md` (accountbeheer).

## Reuse and UX

- **Existing components:** `PageHeader`, `Section`, `Card`, `Form`/`FormField`, `Input`, `Button`, `Notice`, `Table`, `AsyncView`, `ConfirmDialog`,
  `CenteredCard` (for `/email-bevestigen`). No new component.
- **States per screen:** name/password/email: empty, busy (button off, "Bezig…"), error per field or message, success (`Notice`). Sessions: loading, error
  via `AsyncView` (empty is impossible: the current session is always listed), busy per row. `/email-bevestigen`: ready, busy, success, error. Stale: n/a.
- **All visible text verbatim:**

| Place | Text |
|---|---|
| Profile menu | menu item "Mijn account" (above "Uitloggen") |
| Page | title "Mijn account" |
| Name | section heading "Naam"; field "Naam"; button "Naam opslaan"; success "Je naam is opgeslagen." |
| Password | section heading "Wachtwoord"; fields "Huidig wachtwoord", "Nieuw wachtwoord", "Nieuw wachtwoord herhalen"; help text "Minstens 12 tekens. Je wordt op je andere apparaten uitgelogd."; button "Wachtwoord wijzigen"; success "Je wachtwoord is gewijzigd. Je andere sessies zijn beëindigd."; mismatch "De wachtwoorden zijn niet gelijk." |
| Sessions | section heading "Sessies"; columns "Apparaat", "Ingelogd op", "Laatst actief"; label "Dit apparaat"; action "Beëindigen"; button "Alle andere sessies beëindigen"; unknown device "Onbekend apparaat"; hidden column heading "Acties" |
| End session (ConfirmDialog) | title "Sessie beëindigen?"; text "Het apparaat {apparaat} wordt uitgelogd."; buttons "Beëindigen", "Annuleren"; success "De sessie is beëindigd." |
| Other sessions (ConfirmDialog) | title "Alle andere sessies beëindigen?"; text "Je blijft alleen op dit apparaat ingelogd."; buttons "Beëindigen", "Annuleren"; success "Je andere sessies zijn beëindigd." |
| Email address | section heading "E-mailadres"; current "Huidig e-mailadres: {email}"; field "Nieuw e-mailadres"; button "E-mailadres wijzigen"; success "We hebben een bevestigingslink gestuurd naar {huidig e-mailadres}. Daarna volgt een link naar het nieuwe adres."; same address (client-side, case-insensitive, no request) "Dit is al je e-mailadres." |
| Mail old address | subject "Bevestig de wijziging van je e-mailadres"; text "Iemand wil het e-mailadres van je account bij {appnaam} wijzigen in {nieuw e-mailadres}. Was jij dat? Bevestig dan met de knop. Was jij het niet? Wijzig direct je wachtwoord."; button "Wijziging bevestigen" |
| Mail old address, address taken (OV-9) | subject "Je e-mailadres is niet gewijzigd"; text "Iemand wilde het e-mailadres van je account bij {appnaam} wijzigen in {nieuw e-mailadres}, maar dat adres hoort al bij een ander account. Er is niets gewijzigd. Was jij het niet? Wijzig direct je wachtwoord." |
| Mail new address | subject "Bevestig je nieuwe e-mailadres"; text "Bevestig dat dit je nieuwe e-mailadres is voor {appnaam}."; button "E-mailadres bevestigen" |
| Mail old address, after the change (OV-7) | subject "Je e-mailadres is gewijzigd"; text "Het e-mailadres van je account bij {appnaam} is nu {nieuw e-mailadres}. Je andere sessies zijn beëindigd. Was jij het niet? Neem direct contact op met een beheerder." |
| `/email-bevestigen` | title "E-mailadres bevestigen"; button "Bevestigen"; after step 1 "Gelukt. Open nu de link die we naar je nieuwe e-mailadres hebben gestuurd."; after step 2 "Je e-mailadres is gewijzigd." with link "Naar Mijn account" |
| Error texts | `WRONG_PASSWORD` "Je huidige wachtwoord klopt niet."; `SESSION_NOT_FRESH` "Log opnieuw in om dit te wijzigen."; `EMAIL_LINK_INVALID` "Deze link is verlopen of al gebruikt. Vraag de wijziging opnieuw aan." |

- **Focus order and keyboard:** sections in the order of the table; Enter submits the form of the section that has the focus; after an
  error the focus moves to the message (`role="alert"`); `ConfirmDialog` puts the focus on "Annuleren" and returns it to the button on close.

## Acceptance criteria

- **eigen-account/AC-1** — Given a signed-in `user`, when they choose "Mijn account" in the profile menu, then they see `/account` with the four sections. Test: `e2e/eigen-account.spec.ts`
- **eigen-account/AC-2** — Given `/account`, when they change their name to "Nieuwe Naam", then the message shows "Je naam is opgeslagen." and
  the profile menu (initials) and `/api/me` show the new name. Test: `e2e/eigen-account.spec.ts`
- **eigen-account/AC-3** — Given two sessions of the same user, when they set a new password with the correct current password,
  then the other session is gone (next request 401), they stay signed in themselves, the response contains no `token` and only the new password works. Test: `e2e/eigen-account.spec.ts`
- **eigen-account/AC-4** — Given an admin with an MFA session, when they change their password, then their new session has strength `mfa` and
  the same `createdAt` as the old one, and `/admin/accounts` works without a new TOTP code. Test: `e2e/eigen-account.spec.ts`
- **eigen-account/AC-5** — Given a wrong current password, when they submit, then they see "Je huidige wachtwoord klopt niet." and nothing has changed. Test: `e2e/eigen-account.spec.ts`
- **eigen-account/AC-6** — Given two sessions, when they end the other session via the dialog, then it disappears from the list and a
  request with that session gives 401; the own session has no button "Beëindigen" but the label "Dit apparaat". Test: `e2e/eigen-account-deel2.spec.ts`
- **eigen-account/AC-7** — Given three sessions, when they confirm "Alle andere sessies beëindigen", then only "Dit apparaat" remains in the list. Test: `e2e/eigen-account-deel2.spec.ts`
- **eigen-account/AC-8** — Given `gebruiker@template.test` with two sessions, when they request `nieuw@template.test`, open both links (Mailpit)
  and click "Bevestigen" each time, then their address is `nieuw@template.test`, they sign in with it and no longer with the old one, the other
  session is gone and the mail "Je e-mailadres is gewijzigd" is at the old address. Test: `e2e/eigen-account-deel2.spec.ts`
- **eigen-account/AC-9** — Given an email address of another account, when they request it, then they see the same message as for a free
  address, the new address receives nothing and the old address receives "Je e-mailadres is niet gewijzigd". Test: `e2e/eigen-account-deel2.spec.ts`
- **eigen-account/AC-10** — Given a session older than 10 minutes, when they request an email change, then they see "Log opnieuw in om dit te wijzigen." Test: `e2e/eigen-account-deel2.spec.ts`
- **eigen-account/AC-11** — Given an anonymous visitor or another signed-in user, when they open a confirmation link and click "Bevestigen",
  then nothing changes (anonymous: first `/login`; other user: `EMAIL_LINK_INVALID`). Test: `e2e/eigen-account-deel2.spec.ts`
- **eigen-account/AC-12** — Given a signed-in user, when they call `/api/auth/change-password` without `revokeOtherSessions` or with
  `false`, then `VALIDATION` and the password and other sessions stay unchanged. Test: `test/api/eigen-account.int.test.ts`
- **eigen-account/AC-13** — Given an anonymous visitor, when they call `/api/auth/send-verification-email` with the address of an
  invited account, then 404 and no mail; `/api/auth/verify-email` and `/api/auth/update-session` also give 404. Test: `test/api/eigen-account.int.test.ts`
- **eigen-account/AC-14** — Given a user with TOTP and a session with strength `password`, when they call `/change-password` or `/change-email`,
  then `MFA_REQUIRED` and nothing changes. Test: `test/api/eigen-account.int.test.ts`
- **eigen-account/AC-15** — Given a signed-in `user`, when they request `GET /api/me` and `GET /api/me/sessions`, then the response has
  exactly the English keys `id`, `name`, `email`, `role`, `twoFactor` and per session `id`, `device`, `createdAt`, `lastActiveAt`, `current`
  (ADR 0116, glossary); and `PATCH /api/me` with `{ name }` succeeds, with the old key `{ naam }` it fails with `VALIDATION` and the name stays
  unchanged (hard switch, OV-10).
  Test: `test/api/me-english-fields.int.test.ts`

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
| Sending the mail fails (request or step 1) | nothing changed; message, requesting again is possible | `INTERNAL_ERROR` |
| Invited account (no password yet) | cannot sign in, so n/a | — |
| Session expires while filling in | to `/login` with a message, then back to `/account` | `UNAUTHENTICATED` |

## Also affects

- `src/shared/permissions.ts`: `me:update`; contracts in `src/shared/contracts/me.ts`; error codes `WRONG_PASSWORD`, `SESSION_NOT_FRESH`,
  `EMAIL_LINK_INVALID` with texts in `src/web/copy/errors.ts`; limit `EMAIL_CHANGE_TTL_SECONDS` in `src/core/shared/limits.ts`.
- `src/core/api/auth` (options, hooks, `SessionInfo.sessionId`, services `profile` and `sessions`), `src/core/web/lib/auth.ts` (new steps in
  `authErrorCode`), mail layout (four new mails), `AuthConfig` gets a general `sendMail` next to `sendInvitation`.
- Mutations invalidate `me` and `me/sessions`; after an email change also `accounts`.
- **Protected paths:** new ADR (number via `feiten.mjs`) as an addition to ADR 0013 for `changeEmail`, `disabledPaths` and hooks; framework §6:
  `session_strength` is no longer set "only in the after-hook on 2FA verification", but is also carried over on `/change-password`.
- **English field names (ADR 0116, OV-10):** `src/api/routes/me.ts`, the web (`src/web/features/account/`, `src/web/lib/session.ts`,
  `src/web/features/layout/app-layout.tsx`, `src/web/dev/queries.ts`), tests with hand-made `/api/me` responses, e2e and
  `test/security/` follow the contract in the same PR; a changelog fragment with "Bij een update" names the old and new names for an app's own callers.
- **Session token in JSON:** `authGateway.handler` strips every `token` from JSON responses of `/api/auth/*` (spec `inloggat-dichten`, ADR 0075).

## Out of scope

Profile photo (`image`), deleting the account yourself (`/delete-user` stays closed), turning TOTP on or off yourself for `user`, "forgot password",
IP per session (OV-3), mail on a new sign-in. Making `stap`, the path `/me/email/bevestigen` and the export fields English (`exportKern`,
follows `app.export_me()`): a later item under "API contracts" in `docs/english-conversion.md` (owner, 2026-12-06).

## Test plan

- **Unit:** zod schemas of `me.ts` (limits from `limits.ts`); user-agent parser (table test); `authErrorCode`; `confirmEmail` (every Better
  Auth code and 23505 → `EMAIL_LINK_INVALID`); `can()` for `me:update` × role × session strength; copy word list.
- **pgTAP:** n/a (no migration); the existing invariant "`better_auth` closed" stays green.
- **Integration (`pnpm test:db`):** own routes: per forbidden situation (anonymous, admin without MFA) and invalid input; another user's session →
  `NOT_FOUND`; own session via `DELETE` → `VALIDATION`; session older than 7 days not in the list; AC-12, AC-13 (every newly closed path 404) and
  AC-14; after `change-password` strength and `createdAt` equal to the old ones, no `token`; taken address: only the neutral mail; address taken
  in between → `EMAIL_LINK_INVALID`; AC-15 (English keys, old key `naam` → `VALIDATION`) in `test/api/me-english-fields.int.test.ts`.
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
