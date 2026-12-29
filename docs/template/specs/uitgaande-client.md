---
status: approved # #515
namespace: uitgaande-client
---

# Outbound client and error codes for partners

Do not omit a heading; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

## Goal

Core provides one outbound client in `src/core/api/outbound/` and the error codes `UPSTREAM_INVALID`, `UPSTREAM_UNAVAILABLE` and
`UPSTREAM_TIMEOUT` (ADR 0077 points 2, 3 and 10; the first two work steps of ST-15). They go together in one PR, because the client
cannot throw anything without the codes.

## Roles and who sees what

On a partner error a user sees only the text of the `UPSTREAM_*` code. The app creates one client per integration, via the registry (`integrations.client`, spec [koppelingsregister](koppelingsregister.md)), and may set limits
lower, never higher. The partner sees method, URL, body, the fixed `headers` of the app, the headers that
the client sets (`Accept`, `Content-Type`, `Idempotency-Key`) and the default headers of `fetch` (`User-Agent`, `Accept-Encoding`).

## Data changes (with grants)

n/a — no migration, table or function.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|
| — | no new route | — | new: `UPSTREAM_INVALID` 502, `UPSTREAM_UNAVAILABLE` 503, `UPSTREAM_TIMEOUT` 504 |

**API** (`src/core/api/outbound/index.ts`; no `any`, ≤ 3 parameters per function):

```ts
createOutboundClient(config: {
  name: string; // /^[a-z][a-z0-9-]*$/, in de log
  baseUrl: string; // uit app-env: origin plus optioneel padprefix, geen query, hash of userinfo
  hosts: readonly string[]; // exacte hostnamen, letterlijk in code
  appEnv: Env['appEnv']; // env().appEnv uit de compositie-root (besloten)
  headers?: Readonly<Record<string, string>>; // vast, bijv. Authorization; nooit gelogd
  timeoutMs?: number; budgetMs?: number; maxAttempts?: number; maxResponseBytes?: number;
  log?: OutboundLog; // standaard één JSON-regel op stdout
}): OutboundClient;

client.call<S extends z.ZodType, const E extends number = never>(request: {
  requestId: string; method: 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string; // sjabloon, bijv. '/items/:id'
  params?: Readonly<Record<string, string | number>>;
  query?: Readonly<Record<string, string | number | boolean>>;
  body?: unknown; // alleen POST, PUT, PATCH; als JSON
  schema: S; idempotencyKey?: string; expect?: readonly E[];
}): Promise<{ ok: true; status: number; data: z.output<S> } | { ok: false; status: E }>; // tweede vorm alleen bij expect

guardWithUser(withUser: WithUser): WithUser; // work-callback onder de markering
```

**Translation.** An `UPSTREAM_*` is an `AppError` without `cause`, text, status or body of the partner.

| Outcome of the last attempt | Retried | Outcome |
|---|---|---|
| 2xx and `schema.safeParse` succeeds (204 or empty body: schema gets `undefined`) | — | `ok: true` |
| 2xx with invalid JSON, schema error or too large; 3xx (never followed); other 4xx | no | `UPSTREAM_INVALID` |
| status in `expect` (only 400–499 except 429) | no | `ok: false` |
| 429, 502, 503, 504, network error | yes | `UPSTREAM_UNAVAILABLE` |
| other 5xx | no | `UPSTREAM_UNAVAILABLE` |
| attempt aborted on its own signal | yes | `UPSTREAM_TIMEOUT` |

A body the client does not read (`expect`, 3xx, retried 429 or 5xx, too large `Content-Length`) it closes with
`response.body?.cancel()`.

**Retry** only on `GET`, `HEAD` or with `idempotencyKey` (header `Idempotency-Key`, the same on every attempt; 1 to
`MAX_ID_LENGTH` visible ASCII characters). Wait: random between 0 and `min(OUTBOUND_BACKOFF_MAX_MS, OUTBOUND_BACKOFF_BASE_MS ×
2^(n−1))`, or exactly `Retry-After` (whole seconds, or HTTP date rounded up to seconds; invalid counts as absent). If the
wait plus a minimal attempt (`min(timeoutMs, 250 ms)`) does not fit in the remaining budget, the client stops with the outcome of the
last attempt, without waiting. Every attempt gets `AbortSignal.timeout(min(timeoutMs, restbudget))`, also for the body;
`redirect: 'manual'`.

