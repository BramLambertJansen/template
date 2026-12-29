---
status: approved
namespace: security
---

# Generieke securitysuite

Omit no heading; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

## Goal

Every route in the registry (`routes` in `src/api/app.ts`) and every table in the database catalog automatically gets security tests for session,
permissions, MFA, input, error shape and ownership, so that an app built from this template cannot add a new resource without those
tests running along (preparation for ST-09, `docs/roadmap.md`).

### Starting point: the six threats against what already exists

Reference point: `main` at `0b348e2`. Only read, not run (see "Test plan").

| Threat | Status | What exists (file:line) | What is missing |
|---|---|---|---|
| **H1** A reads, lists, changes or deletes data of B, via the API | **not covered** for a resource | Only the own account: session of another account → 404 (`test/api/eigen-account-deel2.int.test.ts:151`, `:163`); rate limit per user (`test/api/rate-limit.int.test.ts:118`). | The template has no owner resource, so there is nothing to test against; an app gets no A-against-B test via `new:resource` (ADR 0047 point 1). |
| **H2** A reads, changes or deletes data of B, directly on the database under the app role | **partly** | Structure only: `db/tests/invarianten.sql:89-131` (`eigenaartabellen`: no column privilege on `id`/`owner_id`/`created_at`, four policies, index); behavior only for `user_roles` (`db/tests/user_roles.sql:25-32`). | Behavior of the policies of an owner table (B sees 0 rows). The structure check reads no predicate and looks only at `public.*` with a column named exactly `owner_id`; a table in `app` or with `user_id` falls outside it. |
| **H3** A spoofs the owner on insert or update | **partly** | Column privileges exclude `owner_id` (same invariant, `invarianten.sql:94-103`); the `with check` of the template (`scripts/kit/templates/migratie.sql.tmpl`). | No behavior test: an insert/update with `owner_id = B` is tried nowhere. |
| **V** Role without permission calls a route | **partly** | `src/shared/permissions.test.ts:7-44`: every permission × role × strength via `check()`, automatically for new permissions (unit). HTTP: a handwritten route list in `test/api/accounts.int.test.ts:57-64`, `me.int.test.ts:52-56`, `eigen-account.int.test.ts`. | A new route is not in those lists; no test that every route in the registry enforces its permission. |
| **S** No session / expired session on a route | **partly** | No session: only `/api/me` (`me.int.test.ts:46`) and `/api/me` PATCH (`eigen-account.int.test.ts:22`). Expired: at Better Auth level (`test/auth/session-policy.int.test.ts:59`, `:70`) and for the session list (`test/api/review-transactions.int.test.ts:83`). | No test per route in the registry, no expired session (absolute and idle) on a `defineRoute` route. |
| **M** Admin without MFA on routes that require MFA | **partly** | `can()` generic (`permissions.test.ts:33-44`); HTTP for `accounts*` (`accounts.int.test.ts:57-64`), `/api/me` (`me.int.test.ts:59`), own account (`eigen-account.int.test.ts:28`); RLS helper for `user_roles` (`user_roles.sql:31-32`). | Per-route coverage is manual work; a new admin route is not in it automatically. |
| **I** Unknown fields and invalid payloads; error shape `{ code, requestId }` | **partly** | `defineContract` refuses a non-strict schema at startup (`src/core/shared/contract.ts:40`); `createApp` error shape with a fake module (`src/core/api/http/hardening.test.ts:12`); `VALIDATION` for `accounts*` (`accounts.int.test.ts:104`, `:143`) and one own-account route (`eigen-account.int.test.ts:42`, `:116`). | No test across all routes for an unknown field, wrong type, broken JSON or array body; no check that every error response is exactly `{ code, requestId }`, with a `requestId` equal to `X-Request-Id`. |
| **D1** RLS enabled and forced on every table in `public` and `app` | **covered** | `db/tests/invarianten.sql:245` (`zonder_rls`), with a probe that proves the invariant (`:298`). | `better_auth` deliberately has no RLS (only `auth_service`, `:247`). |
| **D2** No broad grants | **partly** | PUBLIC, TRUNCATE/REFERENCES/TRIGGER, `better_auth` closed, column privileges of owner tables (`invarianten.sql:246-249`). | A table-wide `insert`/`update`/`delete` grant to `app_authenticated` or `api_user` on a non-owner table is not seen; no allowlist of grants per table. |
| **D3** Every policy has a pgTAP test | **partly** | `test/datapad/policies.int.test.ts:12-20` + `scripts/kit/check-policies.mjs:11-13`: the policy name occurs as `'<naam>: '` in a `db/tests/*.sql`. | The check proves the name, not that the assert tests behavior. Nothing checks the predicate: `(select app.current_user_id())` instead of bare or `auth.uid()` (AGENTS.md, now only prose), and no permissive `using (true)` for an API role. |

