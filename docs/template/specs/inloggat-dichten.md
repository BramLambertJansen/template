---
status: approved # #479
namespace: inloggat-dichten
model: opus
---

# Closing the login gap: one-time TOTP codes and email links, no session token in JSON

Never omit a heading; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

## Goal

Close the three "Known gap" points of R-AUTH-06, each with an integration test that fails on the current code
([ADR 0075](../adr/0075-eenmalige-codes-en-geen-sessietoken-in-json.md)).

## Roles and who sees what

| Role | Sees | May |
|---|---|---|
| anonymous | unchanged | log in; a used TOTP code does not work a second time |
| `user` | unchanged | a link of the email change works once |
| `admin` (MFA) | unchanged | same; a used TOTP code gives no second MFA session |

- Nobody sees whether a code is "already used" or "wrong": both give the same response (no oracle). One exception,
  when the session of the request disappears halfway and a sign-in is also waiting (account-lifecycle/AC-29): a correct code, also one that already
  completed a sign-in, then gives 401 `UNAUTHENTICATED`.
- No API role gets rights on the table; only `auth_service` may execute the claim function.

## Data changes (with grants)

One new migration (expand, touches no existing rows):

- Table `app.one_time_use (key text primary key, expires_at timestamptz not null)`; RLS enabled and `force`; `grant select, insert,
  update, delete` only to `app_definer`; policy `one_time_use_definer_all` for `all to app_definer using (true) with check
  (true)` (shape of `app.rate_limits`), plus the restrictive policy `one_time_use_definer_delete_expired` (`as restrictive for
  delete to app_definer using (expires_at < (select app.retention_cutoff('app.one_time_use')))`, shape of
  `rate_limits_definer_delete_expired`). Not `unlogged`: a claim must survive a crash or failover, otherwise a
  used code works again afterwards.
- Function `app.claim_one_time_use(p_key text, p_ttl_seconds integer) returns boolean`, `security definer`, `set search_path = ''`,
  fully qualified names, owner `app_definer` (R-DB-09). Does in one statement
  `insert … values (p_key, pg_catalog.now() + ttl) on conflict (key) do update set expires_at = excluded.expires_at where
  one_time_use.expires_at <= pg_catalog.now() returning true`; no row back → `false`. An expired key may therefore be claimed again.
  Refuses with `22023` for an empty key, a key without a prefix (`<prefix>:<rest>`), a key longer than 200 characters or
  `p_ttl_seconds` not in 1 … 3600. The time comes from the database. The upper bound 3600 is in the function, because SQL cannot
  read `limits.ts`; an integration test calls the function with `EMAIL_CHANGE_TTL_SECONDS` (succeeds) and with one more
  (`22023`), so that both limits stay in step.
- `revoke all … from public`; `grant usage on schema app to auth_service`; `grant execute on function app.claim_one_time_use(text,
  integer) to auth_service`. No other API role (`app_authenticated`, `api_user`) gets execute.
- Retention catalog (R-DB-17): the same migration sets `app.retention` to `no force`, inserts only
  `('app.one_time_use', 'expires_at', interval '0 seconds', 'app', 'eenmalig gebruik: de geldigheid zit al in expires_at (ADR 0075)')`
  and sets `app.retention` back to `force`.
- Function catalog (`db/tests/functies.sql`): new class `auth` = executable for `auth_service` and for no other API role;
  `app.claim_one_time_use(text, integer)` is the only function in that class. This is a gate change (ADR 0075 point 1).
- Keys (in `src/core/api/auth`), never the code or the token itself:
  - TOTP: `totp:` + sha256 hex of `<userId>:<code>`.
  - Email link: `email-link:` + sha256 hex of `<userId van de actor>:<header>.<payload>` of the JWT. Without the signature, because
    in base64url it has more than one valid spelling (the last two bits of the last character do not count); that way all
    spellings of the same token give the same key. Because the claim comes before the signature check, the actor is in the key:
    a forged token can only occupy a key of its own user.
- Limit in `src/core/shared/limits.ts`: `TOTP_REUSE_BLOCK_SECONDS = 120` (window ±1 step of 30 s plus margin).

## Routes and error codes

n/a — no new route and no new error code. Behavior that changes on existing paths:

| Method | Path | Permission | Error codes |
|---|---|---|---|
| POST | `/api/auth/two-factor/verify-totp` | Better Auth (two_factor cookie or session) | used code: 401 `INVALID_CODE`, equal to a wrong code (web: `INVALID_TOTP`) |
| POST | `/api/me/email/confirm` (until eigen-account/AC-50 `/api/me/email/bevestigen`) | `me:update` | the same token a second time: 409 `EMAIL_LINK_INVALID` |
| * | `/api/auth/*` | unchanged | none; every JSON response without a property `token` |