**URL.** String `baseUrl` (without trailing `/`) plus template, then `new URL`; never `new URL(path, base)`. The template contains only
`[A-Za-z0-9\-._~/:]`, starts with `/`, without a `//` or `..` segment. Parameters through `encodeURIComponent`, query through
`URLSearchParams`. Then the origins must be equal and the path must start with the path prefix of `baseUrl`
on a segment boundary.

**Error classes** (plain `Error`, so `INTERNAL_ERROR` in a route; the message never names a parameter value, query or header):
`OutboundConfigError` at startup, `OutboundUsageError` on a wrong call, `OutboundForbiddenError` under the marker. The
last two go without a network call.

- **Startup** (`OutboundConfigError`): `name` invalid; `hosts` empty, with scheme, port or `*`; host of `baseUrl` not in `hosts`
  (both normalized with `new URL('https://' + h).hostname`); `http:`, an IP literal or `localhost` outside `local` and `test`;
  in `headers` one of `Idempotency-Key`, `Content-Type`, `Content-Length`, `Host` or a hop-by-hop header (RFC 9110
  §7.6.1, plus `Transfer-Encoding` and `Proxy-*`), or `X-HTTP-Method-Override`, `X-HTTP-Method` or `X-Method-Override`, for
  every client: a partner may read the request as that other method, past "Direction" in spec
  [koppelingsregister](koppelingsregister.md) (OV-6 below); names as they are sent, in any casing and with `_` read as `-`; a limit < 1 or above
  the hard limit; `timeoutMs > budgetMs`.
- **Call** (`OutboundUsageError`): template outside the rules above (also `?` or `#`); `:naam` and `params` do not match exactly;
  parameter empty, `.` or `..`; body on `GET`, `HEAD`, `DELETE`; `expect` outside 400–499 or with 429; invalid key; URL check fails.

**Marker.** An `AsyncLocalStorage` (`node:async_hooks`). `routeHandler` in `createApp` sets the marker itself around the
withUser callback, without the app having to do anything: every route is covered, even if an app forgets `guardWithUser`. For
`withUser` outside a route (the login policy, later app code) `guardWithUser` wraps the work callback in it; `src/api/server.ts` applies
it once. No startup check for a marked `withUser`: it would affect every existing test with its own `withUser`,
while the routes are already covered unconditionally; the lint rule of ST-15 closes the rest. `createRouteEffects` (`src/core/api/http/route-effects.ts`)
sets the marker around the `afterCommit` effects (OV-3) and runs `afterRollback` cleanup with `exit` outside the marker, even when it
is registered from the handler. `src/core/api/db` does not change: that is a critical path (R-WORK-05).

**Log**, one line per attempt, like `src/core/api/obs/request-log.ts`: `time`, `requestId`, `outbound` (the `name`), `method`, `path`
(the template), `status` (`null` without a response), `durationMs`, `attempt` (from 1; 0 at `outcome: 'DISABLED'`, the switch is off and there was no attempt), `outcome` (`OK`, `EXPECTED` or the
`UPSTREAM_*` code) and `retry` (boolean: another attempt follows). Never headers, body, query or secrets. The `requestId` comes along per
call; the partner step (ADR 0077 point 7) passes on `c.get('requestId')`. A throwing log writer does not stop the call.

**Limits** in `src/core/shared/limits.ts`, default and hard: `OUTBOUND_TIMEOUT_MS` 3 000 and `OUTBOUND_TIMEOUT_MAX_MS` 10 000;
`OUTBOUND_BUDGET_MS` 8 000 and `OUTBOUND_BUDGET_MAX_MS` 20 000; `OUTBOUND_MAX_ATTEMPTS` 3 and `OUTBOUND_MAX_ATTEMPTS_MAX` 5;
`OUTBOUND_BACKOFF_BASE_MS` 200, `OUTBOUND_BACKOFF_MAX_MS` 2 000; `OUTBOUND_MAX_RESPONSE_BYTES` 1 048 576, counted in decoded
bytes. A `Content-Length` above the limit without `Content-Encoding` is not read; otherwise reading stops at the limit. A
response without a body (HEAD, 204) does not count the `Content-Length`.