In short: structure and `can()` are well covered; the missing part is **behavior across the whole registry and the whole catalog**,
and the ownership of A against B.

## Roles and who sees what

The suite sees only test users; it shows nothing to end users.

| Fixture | Meaning | How it is made |
|---|---|---|
| `A` | user with role `user` (default), session strength `password`; `A(rol)` for another role from the registry, with MFA if the role is in `MFA_ROLLEN` | `account('user')` from `test/api/account-harness.ts` (real invitation, Better Auth, Mailpit) |
| `B` | second user with the same role, different account | same |
| `<rol>` | per role from `roles.names` outside `MFA_ROLLEN` (in the template `user`), password only | `account('<rol>')` |
| `<rol>Mfa` | per role from `MFA_ROLLEN` (in the template `adminMfa`), after TOTP verification (`session_strength = mfa`) | `account('<rol>')` + `enableTotp()` |
| `<rol>ZonderMfa` | per role from `MFA_ROLLEN` (in the template `adminZonderMfa`), password only | `account('<rol>')` |
| `zonderRol` | signed in, no row in `user_roles` | `inviteUser` without `app.assign_role` |
| `verlopen` | two variants: absolutely expired (`createdAt` > 7 days ago) and idle expired (`expiresAt` in the past) | absolute: `ageSession()` from the same harness; idle: new helper `expireSession(token)` in `test/security/fixtures.ts` that sets `expiresAt` in the past. `ageSession()` only shifts `createdAt`/`updatedAt` (`test/api/account-harness.ts:91-95`), while Better Auth enforces the idle period via `expiresAt` (`expiresIn`, `src/core/api/auth/options.ts:156-159`); the harness stays unchanged |
| `geenSessie` | request without a cookie | no cookie |

- For database tests at row level (H2, H3): `asUser('user')` and `asUser('admin')` from `src/core/api/db/testing.ts`
  (test kit, one transaction that rolls back). That is the same role and actor route as `withUser`, without the API in between.
- A fixture user is fresh per request family or stays under the rate limit (`RATE_LIMIT_MAX`: `lezen` 300, `schrijven` 60, `duur` 10 per
  minute, `src/core/shared/limits.ts:30`); a refused request counts too (the count comes before validation, spec `rate-limit`).

## Data changes (with grants)

No migration and no new table in `public`, `app` or `better_auth`.

Temporarily, though, inside a test transaction that rolls back: a **probe resource** that the suite builds itself from
`scripts/kit/templates/migratie.sql.tmpl` (name `security_probes`), so that the suite has something to bite on and the generator pattern
itself falls under the suite. The template deliberately grants only `select, delete` and postpones the insert/update grants until the fields from the
spec (`migratie.sql.tmpl:15-18`). The probe therefore adds, like a follow-up migration of an app, one field with column grants:
`label text not null`, `grant insert (label), update (label) on public.security_probes to app_authenticated`. That way `A` can legitimately create a row,
while `id`, `owner_id` and `created_at` stay without a column privilege.

For the API layer a **probe app** in the test code: `createApp` with routes from `defineRoute` on the probe table, real database and RLS.
The probe table exists only inside the test transaction that rolls back, so a connection from Better Auth or from the real `withUser` pool
does not see it. The probe app therefore uses the test gateway of `asUser(...).auth` (`gatewayFor`,
`src/core/api/db/test-transaction.ts:90-95`) for the session: a fixed session, no Better Auth. That is the only part of the suite without Better Auth,
and it is bounded: the session and auth path itself (none, expired, missing role or MFA) is proven by AC-2 to AC-5 over the real registry
with real Better Auth sessions. If an app has its own `eigenaar` routes in `routes`, AC-9 runs on them with real accounts and cookies
from `test/api/account-harness.ts`. Database and RLS are mocked nowhere; the probe routes are test fixtures, not app code.