Error order on `verify-totp`: the existing before steps (rejected session, lifecycle, `trustDevice`) first, then the claim, then
the check by Better Auth. No claim, and so on to Better Auth, which refuses itself, when: `code` is not a string of exactly six
digits; there is no user ID (no valid two_factor challenge and no session); or the call is internal (`auth.api.*`
without an HTTP request, see OV-3). User ID: at login the value of the two_factor challenge (via the signed cookie,
like `account-lifecycle.ts`), with a session the user of that session.

On `/api/me/email/confirm`, each step without a claim on failure (`EMAIL_LINK_INVALID`):

1. shape: exactly three segments and a signature of exactly 43 characters from `[A-Za-z0-9_-]` (the length of HS256 in
   base64url, checkable without a secret); that way a truncated link does not burn the full one;
2. `readToken` reads header, payload, `requestType` and `exp` (`exp` added to `tokenPayload`);
3. `exp` is an integer in (now, now + `EMAIL_CHANGE_TTL_SECONDS`];
4. the email field of the token equals the address of the actor, with the same comparison as Better Auth (otherwise it refuses
   with `INVALID_USER` and a link would burn in the wrong account);
5. the claim with validity `exp` minus now; already claimed → `EMAIL_LINK_INVALID`;
6. `verifyEmail` (signature and the rest, as now).

## Integration

n/a — no new external service; the spec only changes the check of existing TOTP codes and email links.

## Copy the shape of

- `db/migrations/20261011120000_rate_limits.sql` — table only for `app_definer`, security definer function with one upsert, time from the database
- `db/migrations/20261019120000_retention.sql` — row in `app.retention`
- `db/tests/rate_limits.sql` — pgTAP on policy name and grants
- `src/core/api/auth/hooks.ts` — before hook on a Better Auth path with `APIError`
- `src/core/api/auth/account-lifecycle.ts` — user from the two_factor challenge via the signed cookie
- `test/api/eigen-account-deel2.int.test.ts` — links from Mailpit and a second confirmation

## Reuse and UX

- Existing components: no change in the UI.
- States per screen: unchanged. TOTP screen: a used code shows the existing error message of `INVALID_TOTP`;
  `/email-bevestigen`: a second time shows the existing message of `EMAIL_LINK_INVALID`.
- All visible text verbatim: no new text.
- Focus order and keyboard: unchanged.

## Acceptance criteria

- **inloggat-dichten/AC-1** — Given an admin with TOTP who logged in with code C, when within 90 s a second login attempt
  (password correct) sends the same code C, then 401 `INVALID_CODE`, no session cookie and no new row in `better_auth.session`.
  Test: `test/auth/eenmalig.int.test.ts`
- **inloggat-dichten/AC-2** — Given two login attempts up to the TOTP step, when both send the same correct code at the same time, then
  exactly one gets a session and the other 401 `INVALID_CODE`. Test: `test/auth/eenmalig.int.test.ts`
- **inloggat-dichten/AC-3** — Given a session with strength `password` and TOTP on, when `verify-totp` with a code that was already
  used for login, then 401 and the strength stays `password`. Test: `test/auth/eenmalig.int.test.ts`
- **inloggat-dichten/AC-4** — Given a used code C, when the next code of the authenticator is sent, then it succeeds
  (the claim blocks only C). Test: `test/auth/eenmalig.int.test.ts`
- **inloggat-dichten/AC-5** — Given a series of different wrong codes, when they are sent, then the error counter,
  lockout and rate limit of Better Auth keep working as now (existing tests green). The same wrong code again does not count
  again (see Edge cases). Test: `test/auth/eenmalig.int.test.ts`
- **inloggat-dichten/AC-6** — Given link 1 of an email change that has been confirmed once, when the same link is confirmed
  again, then 409 `EMAIL_LINK_INVALID` and after both attempts there is exactly one mail 2 at the new address. The same applies
  to another spelling of the signature of that token (last character with different unused bits).
  Test: `test/auth/eenmalig.int.test.ts`
- **inloggat-dichten/AC-7** — Given link 1, when two confirmations arrive at the same time, then one answers `{ step: 'old' }`,
  the other 409, and mail 2 is sent once. Test: `test/auth/eenmalig.int.test.ts`
- **inloggat-dichten/AC-8** — Given the flows login without TOTP, login with TOTP, `GET /api/auth/get-session` and
  `/change-password`, when they succeed, then no JSON response contains a property `token` at any depth, and the
  session cookie then works for `GET /api/me`. Test: `test/auth/eenmalig.int.test.ts`
- **inloggat-dichten/AC-9** — Given a JSON response with `token` at the top level, in a nested object and in an array, and
  a response that is not JSON, when the gateway passes it on, then every `token` is gone, status, other fields and
  `Set-Cookie` stay the same and `Content-Length` is correct; non-JSON stays byte for byte the same (unit).
  Test: `src/core/api/auth/strip-token.test.ts`