**Error codes:** `coreErrorCodes` (`src/core/shared/errors.ts`), `ErrorStatus` and `STATUS` (`src/core/api/errors.ts`), texts in
`src/core/web/copy/errors.ts`. An unknown app code stays 409, an unregistered code `INTERNAL_ERROR`.

## Integration

n/a — this spec builds the generic mechanism for outbound calls, not an integration with a specific
external service; every integration that uses the client gets this section in its own spec (spec
[koppelingsregister](koppelingsregister.md)). Tested against a local fake partner.

## Copy the shape of

- `src/core/api/obs/request-log.ts` — log type and default writer.
- `src/core/shared/limits.ts` — limit with `invalidRateLimits`.
- `src/core/api/db/testing.ts` — test helper for tests only.

## Reuse and UX

No new screen: `AsyncView` and `Notice` show the text; only the "error" state may be added; focus and keyboard unchanged. Texts
in `coreErrorTexts`, verbatim:

| Code | Text |
|---|---|
| `UPSTREAM_INVALID` | "Een externe dienst gaf een onverwacht antwoord. Probeer het later opnieuw." |
| `UPSTREAM_UNAVAILABLE` | "Een externe dienst is nu niet bereikbaar. Probeer het later opnieuw." |
| `UPSTREAM_TIMEOUT` | "Een externe dienst reageerde niet op tijd. Probeer het later opnieuw." |

## Acceptance criteria

Against the fake partner; "no call" means that its counter stays 0.

- **uitgaande-client/AC-1** — Given a GET with `timeoutMs` 300, `maxAttempts` 1 and 2 s delay, then `UPSTREAM_TIMEOUT` after at
  least 300 and within 1000 ms, after 1 call. Test: `test/outbound/timing.int.test.ts`
- **uitgaande-client/AC-2** — Given a 503 every time with `delayMs` 900, `timeoutMs` 1000, `budgetMs` 1500 and `maxAttempts` 3, then at most 2
  calls, done within 1800 ms, with `UPSTREAM_TIMEOUT` (the second attempt gets at most 600 ms and aborts on its signal).
  Test: `test/outbound/timing.int.test.ts`
- **uitgaande-client/AC-3** — Given a POST without a key, then 1 call on a 503 and on a dropped connection, both
  `UPSTREAM_UNAVAILABLE`. Test: `src/core/api/outbound/index.test.ts`
- **uitgaande-client/AC-4** — Given a POST with a key, first 503 (and separately: first a timeout) and then 201, then it succeeds after 2
  calls with the same `Idempotency-Key`. Test: `src/core/api/outbound/index.test.ts`
- **uitgaande-client/AC-5** — Given a GET, first 429 with `Retry-After: 1`, then 200, then it succeeds and the second call starts at
  least 1000 ms after the first response; with an HTTP date 2 s ahead also at least 1000 ms; with `Retry-After: soon` the backoff applies.
  Test: `test/outbound/timing.int.test.ts`
- **uitgaande-client/AC-6** — Given 429 with `Retry-After: 30` and budget 8 s, then `UPSTREAM_UNAVAILABLE` within 500 ms after 1 call,
  and a spy on `cancel` of the body sees one call (unit assertion). Test: `src/core/api/outbound/index.test.ts`
- **uitgaande-client/AC-7** — Given a GET with 400, 404 or 500, then 1 call; always 503 with `maxAttempts` 3, then 3 and a spy
  on `cancel` sees every unread body aborted; first a dropped connection and then 200, then it succeeds after 2.
  Test: `src/core/api/outbound/index.test.ts`
- **uitgaande-client/AC-8** — Startup errors: given a host outside `hosts`; `hosts` with `*`, port or scheme; an invalid `name`;
  `Host` or `Idempotency-Key` in `headers`; `http:`, `127.0.0.1` or `localhost` with `appEnv` `staging` or `production`; a limit above
  the hard limit, 0, or `timeoutMs > budgetMs`; then an `OutboundConfigError`. With `local` or `test`, `http:` and `127.0.0.1` are allowed.
  Test: `src/core/api/outbound/config.test.ts`
