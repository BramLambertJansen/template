---
status: approved
namespace: account-lifecycle
---

# Account status and last login as a standard feature

## Goal

Every app from the template records the last successful login and lets admins deactivate,
activate, block and unblock accounts while keeping their data.

This proposal follows the owner's question of 2026-10-21. On 2026-10-21 the owner confirmed that deactivating and
blocking are separate measures, and that only a fully successful login counts, including required MFA.
Only admins see the last login; missing historical data shows "Onbekend". Then, on 2026-10-21, the owner gave
approval for the remaining edge cases, screen texts and the technical design. With "Dat gaan we veranderen,
bouw het" the owner then instructed to build before the preceding decision merge. That exception applies to
this task and the protected source files that go with it; checks, review and the merge by the owner still apply.
The substantive approval is no build evidence.
On 2026-10-22 the owner explicitly chose one implementation PR with documentation instead of a separate
decision PR: "Trouwens, laat de besluit spec, ik wil het er gewoon doorheen duwen en documenteren". This
task exception is recorded in PR #261; the existing CI safeguards stay intact and a red check stays red.
Blocking and unblocking already exist: [accountbeheer-uitbreiding](accountbeheer-uitbreiding.md) and
ADR 0026. This proposal builds on them.

## Roles and who sees what

- Only an admin with MFA sees the last login in the account list and manages the account status.
- Deactivating means administratively out of use; blocking is a separate security measure.
  Both prevent access immediately and can apply at the same time. Activating removes exclusively the deactivation;
  unblocking removes exclusively the block. Data, role and login history are kept.
- Deactivating one's own account stays forbidden, like blocking oneself. The last usable admin
  may not disappear through deactivation, blocking, a role change or deletion, not even with concurrent actions.
- Invited accounts stay under the existing invitation management.

## Data changes (with grants)

- Add nullable timestamps for the last successful login and for deactivation to the Better Auth user,
  next to the existing block. Timestamps are server-controlled `timestamptz` values and cannot be set by the
  user. Existing accounts get no invented historical login: the value stays unknown until the next login.
- Extend the admin view and the shared account contract with the last login and both independent measures.
  A single status value may not hide the second measure; the filters must be able to find both.
- Writing the last login happens inside auth; deactivating and activating through a controlled
  database function, with the same transaction, MFA check, advisory lock and audit guarantees as blocking.
- The existing last-admin check counts only accounts with credentials without a block and without a deactivation.
- The technical addition to ADR 0026 is in
  [ADR 0052](../adr/0052-accountstatus-en-laatste-login.md): exact columns, functions, writers, minimal
  column grants and the allowlist in the database invariants. No broad access to the auth schema or session tokens.
  Every changed policy gets a pgTAP test; existing migrations stay unchanged.

## Routes and error codes

The two new mutations use the existing permission for account management.

| Method | Path | Permission | Error codes |
|---|---|---|---|
| GET | `/api/accounts` (existing) | `accounts:read` | existing error codes |
| POST | `/api/accounts/:id/deactivate` (new) | `accounts:manage` | `NOT_FOUND`, `OWN_ACCOUNT`, `ACCOUNT_INVITED`, `LAST_ADMIN`, `FORBIDDEN`, `MFA_REQUIRED` |
| POST | `/api/accounts/:id/activate` (new) | `accounts:manage` | `NOT_FOUND`, `ACCOUNT_INVITED`, `FORBIDDEN`, `MFA_REQUIRED` |

The existing block/unblock routes keep treating both measures separately. Mutations are idempotent;
only an actual change writes an audit row. New routes follow the existing strict route contract.
A refused login keeps showing the existing general login error.
Auth uses `ACCOUNT_DEACTIVATED` internally for a deactivated account; the visible error stays
"E-mailadres of wachtwoord klopt niet." as with blocking.

### A session that cannot be read (AC-11 to AC-28)

Route **ultra** (auth). The guard refuses the request before the action when it cannot read the session. `getSessionFromCtx` of Better
Auth answers null for "no session" and for "reading failed"; the guard tells them apart. This is in one place, `dropRejectedSession`
(`src/core/api/auth/session-guard.ts`), for every path except `/get-session` and `SESSION_RECOVERY_PATHS`. After a null:

1. Read the session cookie with `ctx.getSignedCookie` (name `ctx.context.authCookies.sessionToken.name`, secret `ctx.context.secret`).
   No cookie or a wrong signature: there is no session, go on as before. No lookup.
2. Look the token up once with `ctx.context.internalAdapter.findSession`. The token comes only from the signed cookie.
   - No row: there is no session, go on as before. A deleted session does not come back, so a later read cannot find it either.
   - A row, live or expired, or this lookup fails too: the first read failed. Refuse, before any claim, check or action.

An expired row counts as a failed read, because a first read that succeeds deletes an expired row itself.

The refusal is 500 with code `FAILED_TO_GET_SESSION`, the answer `/get-session` already gives on a failed read. It is the same for a
usable and a rejected session. It is not 401: the browser would treat an outage as signed out. The session row and the cookie stay,
so trying again works: the error goes out without the response headers of the first read, which can already hold the deletion of the
cookie. `FAILED_TO_GET_SESSION` is a code of Better Auth, not a new one in `src/shared/errors.ts`.
A lookup that throws logs one fixed line through the logger of Better Auth, without the error or the token.

- Order: this refusal takes the place of the 401 for a rejected session and so goes before every other check of the before hook
  (`MFA_REQUIRED`, `SESSION_NOT_FRESH`, `VALIDATION`, `INVALID_CODE`).
- During a failed read the paths with an MFA check now give this 500 instead of 401 `UNAUTHORIZED`. `requiredSession` in `hooks.ts` stays
  as a second net.
- Step 1 or 2 of an email change (`confirmEmail` in `src/core/api/auth/profile.ts`) calls `verifyEmail` on the server. Every refusal there
  stays `EMAIL_LINK_INVALID`, and the link is then used up, also when the guard cannot read the session.
- Server calls without a cookie (`requestPasswordReset` for the mails) have no session and go on as before. The dev login
  (`src/core/api/dev/login-as.ts`) calls `verifyTOTP` with the cookies of its own sign-in; its old session row is gone, so it goes on too.

### A second step that started with a session (AC-29 to AC-38)

Route **ultra** (auth). `/two-factor/verify-totp` serves two requests: a user with a session (step-up, turning TOTP on) and a sign-in
that waits for its second step (the `two_factor` cookie). A browser can send both cookies: the session of account A and the waiting
sign-in of account U. The before hook then follows the session: it claims the code for A and loads no login snapshot of U. Better Auth
reads the session again in `verifyTwoFactor`, and without a result it goes on with the waiting sign-in of U.

The rule: **a second step that started with a session never creates a session through the waiting sign-in.** Both parts are in
`src/core/api/auth/account-lifecycle.ts`:

1. `prepareChallenge` remembers, per request (a `WeakSet` on `ctx.context`, like `settingsOnly`), that it found a session.
2. `prepareSession` (the hook before a session row is created) refuses when the request is remembered and `ctx.context.session` is null
   at that moment: 401 `UNAUTHENTICATED`, the existing refusal of that function. This check comes first, before the one on a blocked or
   deactivated account (AC-38).

- The refusal comes before the row exists: no session for U, no last login, and U's other sessions do not end.
- The rule looks at the request, not at the code, so it also refuses an unused code.
- It is 401 and not the 500 of AC-11 to AC-28: here a deleted session and a failed read look the same, and the waiting sign-in is used up,
  so trying again cannot work for U. The cost: after a failed read A is still signed in but is asked to sign in again.
- Order: Better Auth checks the code first, so a wrong code keeps its own answer (AC-36). A correct code gets the 401, used or not, so the
  answer does not say that a code was used. Better Auth has then already reset U's count of failed codes. The code is claimed for A.
- Turning TOTP on also creates a session (`replaceSession`), but only with the session of A as read earlier in this request, so the rule does
  not apply.
- `/two-factor/verify-backup-code` does not get this far: with a session the before hook refuses it (accounts/AC-20).
- `verifyEmail` does not have this gap: the links that `confirmEmail` lets through change an email address, and that branch of Better Auth
  creates no session. Signing in after a verification (`autoSignInAfterVerification`) is off.
- Not chosen: refusing every request with both cookies. An old `two_factor` cookie can still be there when someone else signs in on that
  browser and turns TOTP on. Also not chosen: changing to the rules of a waiting sign-in halfway through the request.

## Integration

n/a — no external service; only Better Auth inside the own API.