New pgTAP file `db/tests/security.sql` (no change in `invarianten.sql`, so that no existing test changes) with extra
catalog invariants, each with a probe that proves it catches (like `invarianten.sql:295-391`):

- **C1 owner table detected more broadly.** A table in `public` or `app` is a candidate owner table if it has a column that refers to
  `better_auth."user"(id)`, or an owner-shaped column (`owner_id`, `user_id`, or a name ending in `_user_id`), also without a foreign key.
  Every candidate is an owner table or is on an exception list with a reason (`user_roles`, `app.audit_log`, ...). An owner-shaped
  column without a foreign key to `better_auth."user"(id)` is itself a violation, reported with the name of table and column. That way a table with
  `user_id`, in `app`, or with a forgotten foreign key does not fall outside it.
- **C2 predicate.** A policy `to app_authenticated` has `app.current_user_id()` only as `(select app.current_user_id())`; no
  `auth.uid()`, no `using (true)` or `with check (true)` for an API role, unless on an exception list with a reason.
- **C3 grants.** Every grant to `app_authenticated`, `api_user` or `auth_service` on a table in `public` or `app` is on an allowlist
  per table and privilege; a table-wide `insert`/`update` on an owner table is a violation (column privileges are the rule).

The allowlists are in `db/tests/security.sql` itself (test path), not in app code, so that a developer cannot widen them without
the diff guard (`test/**` and `db/tests/**` are gate paths).

## Routes and error codes

No new route, no new permission, no new error code. The suite uses `UNAUTHENTICATED` (401), `FORBIDDEN` (403),
`MFA_REQUIRED` (403), `VALIDATION` (400), `PAYLOAD_TOO_LARGE` (413), `NOT_FOUND` (404) and `RATE_LIMITED` (429) as they are now.

| Method | Path | Permission | Error codes |
|---|---|---|---|
| n/a | the suite iterates all routes from `routes` (`src/api/app.ts`) | per route from the contract | see above |

### How the suite finds routes and tables (data-driven)

- **Routes:** `routes` from `src/api/app.ts` (the only way, because `createApp` refuses everything outside `defineRoute`, `create-app.ts`). Per route
  `method`, `path`, `input` (zod), `permission` and `rateLimit` come from `route.contract`. The suite counts along: `iteraties === routes.length`.
- **Tables:** `pg_class`/`pg_attribute`/`pg_policy` of the migrated database, like `invarianten.sql`.
- **Expected outcome per route and actor:** from its own handwritten oracle in `test/security/fixtures.ts` and `test/security/app/oracle.ts` (per permission the
  allowed roles, literally from the specs) plus the MFA rule from framework §6 (`admin` ⇒ `mfa`), **not** by calling `check()`:
  otherwise the suite tests the implementation against itself. `Permissions` exposes only `names`, `check` and `can` (`src/core/shared/can.ts:25-29`),
  so the roles cannot be read from the implementation; the table in `permissions.test.ts:7-15` is local and stays unchanged. The suite
  is red if the keys of the oracle are not equal to `permissions.names`, so that a new permission does not fall outside it. The
  duplication with `permissions.test.ts` is deliberate: two independent expectations, both in test paths.
- **Only refusals are called.** An allowed call would run the handler (mail, Better Auth); that is the
  acceptance test of the resource itself. Every generic call ends before the handler: 401, 403, 400 or 413. One exception:
  AC-5 calls the admin routes with `GET` as `adminMfa` (read-only transaction), because passing the MFA check
  cannot be proven without a handler (`VALIDATION` comes before it); only `200` or `404 NOT_FOUND` is correct (spec
  `suite-volgt-contract`).
- **Valid sample input** (needed, because `VALIDATION` comes before `FORBIDDEN`): derived from the zod schema (string with `min`, enum first value,
  uuid, number within bounds, optional fields left out, a field that may be `null` gets a real value). If that fails, the test is red with the message `add a sample to test/security/app/resources.ts` (never skip silently).

### Wat niet generiek kan, en hoe een resource het declareert

Two things only the spec knows: **which routes belong to which table, and who the owner is**. Every resource declares that in
**one file** with one line per resource and per route: `test/security/app/resources.ts` for the app, `test/security/resources.ts` for the kit (spec `kit-and-app-parts`; test
paths, so protected and not widenable by the developer).