- **uitgaande-client/AC-9** — Given a 302 to a second fake partner, then `UPSTREAM_INVALID`; the first counts 1, the second 0. Test: `src/core/api/outbound/index.test.ts`
- **uitgaande-client/AC-10** — Given parameter `a/b?c`, then the fake partner sees `/items/a%2Fb%3Fc`. Given `..`, a template with
  `?`, `#`, `//` or a full URL, a missing or extra parameter, a body on GET or a key with a space, then an
  `OutboundUsageError` without a call, whose message does not contain the parameter value.
  Test: `src/core/api/outbound/usage.test.ts`
- **uitgaande-client/AC-11** — Given a 200 that does not match the schema or is not JSON, then `UPSTREAM_INVALID`; a 204 or empty
  200 gives the schema `undefined`. A route of `createApp` that returns that error responds 502 with exactly `{ code, requestId }`,
  without `partner-secret` from the partner body. Test: `src/core/api/outbound/index.test.ts`
- **uitgaande-client/AC-12** — Given a 404 without `expect`, then `UPSTREAM_INVALID`; with `expect: [404]` `{ ok: false, status: 404 }`
  and a spy on `cancel` sees the body aborted; with `expect: [429]` or `[500]` an `OutboundUsageError` without a call.
  Test: `src/core/api/outbound/index.test.ts`
- **uitgaande-client/AC-13** — Given a response above `maxResponseBytes`, with and without `Content-Length`, then `UPSTREAM_INVALID`. Test: `src/core/api/outbound/index.test.ts`
- **uitgaande-client/AC-14** — Given query `token=q-secret`, header `Authorization: Bearer h-secret`, a body with `b-secret` and parameter
  `p-secret`, then every log line has exactly the fields from this spec, `path` `/items/:id`, and `secret` nowhere; a throwing
  log writer lets the call succeed. Test: `src/core/api/outbound/log.test.ts`
- **uitgaande-client/AC-15** — Given a real `withUser` without `guardWithUser`: a route of `createApp` whose handler
  or an `afterCommit` effect calls the client returns 500 `INTERNAL_ERROR`, and a `void client.call()` in a handler gives a
  rejected promise with `OutboundForbiddenError`. With `guardWithUser` a `withUser` outside a route also gives that rejected promise.
  No call in each case. An `afterRollback` cleanup and the same client outside `withUser` succeed.
  Test: `test/outbound/route-guard.int.test.ts`
- **uitgaande-client/AC-16** — `statusFor` returns 502, 503 and 504 according to the table, `coreErrorTexts` the texts above;
  `statusFor('LAST_ADMIN')` stays 409. Test: `src/core/api/errors.test.ts`
- **uitgaande-client/AC-17** — Given `X-HTTP-Method-Override`, `X-HTTP-Method` or `X-Method-Override` in `headers`, each as written here,
  in lower case, in upper case and with `_` for `-`, then an `OutboundConfigError` whose message does not contain the value of the header.
  Test: `src/core/api/outbound/config.test.ts`
- **uitgaande-client/AC-18** — Given an ordinary header in `headers` (`X-Api-Version`, `X-Payment-Method`, `X_Api_Version`), then
  `createOutboundClient` makes a client. Test: `src/core/api/outbound/config.test.ts`
- **uitgaande-client/AC-19** — Given `Content_Type` or `Proxy_Authorization` in `headers`, then an `OutboundConfigError`.
  Test: `src/core/api/outbound/config.test.ts`
- **uitgaande-client/AC-20** — Given `headers` that is not a plain object (a `Headers` or a list of pairs, through `unsafeCast`) and holds
  `Host` or `X-HTTP-Method-Override`, then an `OutboundConfigError`. Test: `src/core/api/outbound/config.test.ts`

## Edge cases

| Situation | Behavior | Error code |
|---|---|---|
| Partner itself returns 504 | partner status, no own timeout | `UPSTREAM_UNAVAILABLE` |
| `Retry-After` in the past | wait 0 | — |

## Also affects

- New: `src/core/api/outbound/` with `testing.ts`. Changed: `src/core/shared/errors.ts`, `src/core/api/errors.ts`,
  `src/core/web/copy/errors.ts`, `src/core/shared/limits.ts`, `src/core/api/http/route-effects.ts`, `src/core/api/http/create-app.ts` (marker around the withUser callback), `src/api/server.ts`
  (`guardWithUser`). Tests on the code list or statuses (`src/core/api/errors.test.ts`) change along; reason: this spec.