## Copy the shape of

n/a — the shape is already under Goal and Data changes: deactivating and activating follow blocking and unblocking from
[accountbeheer-uitbreiding](accountbeheer-uitbreiding.md) and ADR 0026.

## Reuse and UX

- Existing components: `Table`, `ListToolbar`, `DropdownMenu`, `ConfirmDialog`, `AsyncView`, `Notice` and `Button`;
  dates through the existing formatter in Europe/Amsterdam. No new components planned.
- States per screen: existing loading, empty and error views; while mutating, actions are disabled;
  success refreshes the account list, an error appears in the dialog or notice. Stale data is
  checked again on the server; a failed mutation shows no success state.
- Texts: column "Laatst ingelogd"; missing record "Onbekend"; separate labels
  "Gedeactiveerd" and "Geblokkeerd"; menu actions "Deactiveren", "Activeren", "Blokkeren" and "Deblokkeren".
- Deactivation dialog: "{naam} deactiveren?", "Dit account krijgt direct geen toegang meer. De gegevens blijven
  bewaard. Activeren heft een eventuele blokkade niet op."; buttons "Deactiveren" and "Annuleren".
  Success: "{naam} is gedeactiveerd." or "{naam} is geactiveerd. Een eventuele blokkade blijft gelden."
- Focus order and keyboard: existing row menu and dialog behavior; focus starts on Annuleren and returns
  to the menu button. Activating happens directly, like unblocking.
- A session that cannot be read: no new text or component. `authErrorCode` (`src/core/web/lib/auth.ts`) turns every 500 of the steps
  `verifyTotp`, `verifyBackupCode`, `enableTotp`, `generateBackupCodes`, `changePassword` and `changeEmail` into `INTERNAL_ERROR`, so the
  user sees the existing general error, stays signed in and can try again. The app has no screen for `/two-factor/disable` and
  `/two-factor/get-totp-uri`.
- A second step that started with a session (AC-29 to AC-38): no new text or component. `authErrorCode` already gives `UNAUTHENTICATED` of the
  step `verifyTotp` through as `UNAUTHENTICATED`, the same as for a sign-in that is no longer waiting.

## Acceptance criteria

- **account-lifecycle/AC-1** — A successful login without required MFA records a server timestamp that an
  admin with MFA sees in the account list. Ordinary users do not get this admin data through the API. Test: `test/auth/login-tracking.int.test.ts`
- **account-lifecycle/AC-2** — With required MFA the timestamp changes only after the full successful login;
  a failed password, incomplete or failed MFA, session refresh and password change do not count. Test: `test/auth/login-tracking.int.test.ts`
- **account-lifecycle/AC-3** — An unknown historical login stays null and shows "Onbekend".
  Logging out, deactivating and blocking do not erase the last recorded timestamp. Test: `test/auth/login-tracking.int.test.ts`
- **account-lifecycle/AC-4** — An admin with MFA can deactivate another active account. From the commit
  on, new logins and existing sessions are refused, also with direct auth calls and a login race. Test: `test/api/account-lifecycle.int.test.ts`
- **account-lifecycle/AC-5** — Activating allows logging in again if the account is not blocked.
  Old revoked sessions do not become usable again through either restore action. Test: `test/api/account-lifecycle.int.test.ts`
- **account-lifecycle/AC-6** — The four combinations of block and deactivation work independently;
  both are visible and findable. Access exists exclusively when both measures are absent. Test: `test/api/account-lifecycle.int.test.ts`
- **account-lifecycle/AC-7** — Own deactivation, disabling the last usable admin and status mutations
  by an ordinary user or an admin without MFA are refused, also directly at database level. Test: `test/api/account-lifecycle.int.test.ts`
- **account-lifecycle/AC-8** — Two admins who disable each other at the same time leave at least one usable
  admin; this also holds for combinations of deactivating, blocking and demoting. Test: `test/api/account-lifecycle.int.test.ts`
- **account-lifecycle/AC-9** — Repeated identical mutations do not change the original timestamp and add
  no audit rows. A real change records actor, target, action and request in the same transaction. Test: `test/api/account-lifecycle.int.test.ts`
- **account-lifecycle/AC-10** — Concurrent successful logins never make the last login go backwards.
  Self-editable profile fields cannot change any of these timestamps. Test: `test/auth/login-tracking.int.test.ts`