- **inloggat-dichten/AC-10** — Given the database, then per role: `app_authenticated`, `api_user` and `PUBLIC` may not execute the
  function and have no right on the table; `auth_service` may execute the function, has no right on the table and on schema
  `app` only `usage`; `app_definer` owns the function and has select, insert, update, delete on the table.
  Test: `db/tests/one_time_use.sql`
- **inloggat-dichten/AC-11** — Given a key, when it is claimed twice, then `true` and `false`; after expiry
  `true` again; an invalid key or validity → `22023` (pgTAP). Test: `db/tests/one_time_use.sql`
- **inloggat-dichten/AC-12** — Given link 1 of user A, when user B confirms it in his own session, then
  `EMAIL_LINK_INVALID` for B, and the link still works for A afterwards (no claim).
  Test: `test/auth/eenmalig.int.test.ts`
- **inloggat-dichten/AC-13** — Given a token with an `exp` outside (now, now + `EMAIL_CHANGE_TTL_SECONDS`] or without `exp`, when
  it is confirmed, then 409 `EMAIL_LINK_INVALID` (not 500) and no row in `app.one_time_use`.
  Test: `test/auth/eenmalig.int.test.ts`
- **inloggat-dichten/AC-14** — Given the dev login (local), when it switches to admin ten times in a row, then every
  switch succeeds (existing test "ten switches in a row" unchanged green). Test: `test/auth/dev-login.int.test.ts`