- **Fake partner** `startFakePartner(routes)`: `node:http` on `127.0.0.1`, port 0; per `'METHODE /pad'` one response or a sequence
  (the last one repeats) with `status`, `headers`, `json` or raw `body`, `delayMs`, `bodyDelayMs` and `destroy`; `calls(key)`, `requests` (method,
  path with query, headers, body, arrival time `at`) and `close()`. `.dependency-cruiser.mjs`: `testing-alleen-in-tests` also covers this file (main session).
- `docs/framework.md`, proposal (the owner merge of the PR is the approval):
  - §3 Exceptions: "**R-EXC-07** An integration test may use a local fake partner (`startFakePartner` from
    `src/core/api/outbound/testing.ts`: real HTTP server in the test, recorded responses); own code and database stay real.
    Each integration also gets one manual run against the partner's test environment, with command and outcome in the PR (0077)"
  - §4 R-TEST-01: after "never mocked" comes "(exception R-EXC-07)".
  - §4: "**R-CODE-12** Network to an external service from `src/api` and `src/core/api` only via `src/core/api/outbound`
    (except `src/core/api/mail/smtp.ts`, a storage adapter that an ADR allows and `deploy/<host>/`); the client refuses a call in the `withUser` of a route or via `guardWithUser`, and in `afterCommit` (0077)"
  - §6: "**R-SEC-10** Partner errors go outside only as `UPSTREAM_INVALID` (502), `UPSTREAM_UNAVAILABLE` (503) or
    `UPSTREAM_TIMEOUT` (504); never text, status or body of the partner in the response; in the log only the HTTP status, never
    text or body (0077)"
- `docs/golden-path.md`, "Transaction boundary in the spec": one sentence that the client refuses in the `withUser` of a route or via `guardWithUser`, and in `afterCommit`.
- `docs/roadmap.md` ST-15: do not tick off; from "Rulebook requirements" go error codes, fake partner and the ban for `withUser`
  and `afterCommit` (R-DOC-10); the lint rules against network outside the client and `withJob` stay.
- ST-03: the runner wraps `withJob` the same way and passes its run ID as `requestId`.
- AC-17 to AC-20 change `src/core/api/outbound/config.ts` (list and its comment) and add a changelog fragment.
- Not affected: `check:migrations`, `check:secdef`, policies, `test/security/resources.ts`, permission tests.

## Out of scope

The later work steps of ST-15 (ADR 0077 point 10): registry and switch, `secret()`, lint rules, partner step, fixed shape with
contract test, tokens per user. Also later: an allowed SDK gets the client's `fetch`. Not planned: streaming or
binary responses, outbound proxy, circuit breaker.

## Test plan

- **Unit** (`src/core/api/outbound/*.test.ts`, fake partner): the ACs without wait time, the spies on `cancel`, the
  `Retry-After` parser and the jitter; AC-16 in `src/core/api/errors.test.ts`.
- **Integration** (`*.int.test.ts`, `pnpm test:db`): the ACs with real wait times, AC-15 with real `createApp` and `withUser`, and the
  route part of AC-11.

## Open questions

- **OV-2 ✅ decided** — Other 4xx than 429: `UPSTREAM_INVALID`, status only in the log; an app catches an expected status with
  `expect` and turns it into its own outcome (e.g. 404 → `NOT_FOUND`), without the partner's body.
- **OV-3 ✅ decided** — Mark `afterCommit` too: yes; ADR 0077 point 3 forbids it, the marker makes it impossible (R-PRIN-01).
- **OV-4 ✅ decided** — Limits as above; `appEnv` as config, not `env()` in the client.
- **OV-5 ✅ decided** — `shouldRetry` retries a 5xx on a query up to 2 times, so up to 9 partner calls: do not change now;
  the spec of the partner step decides, with `rateLimit: 'duur'`.
- **OV-6** — Refuse the headers of AC-17 for every client, or only without `write`? Recommendation: every client, one rule in one place;
  nothing that exists uses them. Cost: a partner that takes a long query only as a `POST` with `X-HTTP-Method-Override: GET` does not
  fit; the client then does not start, which is visible. Decided with the landing of the PR of AC-17 to AC-20.