In AC-11 to AC-21 and AC-25 to AC-28 "a read fails" means that `findSession` throws, "the first read" is the first one of that request, and "the 500" is
500 with code `FAILED_TO_GET_SESSION` and no `Set-Cookie` for the session cookie.

- **account-lifecycle/AC-11** — Given a blocked account whose session still exists, when the first read fails on a request that is
  otherwise valid to `/two-factor/enable`, `/two-factor/disable`, `/two-factor/get-totp-uri`, `/two-factor/generate-backup-codes`,
  `/change-password` or `/change-email` (each path its own case), then the 500, no `totpURI` or backup codes in the answer, and unchanged:
  the password hash, `twoFactorEnabled`, the `twoFactor` row (secret and codes), the email address and the session rows. No mail goes out.
  Test: `test/auth/session-read-failure.int.test.ts`
- **account-lifecycle/AC-12** — Given a blocked account whose session still exists, when the first read fails on `/two-factor/verify-totp`
  with a correct code for an open enrolment, then the 500 and TOTP stays off. Test: `test/auth/session-read-failure-second-factor.int.test.ts`
- **account-lifecycle/AC-13** — Given a session of a deactivated account, a session older than 7 days, or a session with an old
  `session_version` (each its own case), when the first read fails on `/two-factor/enable`, then the 500 and no `twoFactor` row is made.
  Test: `test/auth/session-read-failure.int.test.ts`
- **account-lifecycle/AC-14** — Given a rejected session that got the 500, when the same cookie is used again and reading works, then
  401 `UNAUTHENTICATED` as before and the session row is gone. Test: `test/auth/session-read-failure.int.test.ts`
- **account-lifecycle/AC-15** — Given a usable session and a TOTP code that was already used, when the first one, two or three reads fail
  on `/two-factor/verify-totp` (each its own case), then the 500. When reading works again, that code gives 401 `INVALID_CODE`.
  Test: `test/auth/session-read-failure-second-factor.int.test.ts`
- **account-lifecycle/AC-16** — Given a usable session and a correct unused backup code, when the first read fails on
  `/two-factor/verify-backup-code`, then the 500 and the code is not used up. When reading works again, the same request gives 400
  `VALIDATION` ("Only during sign-in"). Test: `test/auth/session-read-failure-second-factor.int.test.ts`
- **account-lifecycle/AC-17** — Given a usable session, when the first read fails on `/change-password`, then the 500, the password is
  unchanged and the session row stays; the same request with the same cookie then gives 200.
  Test: `test/auth/session-read-failure.int.test.ts`
- **account-lifecycle/AC-18** — Given no session cookie, a cookie with a wrong signature, a cookie of a deleted session or a cookie of an
  expired session (each its own case), when reading works, then `/two-factor/enable` and `/change-password` give 401 `UNAUTHORIZED` as
  before. Test: `test/auth/session-read-failure.int.test.ts`
- **account-lifecycle/AC-19** — Given a sign-in that waits for its second step and an old session cookie of a deleted or an expired
  session (each its own case), when the user sends a correct TOTP code, then 200 and a usable session.
  Test: `test/auth/session-read-failure-second-factor.int.test.ts`
- **account-lifecycle/AC-20** — Given a cookie of a live session while every read fails, then `/sign-in/email`, `/reset-password` and
  `/sign-out` give 200, and `/get-session` gives the 500 as before. Test: `test/auth/session-read-failure.int.test.ts`
- **account-lifecycle/AC-21** — Given a signed-in user with a valid link for step 2 of an email change, when the first read of
  `verifyEmail` fails (the read of the API gateway before it succeeds), then `EMAIL_LINK_INVALID` and the email address is unchanged; the
  same link again gives `EMAIL_LINK_INVALID`.
  Test: `test/auth/session-read-failure.int.test.ts`
- **account-lifecycle/AC-22** — Given `getSessionFromCtx` answers null and there is a validly signed cookie, when the lookup throws, finds
  a live row or finds an expired row (each its own case), then `dropRejectedSession` throws the 500. Also when the first read already put
  the deletion of the cookie in the response headers and the lookup throws: the error carries no headers. The lookup that throws logs one
  line without the error text or the token.
  Test: `src/core/api/auth/session-guard.test.ts`
