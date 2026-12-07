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
- Focus order and keyboard: existing row menu and dialog behaviour; focus starts on Annuleren and returns
  to the menu button. Activating happens directly, like unblocking.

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

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Blocked and deactivated | Both visible; both lifted separately before access | general login error |
| Applying or lifting the same measure again | No change, no extra audit row | none |
| Invited account | Use the existing invitation management | `ACCOUNT_INVITED` |
| Deactivating one's own account | Refuse | `OWN_ACCOUNT` |
| Last usable admin | Refuse; roll back the transaction | `LAST_ADMIN` |
| Session revocation fails or overlaps with a login | The status check keeps refusing access; a restore may not restore old sessions | general login error |

## Also affects

Auth hooks and session check, last-admin rule, admin view, account contracts and routes, list filters,
row actions, query invalidation, Dutch texts, audit actions and database invariants.
For this task the owner has exempted the preceding mandate merge from
ADR 0027, as recorded above.
New roadmap item at phase 1, part 3e, substantive approval on 2026-10-21: "Laatste geslaagde login en afzonderlijke
deactivatie met herstel, naast blokkeren (spec `accountstatus-en-laatste-login`)". The item stays open until build evidence;
existing items for blocking are no build evidence for this extension.

## Out of scope

Automatic deactivation because of inactivity, deleting accounts, full login history,
temporary blocks, recording reasons, new auth providers and extra dependencies.

## Test plan

Unit tests for contracts, status combinations and row actions; integration tests against the real local stack for
successful/incomplete logins, authentication check, idempotency, audit, race tests and invalid profile updates;
pgTAP for grants, functions, policies and the last-admin rule. E2E for admin actions, filters, date display and
logging in again after a restore, at 375 and 1280 px with axe through the existing UI check.
On implementation the existing required gates from [Definition of Done](../../dod.md) apply.

## Open questions

n/a — no open questions; the owner's decisions are under Goal and Decision and follow-up.

## Decision and follow-up

The substantive decisions were confirmed by the owner on 2026-10-21. The build follows the owner's explicit
task exception. The normal registration as built still requires the existing PR and CI evidence; a local
implementation or chat approval does not replace it.

Changed existing tests: the account fixture in the contract test file gets the three mandatory response fields;
the auth test harness registers the same required-MFA policy as the real server. The pgTAP function catalogue and
grant allowlist get exclusively the newly agreed function and column permissions. Test behaviour is not weakened.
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

## Local verification (2026-10-22)

- Typecheck, lint, formatting, production build, ratchet (including `check-docs`), catalogue, migration, security definer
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
