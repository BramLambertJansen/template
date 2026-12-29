---
status: proposed # voorstel | goedgekeurd | vervallen — architect of hoofdsessie zet de status in het voorstel, de merge door de eigenaar is het besluit (ADR 0046); gebouwd volgt uit de AC-dekking (ADR 0104)
namespace: wachtwoordherstel
---

# Forgotten password: self-service reset, to be enabled per app

[ADR 0043](../adr/0043-accounts-uitnodigen-mfa-en-beheer.md) keeps "wachtwoord vergeten" closed (`/request-password-reset` returns
404, R-AUTH-04) and names it as later work: "een pad uit `disabledPaths` plus een scherm, met een eigen tokengeldigheid". That
fits an app with a handful of accounts that an administrator knows. Trigger for this spec: request of the owner
(2026-11-23), app need: an app with many ordinary users cannot route every forgotten password through an administrator.
The reset link by an administrator (spec [accountbeheer-uitbreiding](accountbeheer-uitbreiding.md), ST-02) continues to exist alongside it.

**Requires a decision PR first**: revision of ADR 0043 point 3 and of R-AUTH-04 and R-EXC-03 (two more screens without a
`can()` guard). This is auth in core: risk work with a separate tester (R-WORK-04).

**Off by default.** An app turns it on in its composition root; an app that does nothing behaves exactly as now.

## Goal

A user with an active account who has lost their password sets a new password without the help of an administrator
via a one-time link to their email address, without the app revealing whether an address has an account.

## Roles and who sees what

| Who | Request | Set a new password |
|---|---|---|
| anonymous, address of an active account (with credential, not blocked, not deactivated) | always the same confirmation; one mail goes out | with a valid link: yes; then log in, no session from the link |
| anonymous, unknown address or an invited, blocked or deactivated account | the same confirmation, in the same time; no mail goes out | not applicable |
| account with an admin role | like an active account (OV-1) | yes; the second factor stays, so the new password alone gives no admin session |
| logged-in user | the screens redirect to the start page; changing the password goes via the own account | |

With the switch off: neither screen exists (the router does not know them) and `/api/auth/request-password-reset` returns 404.

## Data changes (with grants)

No new table. One new migration for the limit per address (below) and two kinds in `app.claim_one_time_use`:

- **`app.consume_reset_request(p_email_hash text)`** → `boolean`, class `auth` (`execute` only to `auth_service`),
  `security definer`, owner `app_definer`, `set search_path = ''`: counts in the existing rate limit table a window per
  hashed address and returns `false` above `PASSWORD_RESET_MAX_PER_HOUR`. The address itself is not stored. Line in
  `db/tests/functions.sql`.
- The reset link is one-time via the existing `app.claim_one_time_use` (spec inloggat-dichten); if that function has a fixed
  list of kinds, `password-reset` is added in the same migration.

The tokens themselves are in `better_auth.verification`, like those of an invitation (R-DB-13: no direct access from app code).

## Routes and error codes

No route via `defineRoute`: both paths belong to Better Auth under `/api/auth/*` (exception R-EXC-02).

| Method | Path | Who | Outcome |
|---|---|---|---|
| POST | `/api/auth/request-password-reset` — `{ email }` | anonymous | switch off: 404. On: always 200 `{ ok: true }`, also for an unknown address or above the limit per address; `RATE_LIMITED` only on the limit per IP; `VALIDATION` on an invalid body |
| POST | `/api/auth/reset-password` — `{ token, newPassword }` | anonymous | existing path (invitations). With a reset token: sets the password, revokes all sessions of the account, returns no session and no token |

**Error code**: the existing core code `RESET_LINK_INVALID` (in core with its text since account-module PR 4,
like `INVITATION_INVALID`; an own text through `overrideTexts` in `src/web/copy/errors.ts`) for an expired, used, revoked or unknown reset link. A weak or leaked password
gives the existing codes of setting a password on an invitation.

**Switch**: `passwordReset: true` in the auth configuration that `src/api/server.ts` passes to `createAuth`. On means:
`/request-password-reset` leaves `disabledPaths`, and the web side gets the same value as a public build value so that the
screen routes and the link on `/login` only exist then. `createAuth` refuses the switch at `APP_ENV=staging` or
`production` as long as the condition of OV-3 is not met.

**Flow of a request** (hook in `src/core/api/auth`):

1. limit per IP via the existing rate limit of Better Auth, with its own rule for this path (`PASSWORD_RESET_IP_MAX` per
   `PASSWORD_RESET_IP_WINDOW_SECONDS`);
2. the address is normalized as at login; unknown, without a credential account, blocked or deactivated: no
   token, no mail;