```ts
// Alleen gegevens, geen asserties. Eén regel per route in het register; ontbreekt er een, dan is de suite rood.
export const routeClassificatie = {
  'GET /me':            { scope: 'eigen-account' },
  'GET /accounts':      { scope: 'admin' },                  // permissie alleen admin; geen rijen per eigenaar
  'POST /invoices':     { scope: 'eigenaar', resource: 'invoices', actie: 'create' },
  'GET /invoices/:id':  { scope: 'eigenaar', resource: 'invoices', actie: 'read' },
  // ...
} as const;

export const resources = {
  invoices: { tabel: 'public.invoices', sample: { create: { /* geldige velden */ } }, lijst: 'GET /invoices' },
} as const;
```

- `scope` is `eigen-account` (always the account from the session), `admin` (only admin with MFA) or `eigenaar` (rows with `owner_id`).
  A route with `scope: 'eigenaar'` automatically gets the A-against-B tests (AC-9). An admin or own-account route does not get them; the
  classification with a reason is a review point.
- The suite is red if: a route in the registry is not classified; an `eigenaar` route points to an undeclared resource; an
  owner table (C1) has no `resources` line.
- If the list has `q`, put the searched field as the first non-empty text value in `sample.create` and `sample.createTweede`.
  Use no `%` or `_` in that value of the first row and both characters in that of the second row. The two rows that the
  suite creates for pagination are also the check for literal search (`test/security/controles.ts:521`).
- `pnpm new:resource` does not write this file (see "Beslissing"), but prints the lines for both structures next to the other
  test changes it already prints (`permissions.test.ts`, menu test).

## Integration

n/a — no external service.

## Copy the shape of

n/a — the shape the suite adopts is under Reuse and UX, "Technique we reuse".

## Reuse and UX

n/a — no screen, no component and no text for users. Reuse elsewhere:

- Existing components: none.
- States per screen: n/a.
- All visible text verbatim: n/a. The suite shows only test output; error messages of the suite (e.g. `add a sample to test/security/app/resources.ts`) are English like the rest of the test code.
- Focus order and keyboard: n/a.
- Technique we reuse: `test/api/account-harness.ts` (fixtures, `ageSession`, `enableTotp`), `test/auth/harness.ts` (`Browser`, CSRF headers),
  `src/core/api/db/testing.ts` (`beginTestDb`, `asUser`), the catalog functions from `db/tests/invarianten.sql` (pattern: `pg_temp` function that returns violations, plus probe), `roles` from `src/shared/roles.ts`.

## Acceptance criteria

Files: `test/security/*.int.test.ts` (run in `pnpm test:db`, so in `gate:slow`; `vitest.config.ts` already picks up `test/**/*.int.test.ts`, no config change), `db/tests/security.sql`.

