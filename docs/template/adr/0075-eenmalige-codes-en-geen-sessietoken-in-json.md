# 0075 — One-time TOTP codes and email links, no session token in JSON

Status: accepted

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Revises in [0043](0043-accounts-uitnodigen-mfa-en-beheer.md) three points under Consequences: "TOTP codes are reusable within
the window", "An email link is stateless and reusable within its validity" and "Signing in still returns the session token
in the JSON". Also revises R-LAYER-05 ("Better Auth as `auth_service`, only schema `better_auth`") and the function catalogue
(`client` or `intern`) for one function. Thresholds: A2 (auth, grants), A3 (widening the rights of `auth_service`), A4
(changing 0043). Worked out in: [spec](../specs/inloggat-dichten.md). Trigger: review of
3 November 2026 (finding P7); the three points are listed as "Known gap" in R-AUTH-06, but on no roadmap item.

## Context

Better Auth (pinned at 1.7.7; 1.7.15 is no different) leaves open three things that the framework itself names as a gap.

1. **TOTP code reusable.** The two-factor plugin accepts a code in a window of one step before and after (step
   30 seconds), so about 90 seconds, and does not remember that a code has already been used. Rate limit and lockout count
   only wrong codes; a correct code always gets through. RFC 6238 (section 5.2) and the OWASP MFA Cheat Sheet require that a
   verifier does not accept the same code again after a successful check. Whoever knows the password and sees or intercepts
   a used code (looking over a shoulder, screen sharing, a keylogger or browser extension, a proxy that logs forms) signs in
   as that user within that minute and a half, with an MFA session. For an admin that is the heaviest role.
2. **Email link reusable.** This concerns only the two links of the email change: stateless JWTs that are valid for an hour
   and that the server cannot revoke. Confirming link 1 (to the old address) again sends mail 2 again. Link 2
   usually no longer works after use because the old address is gone, but after A→B and then B→A within the hour the old
   link 2 works again. A JWT signature moreover has more than one valid spelling in base64url. The invitation link is already one-time: Better Auth deletes its row on use. The severity is
   low (a repeated mail, a link that cannot be stopped), but "every link works once" is the expectation of a
   user and the rule that all other links already follow.
3. **Session token in JSON.** `/sign-in/email` and `/two-factor/verify-totp` return the session token in the body, `/get-session`
   as `session.token`. The severity today is low: the cookie is signed with the secret and the bearer plugin is off, so the
   raw token alone is not a sign-in key. Still it does not belong in the browser: it is the key with which the server looks up
   the session; one later step (bearer plugin on, a logged response body, a leaked secret) turns it into a credential; and
   `httpOnly` is meant precisely to let no script in the page read a session key (R-AUTH-02). `/change-password` we already
   strip per path (spec eigen-account); that is a list that falls behind as soon as Better Auth adds an endpoint.

## Decision

1. **One mechanism for one-time use: claiming in the database.** A new table `app.one_time_use` (key, expiry time),
   writable only via one security definer function `app.claim_one_time_use`. It sets a key in one upsert that overwrites only
   an expired key, and says whether the claim is new. Why the database: the primary key makes the claim
   atomic, also with two simultaneous requests or several API processes; an in-memory list in the process cannot do that. Why
   a table of its own in `app`: `better_auth` holds only tables of Better Auth (R-DB-13), and `app` gives RLS, grants and
   a place in `app.retention` following the same pattern as `app.rate_limits`. Only `auth_service` may execute the
   function; that is the only role outside `app_definer` that can reach it, and the only new grant across the schema boundary.
   For that the function catalogue gets a third class `auth` (only `auth_service`), and a new invariant guards that
   `auth_service` gets nothing else outside `better_auth`.
2. **TOTP: claim before verification.** A before hook on `/two-factor/verify-totp` claims a hash of user and code, valid
   longer than the window. If the code has already been claimed, the same answer as for a wrong code (no oracle "this code has
   already been used"). Why before the check and also for a wrong code: only then does exactly one win with two simultaneous
   requests with the same code; a claimed wrong code costs nobody anything. Internal calls without an HTTP request (only the
   local dev login, which already bypasses TOTP with a fixed secret) do not claim; a test guards that no other is added (spec OV-3).
3. **Email link: claim before confirming.** The own confirm route first checks what can be checked without a secret
   (form, validity, and that the token belongs to the actor's account), then claims a hash of actor plus the signed content
   of the token (without the signature, so that every spelling gives the same key) until the token expires, and confirms only
   on a new claim. A second time gives the existing message `EMAIL_LINK_INVALID`. Why the actor in the key: the
   claim falls before the signature check, so a forged token may only be able to occupy its own key. The token itself
   is never stored, only the hash.
4. **No `token` in a JSON response of `/api/auth/*`.** The gateway for Better Auth removes every property `token` from every
   JSON response, at every depth, before it reaches the browser; status and cookies stay the same. Why in the gateway and
   not per path: one place, fail-closed, also for endpoints that an update of Better Auth adds.
5. **Evidence per gap** with an integration test against the real stack that fails on the current code, so that every update of
   `better-auth` proves them again (R-AUTH-09). After the build "Known gap" disappears from R-AUTH-06.

## Alternatives

- **Last used time step per user** (stricter: also refuses an older code from the window after a newer one). Requires
  decrypting the TOTP secret itself and computing the code itself, with internal functions of Better Auth or own
  crypto code. More risk than it yields; the claim per code satisfies RFC 6238.
- **The `verification` table of Better Auth with a partial unique index.** No new table, but own rows in a
  table that Better Auth owns (R-DB-13) and dependent on its naming of identifiers.
- **Claim in the memory of the API process.** Not atomic across several processes and gone after a restart.
- **Claim after the check.** Two simultaneous requests with the same code then both get through.
- **Strip the token per path in after hooks.** Every new endpoint is a new gap until someone sees it.
- **Wait for Better Auth.** None of the three is in a released version; we would then keep the gaps open indefinitely.

## Consequences

- If a request fails after the claim for another reason, that code no longer works: the user waits for the next one
  (at most 30 seconds). If mail 2 of an email change is lost, the user starts the change again.
- `auth_service` gets `usage` on schema `app` and `execute` on one function; R-LAYER-05, the function catalogue and a new
  invariant record that.
- A used code is refused faster than a wrong one (no check needed). Accepted: whoever measures that only knows that
  a code they saw was correct shortly before.
- Tests that sign in twice with the same secret within the same 30 seconds fail from now on. The test helpers for TOTP
  therefore give at most one code per time step. The integration test "link 1 opened again: mail 2 goes out again" and the
  function catalogue change, because this decision changes that behaviour (R-TEST-02).
- `app.one_time_use` gets one small row per attempted code and per confirmed link. An expired key may be
  claimed again; expired rows disappear via `app.retention` as soon as the cleanup task exists (ST-03), just as with
  `better_auth.verification` now.
- A next one-time action (recovery codes from ST-02, an admin reset link) uses the same function with its own prefix.