3. limit per address via `app.consume_reset_request`; above it: no token, no mail;
4. open reset tokens of the account expire, one new token is created with validity `PASSWORD_RESET_TTL_SECONDS`;
5. the mail goes into the queue (OV-2) with a link to `${APP_ORIGIN}/wachtwoord-herstellen?token=…`;
6. the response is `{ ok: true }` in all cases. Steps 2 to 5 run after the response or in constant time: the
   response time must not reveal whether the address exists.

**Flow of setting the password**: the token is claimed with `app.claim_one_time_use` (two simultaneous attempts: one
succeeds); the account has not been blocked or deactivated in the meantime (otherwise `RESET_LINK_INVALID`); the password meets
`MIN_PASSWORD_LENGTH`, `MAX_PASSWORD_LENGTH` and the check for leaked passwords; `session_version` goes up so that every
existing session expires (R-AUTH-08); a confirmation mail goes to the address. The second factor and the role do not change.
`sendResetPassword` chooses the mail on the existence of a credential account: without one it is an invitation (unchanged, link
to `/uitnodiging`), with one it is a reset.

**Limits** in `src/core/shared/limits.ts`: `PASSWORD_RESET_TTL_SECONDS = 3600`, `PASSWORD_RESET_MAX_PER_HOUR = 3` (per address),
`PASSWORD_RESET_IP_MAX = 10` per `PASSWORD_RESET_IP_WINDOW_SECONDS = 3600` (OV-4). `INVITATION_TTL_SECONDS` stays 7 days.

## Integration

n/a — no new external service; the mails go via the existing mail path (spec [mail-outbox](mail-outbox.md),
`createSmtpMailer` in `src/core/api/mail/smtp.ts`), unchanged.

## Copy the shape of

- `src/core/api/auth/options.ts` — `disabledPaths`, `sendResetPassword` and the token validity.
- `src/core/api/auth/invitations.ts` — letting open tokens expire before a new token.
- `src/core/api/auth/one-time-use.ts` — one-time claiming of a link.
- `src/core/api/auth/mailing.ts` — one mail per kind on the base template `src/core/api/mail/layout.ts`.
- `db/migrations/20261103160000_one_time_use.sql` — function of class `auth`, only for `auth_service`.
- `test/auth/one-time.int.test.ts` — one-time use, also with two simultaneous attempts.
- `src/core/web/account/login/login-page.tsx` — `CenteredCard` with a form without AppShell.
- `src/web/routes/uitnodiging.tsx` — public screen route in the thin form of the account module (PR 4 there), with ErrorBoundary; its screen `InvitationPage` in core has a token from the URL, a password field and goes on to `/login`.
- `e2e/account-lifecycle.spec.ts` — e2e with Mailpit: open mail, follow link, log in.

## Reuse and UX

- **Existing components**: `CenteredCard`, `Form`, `FormField`, `FormErrorSummary`, `Input`, `PasswordInput`, `Button`
  (`busy`), `Notice`, `NavLink`. No new component.
- **Screens** (both without AppShell, like `/login`):
  - `/wachtwoord-vergeten`: one field for the email address. After submitting, the confirmation replaces the form.
  - `/wachtwoord-herstellen?token=…`: new password and repetition. Without a token or with an invalid token: the message of
    `RESET_LINK_INVALID` with a link to `/wachtwoord-vergeten`. After success on to `/login` with the confirmation.
  - `/login` gets the link "Wachtwoord vergeten?" below the form, only with the switch on.
- **States per screen**: loading (none: there is no data beforehand), empty (the empty form), error (field error or `Notice`), busy
  (`busy` on the button, fields cannot be changed), success (confirmation), stale (a link that has been used or has expired in the meantime:
  `RESET_LINK_INVALID`).
- **All visible text verbatim** (`src/web/copy/ui.ts` and `src/web/copy/errors.ts`):

  | Place | Text |
  |---|---|
  | Link on `/login` | "Wachtwoord vergeten?" |
  | Title `/wachtwoord-vergeten` | "Wachtwoord vergeten" |
  | Explanation | "Vul je e-mailadres in. Je krijgt een link om een nieuw wachtwoord in te stellen." |
  | Field label / button | "E-mailadres" / "Link versturen" |
  | Confirmation | "Als dit adres bij een account hoort, staat er binnen enkele minuten een mail in je inbox. De link werkt één uur." |
  | Link back | "Terug naar inloggen" |
  | Title `/wachtwoord-herstellen` | "Nieuw wachtwoord instellen" |
  | Field labels / button | "Nieuw wachtwoord" / "Nieuw wachtwoord herhalen" / "Wachtwoord instellen" |
  | Confirmation on `/login` | "Je wachtwoord is gewijzigd. Log in met je nieuwe wachtwoord." |
  | `RESET_LINK_INVALID` | "Deze link is verlopen of al gebruikt. Vraag een nieuwe aan." |
  | Reset mail, subject | "Nieuw wachtwoord instellen" |
  | Reset mail, text | "Je hebt gevraagd om een nieuw wachtwoord. Stel het in via de knop hieronder. De link werkt één uur en één keer. Heb je dit niet gevraagd? Dan hoef je niets te doen; je wachtwoord blijft hetzelfde." |
  | Reset mail, button | "Wachtwoord instellen" |
  | Confirmation mail, subject | "Je wachtwoord is gewijzigd" |
  | Confirmation mail, text | "Het wachtwoord van je account is zojuist gewijzigd. Was jij dit niet? Neem dan contact op met de beheerder." |

  "Eén uur" in the texts follows `PASSWORD_RESET_TTL_SECONDS` via `format`; a test keeps text and limit equal.