- **account-lifecycle/AC-23** — Given `getSessionFromCtx` answers null, when the lookup finds no row, then `dropRejectedSession` returns
  `false`. Without a validly signed cookie it returns `false` too, and does no lookup. Test: `src/core/api/auth/session-guard.test.ts`
- **account-lifecycle/AC-24** — Given path `/get-session` without a session and with a validly signed cookie, then `dropRejectedSession`
  returns `false` and does no lookup. Test: `src/core/api/auth/session-guard.test.ts`
- **account-lifecycle/AC-25** — As AC-12, with a correct backup code on `/two-factor/verify-backup-code`: the 500 and the stored codes are
  unchanged. Test: `test/auth/session-read-failure-second-factor.int.test.ts`
- **account-lifecycle/AC-26** — As AC-17, for `/two-factor/verify-totp` with a new code: the 500 does not claim the code, so the same code
  then gives 200. Test: `test/auth/session-read-failure-second-factor.int.test.ts`
- **account-lifecycle/AC-27** — As AC-19, with a correct backup code. Test: `test/auth/session-read-failure-second-factor.int.test.ts`
- **account-lifecycle/AC-28** — As AC-21, for step 1 (the link to the old address): `EMAIL_LINK_INVALID` and no mail to the new address.
  Test: `test/auth/session-read-failure.int.test.ts`

In AC-29 to AC-36 and AC-38 the request is `/two-factor/verify-totp` with two cookies: a live session of account A and a waiting sign-in of account U,
who has TOTP. "A's session disappears" means that its row is deleted after the first read of that request and before the second. "The
401" is 401 with code `UNAUTHENTICATED`, no session cookie for U, and no new session row for U.

- **account-lifecycle/AC-29** — Given a TOTP code of U that already completed a sign-in, when A's session disappears, then the 401.
  Test: `test/auth/second-factor-session-gone.int.test.ts`
- **account-lifecycle/AC-30** — Given a sign-in of U that waits since before U changed the password (a higher `session_version`), when A's
  session disappears and the code of U is correct and unused, then the 401.
  Test: `test/auth/second-factor-session-gone.int.test.ts`
- **account-lifecycle/AC-31** — Given a TOTP code of U that already completed a sign-in, when the second read of the request fails
  (`findSession` throws) and A's session row stays, then the 401, and that row still exists.
  Test: `test/auth/second-factor-session-gone.int.test.ts`
- **account-lifecycle/AC-32** — Given a waiting sign-in of U that is still valid and a correct, unused code, when A's session disappears,
  then the 401. The same waiting sign-in without the session of A then gives 401 `INVALID_TWO_FACTOR_COOKIE`, and a new sign-in of U with
  that same code gives 200.
  Test: `test/auth/second-factor-session-gone.int.test.ts`
- **account-lifecycle/AC-33** — Given A is an admin who has not turned TOTP on yet, and U has another live session, a known last login and
  no failed codes, when A's session disappears and the code of U is correct and unused, then the 401, and unchanged: U's session rows,
  last login, `session_version` and `twoFactor` row. U's other session still works.
  Test: `test/auth/second-factor-session-gone.int.test.ts`
- **account-lifecycle/AC-34** — Given A is turning TOTP on and A's session stays, when A sends a correct code of A, then 200, TOTP is on for
  A, the session cookie belongs to A, and U has no new session row.
  Test: `test/auth/second-factor-session-gone.int.test.ts`
- **account-lifecycle/AC-35** — As AC-34, for A with TOTP already on (step-up): 200, the session cookie still belongs to A, and U has no new
  session row. Test: `test/auth/second-factor-session-gone.int.test.ts`
- **account-lifecycle/AC-36** — As AC-32, with a wrong code: 401 `INVALID_CODE`, no session for U, and the sign-in keeps waiting: the correct
  code without the session of A then gives 200. Test: `test/auth/second-factor-session-gone.int.test.ts`
- **account-lifecycle/AC-37** — Given a live session of A with TOTP and no waiting sign-in, when A's session disappears and A sends a correct
  code of A, then 401 `INVALID_TWO_FACTOR_COOKIE`, as before. Test: `test/auth/second-factor-session-gone.int.test.ts`
- **account-lifecycle/AC-38** — As AC-32, with U blocked while the sign-in waits: the same 401, not `ACCOUNT_BLOCKED`.
  Test: `test/auth/second-factor-session-gone.int.test.ts`