- **security/AC-1** — Given the route registry, when the suite runs, then every route from `routes` is iterated and the suite fails if the number of iterations is not equal to `routes.length`; a new `defineRoute` in `src/api/app.ts` takes part without a change in the suite. Test: `test/security/routes.int.test.ts`
- **security/AC-2** — Given no session (no cookie), when every route is called, then the response is `401 UNAUTHENTICATED` with exactly `{ code, requestId }`. Test: `test/security/routes.int.test.ts`
- **security/AC-3** — Given a session that has expired absolutely (> 7 days, `ageSession`) or idle (`expiresAt` passed, `expireSession`), when every route is called, then the response is `401 UNAUTHENTICATED` and nothing has changed. Test: `test/security/routes.int.test.ts`
- **security/AC-4** — Given every route, when an actor is used that is not allowed according to the permission table (every kind from the registry for a permission the role does not have, for example `user` for an admin permission, and `zonderRol` for every route; `ac4Gevallen`), then the response is `403 FORBIDDEN` and the handler has not run. Test: `test/security/routes.int.test.ts`
- **security/AC-5** — Given every route whose permission is granted to an admin role (a role from `MFA_ROLLEN`, in the template `admin`), when `<rol>ZonderMfa` calls it, then the response is `403 MFA_REQUIRED`; with `<rol>Mfa` the response on such a route with `GET` is `200` or `404 NOT_FOUND`, and otherwise red with status and code (`ac5Gevallen`; spec `suite-volgt-contract`, AC-11 and design 7). Test: `test/security/routes.int.test.ts`
- **security/AC-6** — Given every route with input, when an unknown field, a missing required field, a wrong type per field, broken JSON or an array body is sent, then the response is `400 VALIDATION` and the handler has not run; a body above `MAX_BODY_BYTES` gives `413 PAYLOAD_TOO_LARGE`. Test: `test/security/routes.int.test.ts`
- **security/AC-7** — Given every error response from AC-2 to AC-6 and every database error path from the probe app (23505, 23503, 42501 and an unexpected exception), then the body is exactly `{ code, requestId }`, `requestId` is equal to the `X-Request-Id` header, `code` is a public code, and the response contains no stack trace, SQL, table or constraint name. Test: `test/security/routes.int.test.ts`
- **security/AC-8** — Given every owner table in the catalog (C1), when `A` creates a row and `B` tries `select`, `update` and `delete` under the same app role, then `B` touches 0 rows, and the row of `A` is unchanged. The column for the update probe comes from `sample.updateRij`, otherwise from `sample.update`. If the app role has UPDATE privilege on no column at all, the update probe is dropped with a notice and an update by `A` and `B` gives `42501`; a privilege that cannot be determined is red (spec `suite-volgt-contract`, AC-7 to AC-9). Test: `test/security/ownership.int.test.ts`
- **security/AC-9** — Given every route with `scope: 'eigenaar'`, when `B` uses the id of `A` for reading, changing and deleting, then the response is `404 NOT_FOUND` (same response as for an unknown id, no enumeration), the list of `B` contains nothing of `A` (also with cursor pagination, `limit: 1`, if the list contract has `limit`, and with `q` if the contract has `q`; without `limit` the suite is red with a notice, spec `suite-volgt-contract`), and the row of `A` is unchanged. Test: `test/security/ownership.int.test.ts`
- **security/AC-10** — Given an insert or update with the `owner_id` of `B` by `A` (directly on the database and via the API input), when that is attempted, then it fails (`42501` directly; `400 VALIDATION` via the API because the input is `.strict()`) and nothing changes; `id` and `created_at` cannot be chosen by `A` either. Test: `test/security/ownership.int.test.ts`
- **security/AC-11** — Given a route that is not in `routeClassificatie`, an `eigenaar` route without a `resources` line or an owner table without a `resources` line, when the suite runs, then it is red with the name of the missing item (fail-closed, never skip). Test: `test/security/ownership.int.test.ts`
- **security/AC-12** — Given `db/tests/security.sql`, when the catalog contains a violation of C1, C2 or C3, then the test fails with the name of the table or policy; for every invariant a probe proves that it catches a deliberate error and lets the correct variant through. Test: `db/tests/security.sql`
- **security/AC-13** — Given the probe resource from the generator template, when it goes through the full suite, then it is green; with a deliberately broken variant (policy removed, column privilege on `owner_id`, `using (true)`, route without strict input) the suite is red on the matching AC. Test: `test/security/self.int.test.ts`
- **security/AC-14** — The suite in `test/security/` runs against the real local stack (Postgres, Better Auth, Mailpit), without a mocked API or database, without `skip` or `todo`; the only deviation is the session of the probe app via the test gateway of `asUser` (see "Data changes"). Process part withdrawn by ADR 0103. Was: "Given `pnpm gate:slow`, when the suite runs, then …, and it fits within the existing runner (ADR 0044)." Test: `test/rails/security-suite-echt.test.ts`
- **security/AC-15** — Withdrawn by ADR 0103 (process evidence is not an acceptance criterion). Was: Given the PR, when it is done, then the relevant docs in it are updated with `bestand:regel` (framework §4 Tests and §8, `docs/gouden-pad.md`, `docs/dod.md` Security, one line in `AGENTS.md`, `CHANGELOG.md`).
- **security/AC-16** — Given an owner resource with `q` in the list contract, then the suite, as A, requests the list separately
  with `q=%` and `q=_`. Across all pages each request returns only the id of A's second row, exactly once. Any other
  outcome is a suite problem with the resource name and the search term concerned. If the two samples do not meet the fixture
  agreement or the list contract refuses one of the two terms, the suite reports a problem with the resource name and the reason.
  A list without `q` does not get these two search requests. Test: `test/security/search-literals.int.test.ts`.

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Route with a path parameter (`/accounts/:id/block`) | Parameter value comes from the schema (valid sample) or from `sample`; 401/403 come before the lookup | n/a |
| `GET`/`DELETE` | input from the query string, not from a body; an invalid query is the same `VALIDATION` | `VALIDATION` |
| Rate limit hits the suite | Fixture users are not reused for all routes; per route family a fresh user or a count budget under `RATE_LIMIT_MAX` | `RATE_LIMITED` (429) only if the suite itself counts wrong: then red |
| `duur` routes (mail) | Only refusals are called; no mail goes out | n/a |
| AC-5 with `<rol>Mfa` (in the template `adminMfa`) | Only on routes with `GET` (read-only transaction); only `200` or `404 NOT_FOUND` is correct, any other response (also `400` or `429`, which come before the MFA check) is red; the positive flow of write routes is the acceptance test of the resource | n/a |
| Sample cannot be derived from the zod schema | Suite red with a hint; no silent skip | n/a |
| Route that exists outside `routes` (Better Auth `/api/auth/*`, `/api/health`, `/api/ready`, `/api/dev/login-as`) | Outside this suite: Better Auth has its own tests (`test/auth/`); the public exceptions are a closed list (framework §3) | n/a |
| New role (`roles` from `src/shared/roles.ts`) | The actor kinds come from `roles.names` (`actorSoorten` in `test/security/fixtures.ts`); by hand the role goes into `test/security/app/oracle.ts` (`APP_ORACLE`, `APP_ROLE_GRANTS` with `app.use`, and an admin role into `APP_MFA_ROLES`); `appUseVerschil` and `beheerVerschil` are red with the role name until that holds (spec `suite-volgt-contract`, design 7) | n/a |
| A table without an owner column (`app.rate_limits`, `app.retention`) | Does not fall under C1; does fall under C2 and C3 and the existing invariants | n/a |
| Deliberate exception (e.g. `app.audit_log` has its own policies) | On the exception list in `db/tests/security.sql` with a reason; a missing reason is red | n/a |