- **Focus order and keyboard**: focus on the first field on opening; after submitting on `/wachtwoord-vergeten` the focus goes
  to the confirmation (`role="status"`); on an error to `FormErrorSummary`. Everything works with Tab and Enter.

## Acceptance criteria

- **wachtwoordherstel/AC-1** — Given the switch off, then `POST /api/auth/request-password-reset` returns 404, the router does not know
  `/wachtwoord-vergeten` and `/wachtwoord-herstellen` and the link is not on `/login`; the existing test per path from
  `disabledPaths` stays green. Test: `test/auth/wachtwoordherstel-uit.int.test.ts` (new)
- **wachtwoordherstel/AC-2** — Given the switch on and an active account, when the address is requested, then
  exactly one mail arrives in Mailpit with a link to `/wachtwoord-herstellen?token=…` and the response is `{ ok: true }`. Test: `test/auth/wachtwoordherstel.int.test.ts` (new)
- **wachtwoordherstel/AC-3** — Given an unknown address and an invited, a blocked and a deactivated account, then
  the response is byte for byte equal to that of AC-2, and no mail and no token are created. Test: `test/auth/wachtwoordherstel.int.test.ts` (new)
- **wachtwoordherstel/AC-4** — Given a hundred requests for an existing and a hundred for an unknown address, then the
  work of steps 2 to 5 does not happen before the response (the test counts: at the response no token has been written yet and no mail
  offered) or it runs through the same path for both. Test: `test/auth/wachtwoordherstel-timing.int.test.ts` (new)
- **wachtwoordherstel/AC-5** — Given `PASSWORD_RESET_MAX_PER_HOUR` requests for one address within the window, then the
  next one still returns `{ ok: true }` and no further mail arrives; after the window it does again. Test: `test/auth/wachtwoordherstel.int.test.ts` (new)
- **wachtwoordherstel/AC-6** — Given `PASSWORD_RESET_IP_MAX` requests from one IP within the window, then the next one returns
  `RATE_LIMITED`, regardless of the address. Test: `test/auth/wachtwoordherstel.int.test.ts` (new)
- **wachtwoordherstel/AC-7** — Given two requests in a row for the same account, then only the link from the last
  mail works; the first returns `RESET_LINK_INVALID`. Test: `test/auth/wachtwoordherstel.int.test.ts` (new)
- **wachtwoordherstel/AC-8** — Given a valid link, when the new password is set, then the old
  password no longer logs in and the new one does, all earlier sessions of the account are invalid, the response has no
  `token` and it sets no session cookie. Test: `test/auth/wachtwoordherstel.int.test.ts` (new)
- **wachtwoordherstel/AC-9** — Given a valid link, when it is used twice at the same time, then exactly one
  attempt succeeds and the other returns `RESET_LINK_INVALID`; after `PASSWORD_RESET_TTL_SECONDS` every attempt returns `RESET_LINK_INVALID`. Test: `test/auth/wachtwoordherstel-eenmalig.int.test.ts` (new)
- **wachtwoordherstel/AC-10** — Given a link, when the account is blocked or deactivated afterwards, then
  setting the password returns `RESET_LINK_INVALID` and the password stays unchanged. Test: `test/auth/wachtwoordherstel.int.test.ts` (new)
- **wachtwoordherstel/AC-11** — Given an account with an admin role and TOTP, when the password has been reset, then
  login still asks for the second factor and the TOTP secret is unchanged; without a code an admin route returns `MFA_REQUIRED`. Test: `test/auth/wachtwoordherstel.int.test.ts` (new)
- **wachtwoordherstel/AC-12** — Given a password shorter than `MIN_PASSWORD_LENGTH`, longer than `MAX_PASSWORD_LENGTH` or
  known as leaked, then the same code as when accepting an invitation, the link stays usable and the
  password does not change. Test: `test/auth/wachtwoordherstel.int.test.ts` (new)
