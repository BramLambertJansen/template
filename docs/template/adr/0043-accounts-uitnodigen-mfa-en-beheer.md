# 0043 — Accounts: inviting, MFA, dev login, own account and blocking

Status: accepted

Revised: 2026-11-26: changed by [0113](0113-herstelcodes-voor-totp.md) points 3, 5 (recovery codes: two backup-code paths open)

Revised: 2026-11-15 (#715): by ADR 0092 points 3, 4 and 5, points 13, 15 and 16: the dev login validates against the registry, and the MFA requirement, blocking and the countable admin hang on the flag `beheer` instead of the name `admin`

Revised: 2026-11-03 (#469): changed by [0075](0075-eenmalige-codes-en-geen-sessietoken-in-json.md) (three points
under Consequences)
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Revised: 2026-12-25: names `pnpm account:recover` next to `pnpm admin:create`, for an account that must not become admin (spec
[accountbeheer](../specs/accountbeheer.md)); no change in decision

Supersedes 0013, 0014,
0024 and 0026. Threshold: A4. Consolidation without
a change in substance (owner decision 2026-10-21, 0038 Consequences).

## Context

Accounts live in Better Auth, in the closed schema `better_auth` (ADR 0003, 0010). The specs
[accountbeheer](../specs/accountbeheer.md), [accountbeheer-uitbreiding](../specs/accountbeheer-uitbreiding.md) and
[eigen-account](../specs/eigen-account.md) ask for: no self sign-up or "forgot password", an admin who invites
and blocks, admins always with TOTP, an account list, a local role switcher, and a user who manages their own name,
password, sessions and email address. Many endpoints of Better Auth do not fit that: they are anonymous, send
session tokens to the browser, do not know `limits.ts` or create sessions themselves. The admin plugin has its own role model next to
`user_roles`. The agent adopted the points from 0024 under a mandate; at the consolidation the owner chose "same decisions,
compact" (0038).

## Decision

**Inviting**

1. **Create without a credential** (was 0013 points 1–2). `POST /api/accounts/invite` (admin with MFA) creates the user
   server-side via `internalAdapter.createUser`, with name (set by the admin) and email, `emailVerified: false`, without a
   credential account; the role goes into `user_roles` in the same step. "Invited" = no credential account. Then
   `requestPasswordReset` server-side; the mail links to `${APP_ORIGIN}/uitnodiging?token=…`.
2. **Accepting** (was 0013 points 3–5). Via `POST /api/auth/reset-password`, which creates the credential account; the hook
   `databaseHooks.account.create.after` then sets `emailVerified: true` (only within a request). Then `/login`, no
   session from the link. Token 7 days, password at least 12 characters (both from `limits.ts`). Inviting
   again first deletes the open reset tokens, so that only the newest link works.

**Public closed**

3. **`disabledPaths`, 404 with a test per path** (was 0013, 0024 point 1): `/sign-up/email`, `/request-password-reset`,
   `/two-factor/send-otp`, `/two-factor/verify-otp`, the three backup code paths, `/update-user`, `/update-session`,
   `/list-sessions`, `/revoke-session`, `/revoke-sessions`, `/revoke-other-sessions`, `/send-verification-email` and
   `/verify-email` (plus `/delete-user`, ADR 0022). `authHandler` intercepts the GET redirect `/reset-password/<token>` by prefix. `disableSignUp` stays
   `false`, because it also affects the internal call. No extra plugin.

**MFA and sessions**

4. **`session_strength`** (was 0013 points 6–8, 0024 point 5). Session field, `input: false`, default `password`. The after hook on
   `/two-factor/verify-totp` sets a new session to `mfa` (signing in and enrolling alike); after `/two-factor/disable` it becomes
   `password`.
5. **No `trustDevice`** (was 0013 point 9). A before hook refuses `trustDevice: true`. Whoever lost their TOTP: 0113 point 6.
6. **Client IP** (was 0013). Only the header from `CLIENT_IP_HEADER` counts, mandatory outside `local`/`test`; without that
   variable no header at all.

**Own account** (was 0024)

7. **Own routes** (was 0024 point 2). Name, showing and ending sessions, revoking other sessions and confirming an email change
   go via `defineRoute` (`me:read`/`me:update`), with `ctx.services` on `internalAdapter` or `auth.api.*` and
   always the user from `ctx.actor`. Session lists never contain a token, IP or raw user agent. Confirming passes the
   headers of the request on to Better Auth, so that the link is bound to the signed-in user (`INVALID_USER`).
8. **Changing the password** (was 0024 point 3). Only with `revokeOtherSessions: true` (otherwise `VALIDATION`); the new session
   inherits both strength and `createdAt` from the old one, and the response contains no token. With 2FA on, changing password and email
   requires an `mfa` session (`MFA_REQUIRED`).
9. **Changing the email** (was 0024 points 3–4). Only with a fresh session (`SESSION_NOT_FRESH`). Mail to the old and the
   new address, valid for `EMAIL_CHANGE_TTL_SECONDS`, link to `/email-bevestigen` which confirms with a POST; only the two
   change-email token types are valid (`EMAIL_LINK_INVALID`). An address already taken gives a neutral mail and the same response.
   `/verify-email` requires a session. After step 2 the service revokes the other sessions and mails the old address. Without
   `sendMail`, changing is off.

**Account list and dev login** (was 0014)

10. **`app.accounts`** (was 0014 point 2, 0026 point 5). View owned by `app_definer`, `security_barrier`, rows only when
    `app.is_mfa_admin()`; status `blocked`, `deactivated` (ADR 0052), `active` or `invited`. From `better_auth`, `app_definer` reads only
    `"user"(id, name, email, "createdAt", blocked_at, last_login_at, deactivated_at, session_version)` (the last three since ADR 0052) and `account("userId", "providerId")`: no password, sessions or
    TOTP secrets, and no grant on `better_auth.session`. The allowlist is in `db/tests/invarianten.sql`; every other
    grant, an extra column too, fails. A new column needs an ADR.
11. **Query builder** (was 0014 point 3). `src/api` may import `drizzle-orm` and `drizzle-orm/pg-core`, never a driver.
12. **Services** (was 0014 point 4). `createRouteKit<Permission, Services>` and `createApp({ services })` provide `ctx.services`.
13. **Dev login** (was 0014 point 1). `POST /api/dev/login-as` exists only with `APP_ENV=local` (otherwise 404), goes through the
    CSRF check, accepts only `{ rol: 'user' | 'admin' }` and really signs in as the seed account; for the admin the
    server fills in the TOTP, so that the session is `mfa`. Exception in framework §3.

**Blocking** (was 0026)

14. **Column and privilege** (was 0026 points 1–2). `better_auth."user".blocked_at` (Better Auth field, `input: false`), via the
    generated auth schema SQL in a new migration, never `auth migrate`. `app_definer` gets `select` and `update` on only that column; the only write exception on
    `better_auth` besides `auth_service`.
15. **`app.set_account_blocked(id, blocked)`** (was 0026 point 3). `security definer` owned by `app_definer`, only for
    `app_authenticated`. Order: no MFA admin → `FORBIDDEN`; unknown → `NOT_FOUND`; unblocking is idempotent without further
    checks; blocking refuses the own account (`OWN_ACCOUNT`) and an invitation (`ACCOUNT_INVITED`), is idempotent
    (`blocked_at` keeps the first moment), takes the last-admin lock and fails with `LAST_ADMIN` if no countable admin
    remains. An audit row in the same body, only on a real change; an idempotent call writes nothing.
16. **Countable admin** (was 0026 point 4). Role `admin`, with a credential account and without `blocked_at`. The trigger on `user_roles`
    uses the same definition and the same lock.
17. **Refusing the session** (was 0026 point 6). The guarantee sits in `authGateway.getSession`: on `blockedAt` it deletes the
    sessions and returns no session. `session.create.before` returns `ACCOUNT_BLOCKED` on sign-in via an endpoint. At sign-in the web
    shows the ordinary sign-in error (no oracle); the text about blocking is only in the admin list.
18. **Route** (was 0026 point 7). `POST /api/accounts/:id/block`: first the function in `withUser()`, after the commit revoke
    the sessions; if that fails, point 17 stops them. Unblocking only calls the function.

## Alternatives

- **Admin plugin of Better Auth** (was 0013, 0026): roles in the session clash with `user_roles`; `banUser` cannot be atomic
  with the last-admin rule.
- **Own invitation table and accept route** (was 0013): a public route outside `defineRoute`; rejected by the owner.
- **Dev login as a `defineRoute` with a public permission** (was 0014): a permission "everyone", also outside local.
- **Merging the account list via Better Auth** or the view as `app_migrator` (was 0014): outside RLS, or runs with all privileges.
- **Leaving endpoints of Better Auth open** (was 0024): tokens in the browser, no limits from `limits.ts`.
- **TOTP again after a password change** (was 0024): every change then extends the MFA session.
- **Block in `app` or `user_roles`** (was 0026): Better Auth cannot read it; an extra connection per session.
- **Writing via `internalAdapter`** or **only the create hook** (was 0026): not atomic with the last-admin check, or a
  session between blocking and revoking stays valid.

## Consequences

- `internalAdapter` and the databaseHooks are not a public API: at every update of `better-auth` the integration tests prove
  that inviting, closed paths, hooks, `session_strength` and blocking still work; Renovate does not group `better-auth`.
- TOTP codes are reusable within the window; covered by rate limit and lockout (was 0013).
- An email link is stateless and reusable within its validity (was 0024).
- An invited or blocked admin does not count as the last admin. The serialization relies on `read committed`; a
  stricter isolation in `withUser()` needs a new race test (was 0026).
- Signing in (`/sign-in/email`, `/two-factor/verify-totp`) still returns the session token in the JSON; stripping it is a separate
  core task (was 0024, spec eigen-account).
- The seed accounts and the fixed TOTP secret are also the access of the dev login; they exist only locally (was 0014).
- "Forgot password" later is a path out of `disabledPaths` plus a screen, with a token validity of its own (was 0013).
