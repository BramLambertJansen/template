---
name: security-review
description: A security review of a branch or PR along the rules of the template (permissions, RLS, CSRF, secrets, error output). Read-only.
context: fork
agent: reviewer
allowed-tools: Bash(node scripts/kit/feiten.mjs *), Bash(git diff *)
---

# Security review

The review runs in a separate reviewer subagent (read-only through the agent's tool list and the role gate); the session that built the change does not judge it itself.

Routes and permissions now:

!`node scripts/kit/feiten.mjs routes permissies`

Walk through the change (`git diff origin/main...HEAD`) for:
1. Every route through `defineRoute` with a permission, input `.strict()`, and a test per forbidden role; an admin action demands MFA.
2. Every new table: RLS forced, explicit grants, a policy per access path with a pgTAP test; no `SET ROLE` or `set_config(…, false)`.
3. `security definer`: `search_path = ''`, owner `app_definer`, an actor check in the function.
4. No `process.env` outside `src/core/api/env.ts`; no secret in the browser (only `VITE_`); nothing from `.env*` read or committed.
5. Errors to the outside only as `{ code, requestId }`; no stack trace or SQL.
6. CSRF middleware unchanged, or with the test matrix from ADR 0041.
7. No new dependency without approval of the owner.
8. MFA and session strength: admin permissions go through `MFA_REQUIRED` in `can()`; sensitive account changes demand a fresh session (`SESSION_FRESH_SECONDS`, otherwise `SESSION_NOT_FRESH`) and with TOTP the strength `mfa`, not just a login.
9. IDOR: can a user reach data with someone else's id? Check list, detail and change routes for ownership through actor and RLS, not through an id from the input.
10. Audit: an app route registers its action (`defineAuditActions`) and writes through `ctx.audit`; actions through Better Auth go through `app.audit_account_action`. `app.audit` refuses target type `account` and the prefix `core.`. Read actions, logins and failed attempts are not logged (ADR 0051 point 8).
11. Rate limits: every route has a category through `rateLimitCategory()`; check whether it fits. Expensive or sensitive routes belong in `duur` (`limits.ts`); `/api/auth/*` falls under the Better Auth limit.
12. Token flows: invitation and reset are one-time through Better Auth; the email change link is a stateless JWT, reusable within `EMAIL_CHANGE_TTL_SECONDS` (short expiry is the protection). For all flows: expiry according to `src/core/shared/limits.ts`, not guessable, no token in logs.

Report: per finding `bestand:regel`, severity, and the path from input to fault.
