---
paths:
  - "src/api/**"
  - "src/core/api/**"
  - "deploy/**"
  - "src/shared/contracts/**"
---

# Rules for `src/api` and `src/core/api`

Verbatim from `docs/framework.md`; on a difference the rulebook wins.

- **R-ARCH-01** App extends by registering, never by changing core; if something does not fit: propose an extension point in the template; fix a core error in the template (0040)
- **R-WORK-09** Route only through `defineRoute(contract, handler[, { prepare }])` or `definePartnerRoute`, one file per resource, contract with `defineContract` (`method`, `path`, `input`, `output`, `permission`) in `src/shared/contracts/<resource>.ts` (account module: `src/core/shared/account/`), pure logic without I/O in `src/api/domain`; new error code text in `src/web/copy/errors.ts` (AGENTS, rules)
- **R-CODE-03** Parse at every boundary with zod through `defineRoute()` or `definePartnerRoute()` (`.strict()`); env schema only in `src/core/api/env.ts` (fw)
- **R-DB-03** `withUser(actor, tx => …)` the only entry: one transaction per request (GET read only), checks `current_user = session_user`, sets role, `app.user_id`, `app.session_strength`, `app.request_id` (server `requestId`) with `set_config(…, true)` (0042, 0051)
- **R-DB-04** Only `withUser()` translates database errors (23505 `ALREADY_EXISTS`, 23503 `NOT_FOUND`, 42501 `FORBIDDEN`); a route does not catch them, uses `ctx.actor`, no query outside `tx`, no second connection (0042)
- **R-ARCH-06** API and database in one region; a small pool at module level; no sequential queries per request (database time in the log: R-SEC-08); routes lazy; bundle budget per screen in `src/web/bundle-budget.ts`, tested by `test/ui/bundle-budget.test.ts` in `gate:fast` (fw)
- **R-SEC-02** Errors to the outside only `{ code, requestId }`; `logUnexpectedError()` never logs message, stack, query, cause (of a cause only its SQLSTATE); not covered: the error log of Better Auth, the stop message of `src/core/api/env.ts`, the default error of `src/core/api/http/web.ts` (fw)
- **R-SEC-08** Log per request `requestId`, user ID, duration, database time, without PII, through `src/core/api/obs`; client errors allowlist fields, no PII or free text, deduplicated for 5 min (0045, 0051)
- **R-LAYER-05** Only `src/core/api/db` (driver `pg`, Drizzle) and `src/core/api/auth` (Better Auth as `auth_service`: schema `better_auth`, plus only `execute` on functions of class `auth` in `app`) make database connections; `src/api` and `src/core/api/{account,jobs,privacy}` use only `drizzle-orm[/pg-core]` with the `tx` they get, never a driver (0042, 0043, 0075, 0124)
- **R-AUTH-01** Login only from the browser; Better Auth pinned in `src/core/api/auth` on `/api/auth/*`; only the plugins two-factor and magic link, another one needs an ADR (0041)
- **R-AUTH-02** Session in the database, `cookieCache` off; cookie `__Host-`, `httpOnly`, `Secure`, `SameSite=Lax`; no token in `localStorage`; 7 days absolute, idle time per app from 5 minutes to 12 hours (default 12 hours) with a warning 2 minutes before; no idle end for a session with the choice "stay signed in on this device" (refused for an admin role at every use, an app can switch it off), `freshAge` 10 min; a change of the password, 2FA or the email address revokes other sessions, waiting logins and open reset links; the session list never token, IP or raw user agent (0041, 0043)
- **R-DB-06** `can()` governs the function level, RLS the row level; roles from `user_roles`, never from the session; user-editable fields never for authorization (fw)
- **R-SEC-03** Rate limit on every `defineRoute` and `definePartnerRoute` route (`read`, `write`, `expensive` through `rateLimit`; mail or expensive computation: `rateLimit: 'expensive'`, never an own number per route; a route with a partner step (`definePartnerRoute`): `rateLimit: 'expensive'`, otherwise `createApp` refuses at startup (0077)) and on login/reset, storage in the database, IP only from `CLIENT_IP_HEADER`, which the host sets to exactly one address; `bodyLimit` and page size from `limits.ts`; health and ready without a limit (0041, 0049)
- **R-ARCH-05** The browser talks only to the API, same-origin through `/api`; no server rendering; per host one adapter in `deploy/<host>/`, without logic (fw)
- **R-DB-15** `app.audit_log` append-only, RLS forced, the row in the same transaction, details only IDs and enums, retention at least 1 year, read only by an admin role with MFA (`app.is_mfa_admin()`). Known gap: if the route commit fails after inviting, an account without a role and without an audit row remains (0051, 0092)
- **R-DB-16** App actions in `src/shared/audit.ts` (never `core.`) through `ctx.audit()`; core account actions through `app.assign_role`, `app.set_account_blocked`, `app.audit_account_action` (0051); the 2FA reset of `admin:create` and `account:recover` through `app.audit_second_factor_reset` (0051); the integration switch through `app.set_integration_enabled` (`core.integration.enable`/`disable`, 0077)
- **R-TEST-03** Per permission and policy a negative test (one per forbidden role, `FORBIDDEN`), a test for invalid input, a race test with two concurrent requests for uniqueness or money (fw)
- `process.env`: **R-LAYER-08** (framework §2); app variables come as a schema in src/api/env.ts as soon as the app has its own variables.
- CSRF middleware before all routes, no `cors()`: **R-SEC-01** (framework §6).

