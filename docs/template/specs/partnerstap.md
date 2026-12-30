---
status: approved # #536
namespace: partnerstap
---

# Partner step in the route kit

Leave no heading out; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

## Goal

A route can read from a partner on request without a user without the right reaching the partner and without the call
holding a database connection: rate limit, role, permission and MFA come before the call, and the call runs between two
`withUser` transactions (ADR 0077 points 3 and 7, supplementing ADR 0060 point 7; ST-15, building block M2). No new ADR:
order, error order and `rateLimit: 'duur'` were decided in 0077. The pre-step for storage (spec bestandsopslag,
R-STOR-03) does not change.

## Roles and who sees what

Whoever has the contract's permission (admin with MFA) reaches the partner; anyone else gets the kit's ordinary error and
the partner sees nothing. On a partner error the user sees only the text of the `UPSTREAM_*` code (R-SEC-10). The partner
sees what the app sends in the step (spec uitgaande-client), never the user's session or request.

## Data changes (with grants)

n/a — no migration, table or function. The step reads the switch with the existing `readSwitch` (spec koppelingsregister).

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|
| — | no new route; new shape `definePartnerRoute` | the contract's | existing: `UPSTREAM_INVALID` 502, `UPSTREAM_UNAVAILABLE` 503, `UPSTREAM_TIMEOUT` 504 |

**API** (`src/core/api/route/kit.ts`, types in `src/core/api/route/partner.ts`; no `any`, ≤ 3 parameters, OV-1):

```ts
// createRouteKit levert naast defineRoute:
definePartnerRoute(contract, partner: PartnerStep<Input, Services, Loaded, Result>, handler): RouteDef;

interface PartnerStep<Input, Services, Loaded, Result> {
  readonly integration: string; // naam uit het register (spec koppelingsregister)
  // Eerste withUser, read-only (OV-2): alleen wat de aanroep nodig heeft, bijv. een extern ID, en de controle op bestaan en
  // eigenaar van een resource uit de input (NOT_FOUND vóór de aanroep, ADR 0077 punt 7). Optioneel; zonder: undefined.
  readonly load?: (ctx: { input: Input; actor: RouteActor; tx: Tx }) => Promise<Loaded>;
  // Zonder transactie en zonder verbinding; de aanroep zelf via een IntegrationClient met `reading`.
  readonly call: (ctx: { input: Input; actor: RouteActor; loaded: Loaded; reading: SwitchReading;
    requestId: string; services: Services }) => Promise<Result>;
}
// De handler krijgt RouteContext plus `partner: Result`.
```

`RouteDef` gets an optional field `partner` (the step without types); `defineRoute` and a route without a step do not
change. `src/api/kit.ts` exports `definePartnerRoute` next to `defineRoute`.

**Types back** (KAN-7): `RouteDef.partner` keeps `load`, `call` and the handler with `unknown` for `Loaded` and `Result`,
so that `createApp` keeps one route type. `definePartnerRoute` in `src/core/api/route/partner.ts` wraps `call` and the
handler and restores the value there with `unsafeCast`, exactly twice: `unsafeCast<Loaded>(loaded, 'comes from load of the same
definePartnerRoute; RouteDef stores it without a type')` and `unsafeCast<Result>(partner, 'comes from call of the same
definePartnerRoute; RouteDef stores it without a type')`. Nowhere else an `unsafeCast` for the step.

**Resource in the input** (ZOU-5): if the input has a resource ID, `load` checks existence and ownership (through RLS or an
explicit owner condition) and throws `NOT_FOUND`, so that a foreign or unknown resource does not reach the partner. The
handler may repeat that check, but may not have it as the only place.

**Order** (`routeHandler` in `src/core/api/http/create-app.ts` chooses its own path in `src/core/api/http/partner-route.ts`
for `route.partner`; functions ≤ 60 lines, R-CODE-02). `src/core/api/db` does not change:

1. session (`UNAUTHENTICATED`); read the raw input, as now.
2. **First `withUser`**, under the marker, with the rate limit (`RATE_LIMITED`; one count per request, spec rate-limit),
   always `readOnly: true`: parse the input (`VALIDATION`), role (`FORBIDDEN`), `route.check` (`FORBIDDEN`,
   `MFA_REQUIRED`), then `load` (an own error such as `NOT_FOUND` goes out unchanged), then
   `readSwitch(tx, integration)`. The transaction closes and the connection goes back to the pool before step 3.
3. **Call**: `call` outside every transaction and outside the marker, with `requestId` = `c.get('requestId')`. An
   `AppError` (`UPSTREAM_*` from the client, or an own code after `expect`) goes out unchanged; every other error, also
   `OutboundUsageError`, becomes `INTERNAL_ERROR`. The kit translates nothing itself and adds no timeout of its own: the
   client bounds each call (`OUTBOUND_BUDGET_MAX_MS`), the reading bounds the whole (`INTEGRATION_SWITCH_MAX_AGE_MS`).
4. **Session again** (MUST-1, OV-3): `auth.getSession(c.req.raw.headers)` once more, including the `set-cookie` lines.
   No session (deactivated, blocked, logged out, expired or `session_version` raised: `getSession` then returns `null`,
   `src/core/api/auth/auth.ts`) or a different `userId` than in step 1: `UNAUTHENTICATED`, no second transaction. The
   actor of step 5 comes from this session. Needed because `withUser` reads only `user_roles` and deactivating or
   blocking leaves the role in place.
5. **Second `withUser`**, under the marker, without rate limit, `readOnly` only for `GET`, with `createRouteEffects`
   (`afterCommit`, `afterRollback`): role and `route.check` again (OV-3), then the handler with `ctx.partner`, then the
   output check.

`timeDatabase` counts only the two transactions, not the call. The marker wraps both callbacks, so the handler, `load`
and `afterCommit` cannot call the partner (R-CODE-12).

**Startup** (`createApp` throws, the message names method, path and rule):
- a route with `partner` whose `rateLimitCategory(contract)` is not `'duur'` ("route with partner step needs `rateLimit: 'duur'`");
- `partner.integration` not in `config.integrations` (or no `integrations` passed).

**Error order** (ADR 0077 point 7): `UNAUTHENTICATED`, `RATE_LIMITED`, `VALIDATION`, `FORBIDDEN`, `MFA_REQUIRED`, an error
from `load` (such as `NOT_FOUND`), only then `UPSTREAM_*` or an own code from `call`, then `UNAUTHENTICATED` from step 4,
then `FORBIDDEN`/`MFA_REQUIRED` from step 5 and the errors of the handler. A switched-off integration gives
`UPSTREAM_UNAVAILABLE` without a call through the client (OV-4).

| Concurrent situations | Expected outcome |
|---|---|
| no permission + integration off + partner would time out | `FORBIDDEN`, 0 calls |
| admin without MFA + partner returns 503 | `MFA_REQUIRED`, 0 calls |
| invalid input + no permission | `VALIDATION`, 0 calls |
| `load` returns `NOT_FOUND` + integration off | `NOT_FOUND`, 0 calls |
| rate limit hit + everything else valid | `RATE_LIMITED`, 0 calls |

**Web** (OV-5, a decision that spec uitgaande-client OV-5 left to this spec): `shouldRetry` in `src/core/web/lib/query.ts`
does not retry an `ApiError` with code `UPSTREAM_INVALID`, `UPSTREAM_UNAVAILABLE` or `UPSTREAM_TIMEOUT`; the client
already retries within its budget. Other 5xx and network errors stay as now.

## Integration

n/a — no external service of its own: the step is the generic shape with which a route calls an integration; the service itself is in the registry per app (spec koppelingsregister).

## Copy the shape of

- `src/core/api/http/create-app.ts` — `routeHandler`: session, raw input, `guardWithUser`, `createRouteEffects`, `timeDatabase`.
- `src/core/api/integrations/client.ts` — `call` with a `SwitchReading` and the log line `DISABLED`.
- `test/outbound/route-guard.int.test.ts` — real `createApp` and `withUser` with `startFakePartner` and counter 0.
- `test/api/rate-limit.int.test.ts` — lower `rateLimits` in `createApp` and the count per request.