- **inloggat-dichten/AC-15** — Given link 1 whose end has been truncated (signature shorter than 43 characters), when it is
  confirmed first, then `EMAIL_LINK_INVALID` without a row in `app.one_time_use`, and the full link succeeds afterwards.
  Test: `test/auth/eenmalig.int.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Correct code, but the request fails after the claim (e.g. 5xx) | the code no longer works; the next code (≤ 30 s) does | — |
| Wrong code tried, then the same wrong code | both wrong; the second does not count as a new attempt at Better Auth, but does for the rate limit | `INVALID_CODE` |
| Enabling TOTP (`/two-factor/enable` + `verify-totp` with a session) | the same claim: the enrolment code does not work for login afterwards | `INVALID_CODE` |
| Code not six digits (empty, letters, too long) | no claim; Better Auth refuses as now | as now |
| Used code: response faster than for a wrong code (no decrypt and check) | accepted: an attacker only learns that the code was correct shortly before, which he already knew if he saw it; no access | — |
| Dev login (local, `auth.api.verifyTOTP` without an HTTP request) | no claim (OV-3) | — |
| Link 1 in the session of another account | no claim; the link stays usable for the owner | `EMAIL_LINK_INVALID` |
| Another spelling of the signature after use | same key, refused | `EMAIL_LINK_INVALID` |
| Truncated link (mail client or copying) | no claim; the full link still works afterwards | `EMAIL_LINK_INVALID` |
| Two users happen to have the same code | no conflict: the user ID is in the key | — |
| Link 1 needed again because mail 2 is lost | the user requests the change again | `EMAIL_LINK_INVALID` |
| Link 2 a second time | unchanged: already invalid | `EMAIL_LINK_INVALID` |
| Expired link | unchanged, without a claim | `EMAIL_LINK_INVALID` |
| Invitation link a second time | unchanged: Better Auth already deletes the row on use | `INVITATION_INVALID` |
| Database unreachable at the claim | the request fails (500), it does not let the code through unchecked (fail-closed) | `INTERNAL_ERROR` |

## Also affects

- Critical paths (owner merge): `src/core/api/auth/` (hooks, `auth.ts` gateway, `profile.ts` `confirmEmail`, options or injection
  of the claim via the existing `auth_service` pool), `db/migrations/` (new), `src/core/shared/limits.ts`. The claim is mandatory in
  `createAuthOptions` (no production path without a claim); `createHooks` gets it as a parameter so that unit tests can pass a fake.
  Stripping `token` in `afterChangePassword` stays as a second layer.
- Generated: `db/schema.snapshot.sql` and `src/api/db/schema.ts` regenerated (`pnpm check:snapshot`), not by hand.
- Checks: `check:migrations`, `check:secdef`, `check:snapshot`, `test:db` with pgTAP `db/tests/one_time_use.sql` (new) and a
  new invariant in `db/tests/functies.sql` (the classes live there): "`auth_service` has on `public` and `app` only `usage` on
  `app` and execute on the functions of class `auth`, nothing else", with a deliberate error that proves the query catches it (that invariant does
  not exist yet). `test/security/resources.ts`: n/a (no resource per owner). No new permission.
- Existing tests and test helpers that change (R-TEST-02, reason: this decision makes a TOTP code one-time):
  - `test/api/eigen-account-deel2.int.test.ts` "link 1 nogmaals geopend binnen de geldigheid: mail 2 gaat opnieuw weg" becomes AC-6;
  - `db/tests/functies.sql`: class `auth` added and the row for the new function;
  - test helpers: `totp()` in `test/auth/harness.ts` and `totpFor()` in `e2e/support/accounts.ts` stay pure calculations
    (unchanged). Added per helper is a consuming variant (`freshTotp()`, `freshTotpFor()`) that per secret gives each time step
    at most once: first the current one, then the next one (falls within the window). If that one is used up too, it throws an error with
    the reason, instead of waiting (integration tests abort after 15 s, `vitest.config.ts`). Only calls that really
    verify (enrolment, login, step-up) move to the consuming variant, among others in `test/auth/auth.int.test.ts`
    "inloggen met TOTP", `test/api/account-harness.ts`, `login-tracking`, `roles`, `me.int` and e2e with TOTP; every changed
    test is listed with its reason in the build PR. A test that needs three codes of the same secret within one step splits its
    accounts, or waits explicitly for the next time step with a wider timeout, with the reason in the build PR.
- Dev login (`src/core/api/dev/login-as.ts`): unchanged; falls under the internal call without a claim (OV-3, AC-14).
- Docs in the build PR: R-AUTH-06 without "Known gap" and with the new rule (one-time, no token in JSON) in `docs/framework.md`;
  R-LAYER-05 (`auth_service` also execute on the functions of class `auth`) and the function catalog in framework §6; ST-02 in
  `docs/roadmap.md` with this part and evidence.
- Spec `eigen-account` (built) still describes the old behavior: link 1 again sends mail 2 again, and the token leak at
  login as a separate core task. Where they differ, this spec takes precedence. Changing the content of a built spec is only possible with
  `gebouwd # #<PR>` and code in the same PR (`check-document-status`, ADR 0062). That is why that text goes along in the build PR, or, if
  `check-document-status` refuses that next to critical paths, in its own PR directly after (like #464).
- Phase: phase 1, part 3e (ST-02); `docs/dod.md` Phase 1 and Features.

## Out of scope

Recovery codes (own spec in ST-02, later use the same claim function), stricter TOTP check on time step (ADR 0075,
Alternatives), revoking a pending email change, the bearer plugin, cleaning up expired rows (ST-03).

## Test plan

The tester writes the tests first; they fail on the current code on an assertion (R-PRIN-04), not on a missing file.

- **Unit:** the strip function of the gateway (AC-9); key shape (prefix, hash, never the code or the token).
- **pgTAP (`db/tests/one_time_use.sql`):** RLS enabled and `force`, policies `one_time_use_definer_all` and
  `one_time_use_definer_delete_expired` by name, grants per role (AC-10), claim twice, expired claim, invalid input (AC-11).
- **Integration (`pnpm test:db`, real stack, never mocked):** AC-1 through AC-8 and AC-12 through AC-14; codes from the fixed seed secret of
  the test harness; concurrency (AC-2, AC-7) with `Promise.all`; the limit of 3600 against `EMAIL_CHANGE_TTL_SECONDS`. AC-5: the
  existing lockout and rate-limit tests stay green unchanged.
- **E2E:** n/a — no UI change; the TOTP screen and `/email-bevestigen` show existing messages.
- **Safety net** (review 3 November 2026, P7): (1) takeover by integration tests in `pnpm test:db` that run on every `better-auth` update
  (R-AUTH-09); (2) evidence: every new test fails on `origin/main` before the build, the result is in the PR; (3) metrics: no
  existing test, fixture or check disappears or is relaxed; only the named tests and test helpers change; (4) fallback: if after an
  update of Better Auth one of these tests fails, the update does not go ahead until the owner decides.

## Open questions

- **OV-1** — Does the claim block only the same code, or also older codes from the window after a newer one (tracking the time step)?
  Recommendation: only the same code; meets RFC 6238 and needs no own crypto code or internal Better Auth functions (ADR 0075).
- **OV-2** — Link 1 a second time: refuse, or send mail 2 again as now? Recommendation: refuse; every link works once,
  and whoever misses mail 2 starts again.
- **OV-3** — Does the TOTP claim also apply to internal calls (`auth.api.verifyTOTP` without an HTTP request)? The only one is the dev login,
  which locally switches quickly in a row with the fixed seed secret and with a claim fails after two switches per 30 s. Recommendation: no; the
  dev login is already a complete bypass of TOTP and exists only locally (R-AUTH-09), so the claim adds nothing there. A
  unit test guards that `auth.api.verifyTOTP` is only called in `src/core/api/dev/`, so that a new internal caller
  does not run without a claim unnoticed.
