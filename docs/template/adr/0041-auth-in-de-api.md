# 0041 — Auth: Better Auth in the API, sessions, CSRF and schema `better_auth`

Status: accepted

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Revised: 2026-12-25: point 4: idle time per app, at most and by default 12 hours, with a warning (spec idle-sign-out)

Revised: 2026-12-27: point 4: own session field staySignedIn (column kit_stay_signed_in): no idle end for a session with the choice "stay signed in on this device", never for an admin role (spec stay-signed-in)

Supersedes 0003, 0007 and 0010. Threshold: A4.
Consolidation without a change in substance (owner decision 2026-10-21, 0038 Consequences). Worked out in
0013, 0014,
0024 and 0026.

## Context

An app needs only frontend hosting and a Postgres backend ([0039](0039-stack-provider-neutraal-en-toolchain.md)).
An external identity provider is a third service; the owner wants no external login provider. Supabase, the default preference
for managed Postgres, already has a schema `auth` that an app cannot use or rename. Hono's `csrf()` covers only
form content types; a JSON POST slips through.

## Decision

1. **Library in the API** (was 0003; place was 0008). Better Auth, pinned exactly and at least 1.6.13, in `src/core/api/auth`,
   mounted on `/api/auth/*`. Only the plugins two-factor and (optionally) magic link; every other plugin needs an ADR.
2. **Storage** (was 0003; schema was 0010). Schema `better_auth` in the same Postgres. Tables are created via `auth generate`
   (pinned version) as SQL in a dbmate migration, owned by `app_migrator`; never via `auth migrate`. `auth_service` has
   `search_path = better_auth` and only DML on that schema. User IDs are `text`, `UserId` is a branded string;
   `public.user_roles.user_id` references `better_auth."user"(id)` with `on delete cascade`.
3. **Schema closed** (was 0010 Consequences). Nobody but `auth_service` has privileges on `better_auth`; the only exceptions
   are the column allowlist of `app_definer` (0014) and `blocked_at` (0026).
4. **Sessions** (was 0003). In the database; `session.cookieCache` off, so that revoking works at once. Cookie with
   `__Host-` prefix, `httpOnly`, `Secure`, `SameSite=Lax`, same-origin; no token in `localStorage`. Absolute 7 days, idle
   time per app from 5 minutes to 12 hours (default 12 hours) with a warning 2 minutes before. Own session field
   `staySignedIn` (column `kit_stay_signed_in`): no idle end for a session with the choice "stay signed in on this device",
   never for an admin role (spec [stay-signed-in](../specs/stay-signed-in.md)). `freshAge` 10 minutes for sensitive actions. On a change of password or 2FA: revoke all other sessions.
   Blocking means: user marked and sessions gone.
5. **MFA** (was 0003). Own session field `session_strength` (`password` | `mfa`), set only in an after hook on the
   2FA verification. `trustDevice` off; admins do not log in via magic link. `withUser()` passes `session_strength` on to
   Postgres.
6. **Abuse** (was 0003). Rate limiting with storage in the database; the IP only from a header set by the host. No
   account enumeration at sign-in and reset; email verification mandatory; refuse leaked passwords (HIBP
   k-anonymity) outside local. CAPTCHA only in staging and production.
7. **CSRF** (was 0007 points 1–5). Own middleware before all routes. For every request except GET, HEAD and OPTIONS:
   the media type of `Content-Type` is `application/json` (case-insensitive, parameters allowed), also without a body;
   at least one of `Sec-Fetch-Site` and `Origin` is present; every present header matches (`same-origin`, or `Origin` exactly
   equal to `APP_ORIGIN`); one of those three headers duplicated or as a list counts as not matching. Otherwise 403 with
   `CSRF_REJECTED`. Clients send `Content-Type` with every non-GET request, the Better Auth client too. No `cors()`.
8. **GET changes no state** (was 0007). Exception from the library: GET links that create a session (email verification,
   magic link) open a screen that confirms the action with a POST, against login CSRF.
9. **Outside `defineRoute`** (was 0003 Consequences). `/api/auth/*` does not go through `defineRoute`; the full list of
   exceptions is in `docs/framework.md` §3.

## Alternatives

- **External OIDC provider** (Keycloak, Zitadel, Auth0; was 0003): more strongly separated, but a third service per app.
- **Supabase Auth (GoTrue) separately in a container** (was 0003): an extra container everywhere, and tied to Supabase.
- **Build it ourselves** (was 0003): too much security risk.
- **Hono's `csrf()`** (was 0007): does not cover JSON.
- **CSRF token (double submit)** (was 0007): extra client logic; `SameSite=Lax` plus this check covers the known vectors
  for a same-origin JSON API.
- **Only `Origin` or only `Sec-Fetch-Site`** (was 0007): refuses clients that lack that one header. "At least one
  present, all present ones match" accepts both and refuses a present wrong header.

## Consequences

- Local equals production for auth, without an extra container (was 0003).
- Two connections per request: the session as `auth_service`, data via `withUser()` (was 0003; measured in
  0012).
- The seed goes via the auth API (password hashes), with a fixed TOTP secret for the local admin (was 0003).
- Clients without both headers (curl, server to server) are refused; such clients do not exist for this API (was 0007).
- The test matrix is mandatory for the CSRF middleware and counts as its acceptance criteria; it is in
  `src/core/api/http/csrf.test.ts` row by row (was 0007).