## Reuse and UX

n/a — no screen; the texts of the `UPSTREAM_*` codes exist (spec uitgaande-client), `AsyncView` and `Notice` show them.

## Acceptance criteria

Against the fake partner (`startFakePartner`, R-EXC-07) with real `createApp`, `withUser` and database; "0 calls" =
counter 0. Test routes use a test permission for `admin` only and a test integration in the registry that is switched
on, unless stated otherwise.

- **partnerstap/AC-1** — Given a user with role `user`, or without a role, then 403 `FORBIDDEN` and 0 calls; `load` and
  the handler are not called. Test: `test/integrations/partner-step.int.test.ts`
- **partnerstap/AC-2** — Given an admin without MFA, then 403 `MFA_REQUIRED` and 0 calls; the same admin with MFA gets
  200 after exactly 1 call. Test: `test/integrations/partner-step.int.test.ts`
- **partnerstap/AC-3** — Every row of the table "Concurrent situations" gives the stated outcome with 0 calls. Test: `test/integrations/partner-step.int.test.ts`
- **partnerstap/AC-4** — Given a partner with `delayMs` 2000 and a client with `timeoutMs` 300 and `maxAttempts` 1,
  then at the moment the fake partner receives the request the test measures `pool.totalCount - pool.idleCount === 0`
  for the app's pool; the response is 504 with exactly `{ code: 'UPSTREAM_TIMEOUT', requestId }` and the handler does
  not run. Test: `test/integrations/partner-step.int.test.ts`
- **partnerstap/AC-5** — Given a route with a partner step and a contract without `rateLimit` (a `POST`, so
  `schrijven`), with `rateLimit: 'lezen'` or `'schrijven'`, then `createApp` throws at startup with a message that names
  the path and `rateLimit: 'duur'`; with `'duur'` it starts. An `integration` that is not in the registry, or no
  `integrations`, also gives a startup error. Test: `src/core/api/http/partner-route.test.ts`
- **partnerstap/AC-6** — Given the integration off, then 503 `UPSTREAM_UNAVAILABLE` with exactly `{ code, requestId }`,
  0 calls, one log line `DISABLED` and the handler does not run. Test: `test/integrations/partner-step.int.test.ts`
- **partnerstap/AC-7** — Given `rateLimits.duur` 2, then the first two requests succeed (so one count per request, not
  two) and the third gives 429 `RATE_LIMITED` with `Retry-After`; the partner counts 2. Test: `test/integrations/partner-step.int.test.ts`
- **partnerstap/AC-8** — Given a successful call, then `load` reads its own row in `public.user_roles` with the `tx` and
  returns the role as ID, the fake partner sees that value in the path, `requestId` in `call` equals the header
  `X-Request-Id`, and the handler with `ctx.partner` writes a row in `app.audit_log` through `ctx.audit` that exists
  after the response (no migration needed). If the handler calls the client itself, then 500 `INTERNAL_ERROR`, no audit
  row, and the partner counts 1. Test: `test/integrations/partner-step.int.test.ts`
- **partnerstap/AC-9** — Given a partner that returns 503, or a 200 that does not fit the schema with `partner-geheim` in
  the body, then 503 `UPSTREAM_UNAVAILABLE` or 502 `UPSTREAM_INVALID` respectively, with exactly `{ code, requestId }`,
  without `partner-geheim`, and the handler does not run. If `call` throws a plain `Error`, then 500 `INTERNAL_ERROR`. Test: `test/integrations/partner-step.int.test.ts`
- **partnerstap/AC-10** — Given a `load` that writes a row in `app.audit_log` through `createAuditFn(tx, …)`, then 500
  `INTERNAL_ERROR`, no audit row with the request's `requestId` and 0 calls (first transaction read-only, OV-2). Test: `test/integrations/partner-step.int.test.ts`