The ordinary second step without a session gets no new criterion: AC-2 covers it (`test/auth/login-tracking.int.test.ts`), and AC-19 covers
it with the cookie of a deleted or expired session.

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Blocked and deactivated | Both visible; both lifted separately before access | general login error |
| Applying or lifting the same measure again | No change, no extra audit row | none |
| Invited account | Use the existing invitation management | `ACCOUNT_INVITED` |
| Deactivating one's own account | Refuse | `OWN_ACCOUNT` |
| Last usable admin | Refuse; roll back the transaction | `LAST_ADMIN` |
| Session revocation fails or overlaps with a login | The status check keeps refusing access; a restore may not restore old sessions | general login error |
| The guard cannot read the session, usable or rejected | Refuse before any action; row and cookie stay; trying again works | `FAILED_TO_GET_SESSION` (500) |
| Reading fails and the lookup fails too | The same refusal, also when the session no longer exists: that is not known then | `FAILED_TO_GET_SESSION` (500) |
| Extending the session fails while reading it | Counts as a failed read (AC-22, a live row) | `FAILED_TO_GET_SESSION` (500) |
| Cookie of a deleted or expired session, reading works | No session, as before; a second sign-in step goes on | that of the path |
| Reading fails while confirming an email change | Refuse; the link is used up, the user asks for a new one | `EMAIL_LINK_INVALID` |
| The session disappears, or cannot be read again, during a second step that also has a waiting sign-in | Refuse (AC-29 to AC-33) | `UNAUTHENTICATED` (401) |
| After that refusal | The waiting sign-in is used up; the user signs in again with the password (AC-32) | none |
| The same with a wrong code | Better Auth refuses, as before; the sign-in keeps waiting (AC-36) | `INVALID_CODE` (401) |
| The same without a waiting sign-in | Better Auth refuses, as before (AC-37) | `INVALID_TWO_FACTOR_COOKIE` (401) |

## Also affects

Auth hooks and session check, last-admin rule, admin view, account contracts and routes, list filters,
row actions, query invalidation, Dutch texts, audit actions and database invariants.
For this task the owner has exempted the preceding mandate merge from
ADR 0027, as recorded above.
New roadmap item at phase 1, part 3e, substantive approval on 2026-10-21: "Laatste geslaagde login en afzonderlijke
deactivatie met herstel, naast blokkeren (spec `accountstatus-en-laatste-login`)". The item stays open until build evidence;
existing items for blocking are no build evidence for this extension.

AC-11 to AC-28 touch `src/core/api/auth/session-guard.ts` and test files. No migration, permission, dependency, contract or
web change; `check:migrations`, `check:secdef` and `test/security/app/resources.ts` are not touched. ADR 0052 point 3 already states the
rule and stays as it is. PR #1844 (spec `stay-signed-in`, not on `main`) adds a check for admins to the same function, after the same read.
A failed read never reaches that check, so it is covered whichever PR lands second. This spec does not depend on it.

AC-29 to AC-38 touch `src/core/api/auth/account-lifecycle.ts` and one new test file. No migration, permission, dependency, contract, route or
web change; `check:migrations`, `check:secdef` and `test/security/app/resources.ts` are not touched. ADR 0052 points 2 to 4 and ADR 0075
already state the rules and stay as they are; so does the user of a claim in `inloggat-dichten` (with a session, the user of that session).
That spec names this refusal as an exception to its answer for a used code.
PR #1844 also changes `account-lifecycle.ts`, but only what `completeLogin` returns and a comment, not `prepareChallenge` or `prepareSession`.
Whichever PR lands second takes in the other; the refusal comes before the after hook in which that PR makes a session long.

## Out of scope

Automatic deactivation because of inactivity, deleting accounts, full login history,
temporary blocks, recording reasons, new auth providers and extra dependencies.

## Test plan

