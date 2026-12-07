# 0052 — Separate account measures and last successful login

Status: accepted

Revised: 2026-11-15 (#715): door ADR 0092 punt 5, punt 6: de laatste beheerder heeft één definitie, `app.has_counted_beheer()`, voor elke beheerrol

Revised: 2026-10-30 (#385): in Gevolgen vervalt het taakmandaat; de bronbestanden blijven als scope
([0063](0063-compacte-kennisbasis-en-lichtere-werkstraat.md)).
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

## Context

On 2026-10-21 the owner confirmed two choices from the
[spec accountstatus-en-laatste-login](../specs/accountstatus-en-laatste-login.md): deactivating and blocking are
separately reversible, and only a fully successful login counts, including required MFA. Only administrators see
the last login. On 2026-10-21 the owner also gave approval for this technical design and then explicitly
instructed that the feature be built before the decision merge. This document is not build evidence.

ADR 0026 handles blocking through the auth user, a checked database function and
the last admin lock. Current main also checks blocks and absolute session expiry on direct auth routes,
and `src/api/routes/accounts.ts` cleans up sessions after the commit. This extension keeps those guarantees and adds
independent deactivation and session generations: auth routes must also respect both measures, and activating or unblocking
may never give an old session access again if physical session cleanup failed or overlapped with a login.

## Decision

Substantive approval by the owner on 2026-10-21, building on ADR 0026:

1. **User fields.** New nullable columns `better_auth."user".last_login_at` and `deactivated_at`, both
   `timestamptz`. Better Auth gets additional fields `lastLoginAt` and `deactivatedAt` with `input: false`.
   The existing `blocked_at` stays independent. No historical backfill of the last login.
2. **Session generation.** A new `session_version` on the user and on the session, both integers with
   initial value zero. Existing sessions start at zero; the value is exclusively server-controlled. Every real
   transition to blocked or deactivated raises the user version atomically in the status mutation. Restoring does not lower
   the version. When account access is checked before creation, the session takes over the user version.
   A later MFA step or session replacement may not silently update an outdated version.
3. **Access.** Sessions are usable exclusively if both measures are absent and the session version equals
   the current user version. This applies to the application gateway, direct auth routes and server calls
   of sensitive auth operations. New sessions for a disabled account are refused. A measure
   that commits after the first check still invalidates, through the version, a session created in the meantime.
   An old cookie stays invalid even after activating/unblocking. Physical session cleanup is additional and may not
   reverse the committed refusal of access; a cleanup error may not produce a valid session either.
4. **Last login.** Auth writes a server timestamp exclusively after a fully successful, permitted login.
   With required MFA only the completed MFA step counts. No update on a failed login, incomplete MFA,
   session refresh, profile change or session replacement after a password change. Recording happens
   conditionally on account access that is still permitted and the correct session version; a session revoked at the same time
   may not register a new successful login. An update keeps the largest timestamp, so that concurrent
   logins never set the value back. A write error does not produce a successful login.
   The composition root registers through a callback whether the role requires MFA; auth reads no app tables itself.
   An MFA challenge keeps a linked session version in a verification record that is valid for as long, so that
   blocking followed by unblocking does not make a challenge that is still running valid again.
5. **Deactivating.** New function `app.set_account_deactivated(p_user_id text, p_deactivated boolean) returns void`,
   `security definer`, owner `app_definer`, `set search_path = ''`, fully qualified names and execute
   exclusively for `app_authenticated`. The function requires `app.is_mfa_admin()`, checks existence and credentials,
   refuses self-deactivation, and uses the same advisory lock as blocking and role changes.
   A repeat is a no-op; a real change writes `core.account.deactivate`
   or `core.account.activate` in the same transaction, with actor, target and requestId. Activating does not change `blocked_at`.
6. **Last administrator.** The block function, the deactivation function and the existing last admin trigger use
   the same definition: an admin with credentials, without a block and without deactivation. Check and mutation
   are serialized through the existing lock; so blocking and deactivating cannot overtake each other.
7. **Grants.** Extend exclusively the existing column allowlist of `app_definer` with select on `last_login_at`,
   `deactivated_at` and user `session_version`, and update on `deactivated_at` and user `session_version`.
   Auth writes the last login as `auth_service`; `app_definer` gets no access to the session table.
   No new database roles, broad grants or provider dependency. The new function goes into the
   function catalogue; the existing allowlist invariants test every new grant.
8. **Account list.** The view `app.accounts` adds the new fields after the existing columns and keeps the
   owner and the MFA admin filter. The strict contract returns timestamps as an ISO string or null. The list shows
   block and deactivation separately; search/filter may not hide either of them under concurrency.

## Alternatives

- One status for blocking and deactivating: does not fit the confirmed owner decision.
- Only deleting sessions: a cleanup error or race can make an old session usable again after restoring.
- Deriving the last login from session activity: session refreshes then count, and cleaned-up sessions lose history.
- A separate app table for account measures: needs extra data access from auth next to the existing user fields.

## Consequences

A new append-only migration; extension of auth fields, hooks, session check, last admin check,
admin view and UI. No new dependency. The generator does not fit this extension of an auth user and an
existing view; the build uses the existing route contracts and UI components.

Before the build, the exception for auth column permissions in framework §6, the ADR references involved and the
database invariants are updated with the owner's approval. The source files of this decision
are `src/core/api/auth/auth.ts`, `src/core/api/auth/options.ts`, `src/core/api/auth/hooks.ts`, the new
`src/core/api/auth/account-lifecycle.ts`, `src/core/api/auth/session-policy.ts` and
`src/core/api/auth/session-guard.ts` and `src/core/api/auth/profile.ts`, plus `src/api/app.ts` and `src/api/server.ts`.
The helper module bundles the checks and the registration
from this decision.
Protected docs and existing tests keep their own review requirements.

Integration and pgTAP tests prove versions, auth access, atomic audit and the mixed last admin races.
E2E proves the last login display and all four status combinations, including invalid old cookies after restoring.
The pinned Better Auth version must prove the hooks with real local stack tests; a missing hook point is
a design blocker, not a reason to weaken the access guarantee.