- **partnerstap/AC-11** — Given an admin with MFA whose role is revoked during the partner's delay, then 403
  `FORBIDDEN` from the second transaction, the handler does not run and the partner counts 1 (OV-3). Test: `test/integrations/partner-step.int.test.ts`
- **partnerstap/AC-12** — Given a spy on `withUser`, then a route with a partner step calls it exactly 2 times and a
  route without a step exactly 1 time, and a spy on `getSession` counts 2 and 1 respectively; the existing route tests
  stay green. Test: `test/integrations/partner-step.int.test.ts`
- **partnerstap/AC-13** — `shouldRetry(0, new ApiError(code, status))` is `false` for `UPSTREAM_INVALID` 502,
  `UPSTREAM_UNAVAILABLE` 503 and `UPSTREAM_TIMEOUT` 504, and stays `true` for `INTERNAL_ERROR` 500 and a network error
  (OV-5). Test: `src/core/web/lib/query.test.ts`
- **partnerstap/AC-14** — Given an admin with MFA whose account is deactivated during the partner's delay (`delayMs`),
  then 401 `UNAUTHENTICATED`, the handler does not run, there is no audit row from the handler and the partner counts 1
  (MUST-1). The same for an account that is blocked in that time. Test: `test/integrations/partner-step.int.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| `call` makes several calls and takes longer than the reading is valid | the next call refuses (spec koppelingsregister) | `INTERNAL_ERROR` |
| `call` catches an `UPSTREAM_*` and returns its own outcome (e.g. an empty list) | allowed; the handler gets that outcome | — |
| integration switched off during the call | the running call goes on with its reading (spec koppelingsregister, OV-3) | — |
| `load` throws its own `AppError` | out unchanged, before any call | that code |
| handler fails after a successful call | rollback of the second transaction; the read call has already been made (direction `read`, no side effect) | that code |
| session expires, is logged out or `session_version` rises during the call | the second `getSession` returns `null`, no second transaction | `UNAUTHENTICATED` |

## Also affects

- **Lane: feature.** No critical path: not `src/core/api/db/**`, `src/core/api/auth/**`, `db/`, `scripts/`,
  `package.json` or another path from `KRITIEK` or `altijdVragen`; no migration and no changed pgTAP test. `AGENTS.md`
  and `.claude/rules/api.md` are fixed instruction paths and are allowed in the feature lane (`VASTE_INSTRUCTIES` in
  `scripts/kit/lane.mjs`). Spec and build go together in one PR (ADR 0062). Checked with `laneVan` on all paths below:
  `feature`.
- Code, new: `src/core/api/route/partner.ts`, `src/core/api/http/partner-route.ts`. Changed: `src/core/api/route/kit.ts`,
  `src/core/api/http/create-app.ts` (choice per route, startup checks, comment on `integrations`), `src/api/kit.ts`,
  `src/core/web/lib/query.ts`.
- Tests, new: `src/core/api/http/partner-route.test.ts` (startup, AC-5), `test/integrations/partner-step.int.test.ts`
  (AC-1 to AC-4, AC-6 to AC-12, AC-14). `src/core/web/lib/query.test.ts` gets a new test (AC-13); the existing
  expectations stay (R-TEST-02).
- Checks: `pnpm test:db`, `pnpm test:unit`, `pnpm lint` (`rails/netwerk-api` stays unchanged: the step uses the client).
  Not touched: `check:migrations`, `check:secdef`, policies, `check:snapshot`, `test/security/resources.ts` and
  permission tests per forbidden role (no new route or permission in the template; the test permission lives only in the
  test).
- `docs/framework.md`, proposal (main session; `voorReview`, not critical; the owner merge is the approval), partly from
  the "Rulebook requirements" of ST-15 (R-DOC-10):
  - R-WORK-09: "Route alleen via `defineRoute({ method, path, input, output, permission, handler })`" becomes "Route alleen via
    `defineRoute({ method, path, input, output, permission, handler })` of `definePartnerRoute`"; the rest stays.
  - R-EXC-02: "Route via `defineRoute` en met login" becomes "Route via `defineRoute` of `definePartnerRoute` en met login"; the rest stays.
  - R-SEC-03: "Rate limit op elke `defineRoute`-route" becomes "Rate limit op elke `defineRoute`- en `definePartnerRoute`-route", and
    after "…nooit eigen getal per route)" comes "; een route met partnerstap (`definePartnerRoute`): `rateLimit: 'duur'`, anders
    weigert `createApp` bij opstart (0077)".
  - R-CODE-12: at the end comes "; in een route alleen via de partnerstap (`definePartnerRoute`): rate limit, rol, permissie en MFA
    vóór de aanroep, bestaan en eigenaar van een resource uit de input in `load`, `FORBIDDEN`, `MFA_REQUIRED` en `NOT_FOUND`
    vóór elke `UPSTREAM_*`-fout, de aanroep zonder transactie, daarna de sessie opnieuw (0077)".
  - R-CODE-03: "Parse op elke grens met zod via `defineRoute()`" becomes "Parse op elke grens met zod via `defineRoute()` of
    `definePartnerRoute()`"; the rest stays.
- Literal copies (R-DOC-03, `test/rails/reading-budget-instructions.test.ts` AC-8; main session): `.claude/rules/api.md` gets
  the same new text for R-WORK-09, R-CODE-03 and R-SEC-03 (R-EXC-02 and R-CODE-12 are not in it). In the prose of
  `.claude/rules/api.md`, "alleen routes uit `defineRoute`" becomes "alleen routes uit `defineRoute` of
  `definePartnerRoute`", and "`createRouteKit`/`defineRoute` in `src/core/api/route`" becomes
  "`createRouteKit`/`defineRoute`/`definePartnerRoute` in `src/core/api/route`".
- Message in `createApp` (`src/core/api/http/create-app.ts`, the check with `isRouteDef`): "createApp: alleen routes uit
  defineRoute (ADR 0040)" becomes "createApp: alleen routes uit defineRoute of definePartnerRoute (ADR 0040)" (since
  phase 6 of the English conversion: "createApp: only routes from defineRoute or definePartnerRoute (ADR 0040)").
- `AGENTS.md`, section API (main session): "Route alleen via `defineRoute({ method, path, input, output, permission, handler })`"
  becomes "Route alleen via `defineRoute({ method, path, input, output, permission, handler })` of `definePartnerRoute`"; the
  rest stays (budget: now 8252 of 9216 bytes, this adds about 25 bytes).
- `docs/roadmap.md` ST-15: "Gebouwd:" gets "partnerstap (spec partnerstap)"; the error order of the partner step and
  `rateLimit: 'duur'` leave "Rulebook requirements"; do not tick it off.
- `docs/golden-path.md`, "Path parameters and error order": one sentence saying that a partner step follows the order of this
  spec, with `src/core/api/http/partner-route.ts` as the source, and that existence and ownership of a resource from the
  input are checked in `load`, so before the call.
- **Built specs**: no text has to change along. `uitgaande-client` (OV-5 leaves the web retry to this spec; the line on
  `requestId` holds) and `koppelingsregister` (option `integrations` "voor de partnerstap") stay true. Nice but not
  needed: in `uitgaande-client` OV-5 a reference to this spec; it cannot go along now (lesson #532) and is no untruth.

## Out of scope

Writing to the partner (outbox, M4: never through the partner step); a token per user through a `client` function (M6:
`load` is the place, this spec does not build it); fixed shape and contract test (M3); the skill and facts (M8). The
combination with the pre-step `prepare` of file storage: it is not built yet; building it makes `createApp` refuse a
route with both. Aborting the call when the user aborts the request.

Follow-up tasks (critical or later, not in this PR):
- `scripts/kit/diff-guard.mjs` (`routeAanroepen`) searches only for `defineRoute(` and so does not see a
  `definePartnerRoute(`. The script is critical (`KRITIEK` in `scripts/kit/lane.mjs`), so this becomes its own task with
  a decision PR.
- For M8: `test/security/checks.ts` needs a fake partner or a switch for a partner route (switched off gives
  `UPSTREAM_UNAVAILABLE` without a call), otherwise the security suite cannot run through such a route. Only needed once
  an app has a partner route; the template has none.

## Test plan

- **Unit** (`src/core/api/http/partner-route.test.ts`): startup checks (AC-5); `query.test.ts` (AC-13).
- **Integration** (`test/integrations/partner-step.int.test.ts`, `pnpm test:db`), one setup for all ACs there:
  - `createPool(required('DATABASE_URL'))` with the real `createWithUser` from `src/core/api/db/testing.ts`, and
    `createApp` with its own `AuthGateway` (shape `gatewayFor` in `test/outbound/route-guard.int.test.ts`) and a registry
    with one test integration. Not `beginTestDb`: it holds a connection itself (AC-4) and ignores `readOnly`
    (`src/core/api/db/test-transaction.ts`), so AC-10 needs the real `withUser`. That applies to AC-4, AC-10, AC-11 and
    AC-14; the other ACs use the same setup.
  - Users and roles committed through the migrator pool (`MIGRATOR_DATABASE_URL`, `app.assign_role`), and per run a
    unique switch name `partner-${randomUUID().slice(0, 8)}`, switched on or off with `app.set_integration_enabled` and
    cleaned up in `afterAll` together with users, roles and audit rows, like `test/integrations/race.int.test.ts`.
  - AC-4, AC-11 and AC-14: poll `partner.requests.length` until 1, then measure (AC-4) or revoke the role (AC-11) or
    deactivate the account with `app.set_account_deactivated` or block it with `app.set_account_blocked` respectively,
    by a second admin with MFA through `withUser` (shape `test/api/account-lifecycle.int.test.ts`) (AC-14), then await
    the response.
  - AC-14: the test's `AuthGateway` reads the row in `"user"` on every `getSession` and returns `null` for
    `deactivated_at` or `blocked_at`, like the real gateway (`test/api/account-lifecycle.int.test.ts` already proves that
    translation). The test proves that the kit asks `getSession` again and treats `null` as `UNAUTHENTICATED`.
  - `startFakePartner` with a counter; spies on `withUser` and `getSession` (AC-12); capture the client's log writer (AC-6).

## Open questions

- **OV-1** — Shape: a separate `definePartnerRoute(contract, partner, handler)` or an option on `defineRoute`?
  Recommendation: separate. `defineRoute` and every existing route stay the same, the type of `ctx.partner` follows from
  `call` (left-to-right inference), and it stays at 3 parameters.
- **OV-2** — First transaction always read-only? Recommendation: yes; the step reads only what the call needs (0077
  point 7), writing belongs in the handler after the call. Refreshing a token (M6) is itself a partner call and does not
  fall under it.
- **OV-3 ✅ decided** (spec review, MUST-1 option a) — Before the second transaction the kit requests the session again
  (`auth.getSession`); no session or a different user gives `UNAUTHENTICATED`. After that the second transaction checks
  role and permission again. Reason: `withUser` reads only `user_roles`, and deactivating or blocking leaves the role in
  place; without the second session check an account that was deactivated during the call (up to 20 s) reaches the
  handler. Costs one extra session read, only for partner routes.
- **OV-4** — Should the kit stop by itself when switched off, before `call`? Recommendation: no;
  `IntegrationClient.call` already refuses without a call and writes the log line `DISABLED` (one source), and the app
  can handle an outage itself (edge case). `call` can reach the partner only through that client (`rails/netwerk-api`).
- **OV-5** — Does the web client retry an `UPSTREAM_*` error (uitgaande-client OV-5: up to 3 requests × 3 attempts = 9
  calls)? Recommendation: no; the server already retries within its budget and every retry costs a `duur` count (10 per
  minute).
- **OV-6** — One integration per partner step? Recommendation: yes; `integration` is one name and `reading` one reading.
  Two partners in one request needs a new spec.