Unit tests for contracts, status combinations and row actions; integration tests against the real local stack for
successful/incomplete logins, authentication check, idempotency, audit, race tests and invalid profile updates;
pgTAP for grants, functions, policies and the last-admin rule. E2E for admin actions, filters, date display and
logging in again after a restore, at 375 and 1280 px with axe through the existing UI check.
AC-11 to AC-21 and AC-25 to AC-28 run on the real stack: the real app, Better Auth and database. Only the failure is made: `findSession` on the
`internalAdapter` of `auth.$context` throws for the chosen calls and then does the real read again. The test restores it after each case,
and checks the state in the database, not only the answer. AC-22 to AC-24 cover what the stack cannot reach on purpose, such as an expired row
after a failed read. No e2e: no screen changes.
AC-29 to AC-38 run on the same real stack. The test wraps `findSession` as above: after the first real read it deletes A's row (what a
sign-out in another tab does), or it throws on the second call (AC-31). It checks that the second read took place, and it reads the
session rows, last login and `twoFactor` row from the database. AC-29 to AC-33 and AC-38 are red before the repair; AC-34 to AC-37 are green before
and after it, and guard against a wider refusal. No unit test: the stack shows every case. No e2e: no screen changes.
On implementation the existing required gates from [Definition of Done](../../dod.md) apply.

## Open questions

n/a — no open questions; the owner's decisions are under Goal and Decision and follow-up.

## Decision and follow-up

The substantive decisions were confirmed by the owner on 2026-10-21. The build follows the owner's explicit
task exception. The normal registration as built still requires the existing PR and CI evidence; a local
implementation or chat approval does not replace it.

Changed existing tests: the account fixture in the contract test file gets the three mandatory response fields;
the auth test harness registers the same required-MFA policy as the real server. The pgTAP function catalog and
grant allowlist get exclusively the newly agreed function and column permissions. Test behavior is not weakened.
The existing security definer test gets the new migration in its expected function and view inventory;
its negative check keeps detecting all removed owners.
On takeover onto the current main the existing session policy tests and fixes for idle expiry and post-commit effects
are kept. The generic security suite gets exclusively the two new admin routes in its classification registry
(`test/security/resources.ts`). The original tests and their assertions stay intact.
The fixture in `session-expiry.test.ts` provides the required user lookup and an old session generation;
the original assertions for idle and absolute expiry stay intact. A failed post-commit cleanup
keeps returning an error response as on main without rolling back the block.
The re-login in the new lifecycle browser test uses a new device with the existing per-client fixture:
that way it does not hit the limit of four quick logins from the same device. The old cookie is still
refused after a restore; both a successful re-login and the CSP check stay required. No limit was relaxed.

AC-11 to AC-28 were added on 2026-12-27 in an unattended run. The choices were made for the owner: refuse instead of going
on, 500 instead of 401, and no exception for confirming an email change. The owner's approval of the PR is the decision.
Changed existing test: the fixture in `src/core/api/auth/hooks-session-read.test.ts` (eigen-account/AC-19) gets the fields the cookie
read uses, without a cookie. Its assertion, 401 from `requiredSession`, stays;
its title and comment then say "without a session". `e-maillengte.md` names the new refusal in its order of checks.

AC-29 to AC-38 were added on 2026-12-27 in the same unattended run, as a second, separate repair. The choices were made for the owner:
refuse at the creation of the session, the existing 401 (also when only the read fails), and accept that the waiting sign-in is then used up. The owner's approval of
the PR is the decision. No existing test changes.

## Local verification (2026-10-22)

- Typecheck, lint, formatting, production build, ratchet (including `check-docs`), catalog, migration, security definer
  and roadmap checks pass. The snapshot check confirms both generated schema files.
- All 2.006 unit/component tests, 264 integration tests and 266 pgTAP assertions pass, including login and status races.
  After timeouts on the Windows mount the full unit and database runs were repeated unchanged from a
  Linux copy; all 760 repository files were checked byte for byte beforehand.
- The full browser check is not green: 40 passed, 20 failed with timeouts, including the new lifecycle test
  while loading the account list. During this run the local swap got nearly full. This is no evidence
  that the full browser flow or accessibility of this extension passes; tests and time limits stay intact.
- Final build evidence, CI (including CodeQL and OSV) and owner review were missing at the time; the spec stayed approved.

## Build evidence (2026-11-22)

The status `gebouwd` comes with the PR that puts the full AC ids in the tests (ADR 0103, Consequences): its CI run, with
`gate:slow` (including the browser check with `e2e/account-lifecycle.spec.ts`), CodeQL and OSV green, and the merge by the
owner are the evidence. If that run is not green, the status goes back to `goedgekeurd` in that PR.