- **wachtwoordherstel/AC-13** — Given an invited account, then the invitation mail still goes to `/uitnodiging`
  with validity `INVITATION_TTL_SECONDS`, and a reset link never has that validity. Test: `test/auth/wachtwoordherstel.int.test.ts` (new)
- **wachtwoordherstel/AC-14** — Given a successful reset, then one confirmation mail arrives with the verbatim subject, and
  neither mail contains the password or a session token. Test: `test/auth/wachtwoordherstel.int.test.ts` (new)
- **wachtwoordherstel/AC-15** — Given `APP_ENV=staging` or `production` without the condition of OV-3, when the API starts
  with the switch on, then `createAuth` refuses with a message that names the switch. Test: `src/core/api/auth/options-password-reset.test.ts` (new)
- **wachtwoordherstel/AC-16** — Given the switch on, when a user goes through the whole flow via `/login` → "Wachtwoord vergeten?"
  against the real stack, then they see every text verbatim, log in with the new password, and axe finds no violations on
  both screens at 375 and 1280 px. Test: `e2e/wachtwoordherstel.spec.ts` (new)
- **wachtwoordherstel/AC-17** — Given a logged-in user, when they open either screen, then they land on the
  start page. Test: `e2e/wachtwoordherstel.spec.ts` (new)

## Edge cases

| Situation | Behavior | Error code |
|---|---|---|
| Address with different capitals or spaces around it | normalized as at login | |
| The link is opened by a mail scanner (GET) | a GET changes nothing; only the POST with the password claims the token (R-AUTH-05) | |
| The email address of the account changes after the request | the link expires | `RESET_LINK_INVALID` |
| Invitation and reset mixed up | an invitation token only works for `/uitnodiging` behavior (creating a credential); a reset token never for an account without a credential | `RESET_LINK_INVALID` |
| The mail cannot be sent | the requester notices nothing; the queue retries (OV-2) | |
| Body with an extra field | refused | `VALIDATION` |

## Also affects

- `docs/framework.md`: R-AUTH-04 (path open with the switch), R-EXC-03 (two screens), R-AUTH-05 (token validity of the reset).
- ADR 0043 point 3 (decision PR) and the test per path from `disabledPaths`.
- `check:secdef`, `db/tests/functions.sql`, `db/tests/rate_limits.sql`; `e2e/rate-limit.spec.ts` stays green.
- The security suite: the path is anonymous and goes into the list of paths without login with its own negative cases.
- `docs/operations/eerste-admin.md`: an administrator who has also lost their second factor still uses the runbook.
- Audit: an audit line for self-service reset needs its own writer for Better Auth actions without admin (`app.audit_account_action`
  requires `app.is_mfa_admin()`, ADR 0051 point 2) and its own decision; until that exists, no line. ST-04 (archived) only covered admin actions.

## Out of scope

- Self-registration; recovery of a lost second factor (backup codes: ST-02).
- Logging in with a magic link as a replacement for the password.
- Recovery via SMS or security questions.
- CAPTCHA itself (ST-10); this spec only records the dependency (OV-3).

## Test plan

- Integration tests against the real stack with Mailpit, with the switch on and off (two app instances in the test).
- pgTAP for the new function; race test on two connections for the one-time use.
- e2e at 375 and 1280 px with axe and CSP on.
- The existing auth integration tests run green unchanged (R-AUTH-09); a changed existing test is listed with its reason in the PR.

## Open questions

A question without a recommendation (the owner chooses) blocks `goedgekeurd`; a question with a recommendation may stay. `check-docs` counts every line in this section with the warning sign and "open" (also with U+FE0F or a capital letter, also without a bullet).

- **OV-1** — May an account with an admin role reset its own password. Recommendation: yes; the second factor stays mandatory, so a
  hijacked mailbox alone gives no admin session. The alternative (admin roles only via the reset link of another
  administrator) locks out the last administrator.
- **OV-2** — Build before or after the mail outbox (ST-03). Recommendation: after it. At ST-02 the roadmap asks not to copy a synchronous mail path
  if the outbox becomes the applicable route, and putting it in the queue costs the same time for every address (AC-4).
- **OV-3** — Condition for being allowed to turn the switch on in staging and production. Recommendation: CAPTCHA on the request path
  (R-AUTH-05; comes with ST-10); until that exists `createAuth` refuses the switch outside `local` and `test`.
- **OV-4** — The four limit values. Recommendation: link valid for one hour, three mails per address per hour, ten requests per IP per hour.
- **OV-5** — A request for an invited account that has no password yet. Recommendation: no mail; inviting again
  stays with the administrator, otherwise anyone can get an invitation extended.
- **OV-6** — The confirmation mail after a successful reset. Recommendation: yes, always; it is the only signal for the owner
  of the account if someone else used the link.