## Also affects

- `docs/framework.md` §4 (Tests), §6 (authorization, MFA, grants) and §8 (step 3: the tester declares in `resources.ts`) — protected, owner approval.
- `docs/gouden-pad.md` (step for the tester), `docs/dod.md` section Security and data, `AGENTS.md` line under **Tests** (one line; no budget overrun, framework §9).
- `scripts/kit/new-resource.mjs` and its templates: only printing the declaration lines (option a, see "Beslissing").
- Search escape (AC-16): `test/security/controles.ts`, the sample agreement in `test/security/resources.ts` and a new
  integration test. The existing AC-9 tests run the same check for the real registry (including `/files`) and the
  ordinary probe. The accounts route is an admin list and has its own database test in
  `test/api/accounts-search-escape.int.test.ts` (lijstpagina/AC-18). See the item of the same name in `docs/roadmap.md`.
- `docs/roadmap.md`: no new item; the suite belongs to ST-09 (owner decision, see "Open questions").
- ADR 0047 (point 1: "no tests"): stays, because the owner chose option (a).

## Out of scope

- Better Auth routes (`/api/auth/*`), CSRF matrix (ADR 0041), rate limit behavior itself (spec `rate-limit`), e2e and UI accessibility.
- Whether the **chosen** permission for a route is the right one (spec intent, review), and the positive behavior of a resource (acceptance tests of the tester per spec).
- Tightening `check-policies` so that the assert must test behavior instead of only naming the name: desirable, but it changes an existing check; to be put forward separately.
- The mutation check as a repeatable job (step 3 of the assignment): only after approval.
- Dynamic scans (ZAP, fuzzing), external pentest, dependency scanning (already exists: osv-scanner, CodeQL).

## Test plan

1. `test/security/fixtures.ts` — the seven fixtures, on top of `account-harness.ts` and `testing.ts`.
2. `test/security/routes.int.test.ts` — AC-1 to AC-7: one `test.each` per threat over the registry.
3. `test/security/ownership.int.test.ts` — AC-8 to AC-11 against the probe resource and probe app.
4. `db/tests/security.sql` — AC-12 (C1 to C3) with probes.
5. `test/security/self.int.test.ts` — AC-13: green with the correct probe, red with the broken variants.
6. Running: `pnpm gate:fast` locally and `pnpm gate:slow` via `pnpm pr:verify <nr> --watch` (CI evidence). The session in which this spec
   was recorded has Node 26.11.1 and `node_modules`, but no reachable Postgres, Mailpit or API (`feiten`); the spec was therefore drawn up
   by reading only and there is no result yet.