How (not a norm):

- Extend through `src/api/app.ts`, `src/api/kit.ts`, `src/shared/permissions.ts`, `src/shared/errors.ts` (new error code), `src/shared/limits.ts`; handlers in `src/api/routes/<resource>.ts` are thin; `input`/`output` are zod schemas from `src/shared`.
- Route input rejects NUL in decoded query, body and path parameter values and object keys at any depth with `VALIDATION` after rate limiting and before permission checks (`src/core/api/http/create-app.ts:136`).
- Rate limit by default GET `read`, otherwise `write`; `expensive` in the contract (R-SEC-03).
- Audit: `defineAuditActions`, key `<topic>.<action>`, `ctx.audit(action, targetId, details)`; the row rolls back with the route. Invite/reinvite through `app.audit_account_action` (`src/core/api/account/actions.ts`). Details: R-DB-15.
- Race test: exactly one of the two requests succeeds.
- A table has page numbers (R-CODE-09): contract with `defineTableSearch` and `tablePageSchema`; the handler returns `tablePage(tx, …)` from `src/core/api/db/table-page.ts` unchanged, with every condition in its one `where` (golden path, steps 5 and 7).

## Built: where everything is

`withUser()` (Drizzle `tx`, role from `user_roles`, error translation), `createApp` (CSRF, `bodyLimit`, `secureHeaders()`, `onError`,
only routes from `defineRoute` or `definePartnerRoute`), `createRouteKit`/`defineRoute`/`definePartnerRoute` in `src/core/api/route`, contracts with `defineContract` in
`src/shared/contracts/`, `src/api/kit.ts`, Better Auth (`src/core/api/auth`) and the env schema. A new route = first the contract
in `src/shared/contracts/<resource>.ts`, then the handler in `src/api/routes/<resource>.ts`, then both in the lists
(`src/shared/contracts/index.ts`, `src/api/app.ts`). Route tests against the real database: the testkit from `src/core/api/db/testing.ts` (`beginTestDb`, `asUser(rol)` with an
`auth` gateway for `buildApp`); for a race, a real session or committed rows real accounts (step 6 of the golden path). Tables and views for `tx`: `src/api/db/schema.ts` (in core `src/core/api/db/schema.ts`; generated, `pnpm db:generate`); queries with `drizzle-orm`
(`eq`, `desc`, `sql`), never a driver (R-LAYER-05). Something outside the database (e.g. inviting through Better Auth): through `ctx.services`
(`src/api/services.ts`; inviting, sessions and profile are account services of core, `src/core/api/account/services.ts`, which an app spreads unchanged), which translates core errors into error codes. Example of everything together: `src/api/routes/files.ts`. Request logging: `createApp({ log })` with `src/core/api/obs/request-log.ts`; a route does not log itself.
Two phases (spec bestandsopslag): `defineRoute(contract, handler, { prepare })` runs `prepare` without a transaction between two
`withUser()` calls; the handler gets `ctx.prepared()` (`src/core/api/http/prepare-route.ts`). Files: `createApp({ files })`
with `createFileService` from `src/core/api/storage`; only that one throws `STORAGE_UNAVAILABLE`; the dev route `/api/dev/files/:token` only with `APP_ENV=local`/`test`.
Background jobs (`startJobs`, `runJobsOnce`, `src/core/api/jobs`; an app registers jobs with `jobs` in the
`runServer` call, as a list or as a function that gets `{ files }`) and the mail outbox (R-JOB-05): inviting, re-inviting and the reset link of an admin put in the transaction of the route
only a row with `select app.enqueue_mail('core.invitation' or 'core.password_reset', id)` (`src/core/api/account/actions.ts`); the job `core.mail`
sends with `sendCoreMail` (`src/core/api/auth/core-mail.ts`); the route sends no mail itself (runbook
`docs/operations/mail-outbox.md`). Privacy (R-PRIV-04): `GET /api/me/export` (`src/core/api/account/own-account.ts`) with
`app.kit_export_me()` and the exporters from `createApp({ privacy })` (template: exporter `files`). Deletion (R-PRIV-02):
`DELETE /api/accounts/:id` (`src/core/api/account/actions.ts`) through `ctx.privacy.deleteAccount(id)`: `app.delete_account` and then the
erasers from `createApp({ privacy })`, in the same tx.

## Decided, not yet built

ST-22 beheeroverzichten (spec `beheeroverzichten`, approved); the requirements are in issue #1881 (R-DOC-10).
Do not build ahead on it; if something is not in `node scripts/kit/facts.mjs`, ask.