7. Mutation report (step 3 of the assignment): in throwaway branches, deliberately break something per category — H: drop a policy or set `using (true)`, grant a column privilege on `owner_id`; V: bypass the permission check in `routeHandler`; S: switch off the session check or stretch the expiry period; M: switch off the MFA rule in `can()`; I: make a contract non-strict, leak a stack trace in `onError`; D: do not force RLS, set a broad grant. Per mutation: which test went red, or not (that is a gap).

## Beslissing voor de eigenaar: wie maakt de resource-specifieke tests?

**Owner decision (2026-10-20): option (a).** The tester writes the resource-specific tests; `pnpm new:resource` only prints the
declaration lines for `test/security/app/resources.ts` and writes no test file.

`new:resource` now deliberately writes no tests (ADR 0047 point 1; framework §8 step 3 gives them to the tester).

| Option | For | Against |
|---|---|---|
| **(a) The tester, plus a declaration line printed by `new:resource`** (chosen) | Keeps independence: the builder does not write the tests against their own work (framework §8). `resources.ts` is in a test path, so the developer cannot put an exception in it (role gate, diff guard). No change to ADR 0047. The generic tests cover the standard layer; the tester writes only what comes from the spec (domain rules, ACs, fields). If the tester forgets the line, the suite is red (AC-11). | One manual step per resource (copying the line and filling in `sample`); covered by a red suite, not by discipline. |
| (b) `new:resource` writes the tests | No manual work; the build agent need not think of anything. | The generator does not know the fields and rules (OV-5: no fields), so it writes either empty or generic tests; the tester is no longer independent; a test file written by a script is invisible to the role gate (ADR 0047 Context, only the diff guard catches it); ADR 0047 point 1 has to be changed. |

The "automatic" lies in the suite itself (registry and catalog), not in writing test files: a new route
or table takes part without anyone doing anything, and what cannot be derived turns the suite **red** instead of skipping silently.

## Protected paths, dependencies and PR split

**Protected paths (framework §10)**

- Adding is allowed and touches no existing file: `docs/template/specs/security-suite.md`, `test/security/**`, `db/tests/security.sql`.
- Does touch (owner approval, `voorReview` or gate): `docs/framework.md`, `docs/dod.md`, `AGENTS.md` (one line), `scripts/kit/new-resource.mjs` with templates (`scripts/**`, `voorReview`), possibly `package.json` only if the owner wants a separate `test:security` script (proposal: not needed; the suite runs in `pnpm test:db`).
- No change in: `src/core/**`, `vitest.config.ts`, `db/migrations/**`, `.github/**`, `.claude/**` (except the decision record in `.claude/decisions.json` in PR 1). The permission oracle is in `test/security/fixtures.ts` and `test/security/app/oracle.ts`; `permissions.test.ts` and `test/api/account-harness.ts` stay unchanged (see Routes and Roles).
- No existing test is changed.

**New dependencies:** none. Existing and sufficient: `vitest`, `pg`, `zod` (v4 introspection like `contract.ts:40`), `drizzle-orm` (probe handlers with `sql`).

**PRs (one topic per PR, in this order)**

1. `docs(specs): generic security suite (proposal)` — this spec and the decision record per build branch. Step 1.
2. `test(security): route-register suite` — fixtures, AC-1 to AC-7 (and the probe app). Only test paths + docs; tester role.
3. `test(security): ownership and catalogue invariants` — AC-8 to AC-13, `db/tests/security.sql`, `resources.ts`; tester role.
4. `feat(generator): print security declaration from new:resource` — `scripts/**`, so owner approval; contains the matching docs changes (framework, golden path, dod, AGENTS.md).
5. After approval, step 3: mutation report (no code in `main`) and then a proposal for a repeatable mutation job.

Docs go along per PR with the code they describe; PR 1 contains only the spec and the decision record.

## Open questions

Answered by the owner on 2026-10-20 (recommendations adopted):

1. Option (a) or (b) for the resource-specific tests? **(a)**, see "Beslissing".
2. Own roadmap item, or under ST-09? **Under ST-09**; no new roadmap item (framework §1: the trigger is ST-09).
3. May the suite read `scripts/kit/templates/migratie.sql.tmpl` directly to build the probe resource? **Yes.** A template change
   thereby shows up as red; that is desired.
4. May C2/C3 bind all existing tables to allowlists right away, with as first run a list of exceptions that the owner assesses?
   **Yes.** The exceptions with reasons are in PR 3 for assessment.
