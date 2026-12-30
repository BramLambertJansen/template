# 0077 — External integrations via one fixed pattern with ports

Status: accepted

Revised: 2026-11-12 (#696): by ADR 0089 point 6, in point 8 "app ADR (`0100`+)" becomes an app ADR in `docs/adr/` of the app; the number range lapses
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Supplements [0060](0060-bestandsopslag-als-poort.md) point 7 with a second kind of pre-step, the partner step; the pre-step for
storage, spec [bestandsopslag](../specs/bestandsopslag.md) and R-STOR-03 do not change. Threshold: A1 (new contract between
core and app: registry, outgoing client, error codes with status 502, 503 and 504) and A3 (a machine route without sign-in as
an exception in `docs/framework.md` §3; a fake partner in integration tests as an exception to R-TEST-01). Trigger: request from the owner on 3 and 4 November 2026 (thread "Externe API-koppelingen in het
framework beoordelen").

## Context

An app that calls an external service must now itself devise client, timeout, retries, secrets, webhook verification, token
storage and error translation; an own error code of the app silently becomes 409. Every agent therefore chooses a different
shape. The pre-step from 0060 point 7 was never built and checks the permission only after the call, so a user without the
right can use up costs and quota at the partner.

## Decision

1. **One pattern, six characteristics.** Every integration is classified in the spec on authorisation, direction, rhythm,
   sensitivity, costs and quota, and source of truth. Every value points to one building block; if that is missing, the
   integration is not built. With a shared source of truth the spec records the conflict rule.
2. **Building blocks in core**: registry and switch per integration (off = no call); an outgoing client on the
   built-in `fetch` with mandatory timeout, bounded retries, host allowlist and schema check on every response; core
   error codes `UPSTREAM_UNAVAILABLE` (503), `UPSTREAM_TIMEOUT` (504) and `UPSTREAM_INVALID` (502); a `secret()` schema
   for secrets in env; lint rules that refuse network outside the client; a partner step in the route kit; a fixed shape
   per integration (port, adapter, schemas, contract test); outbox and sync; machine route and inbox; a token vault per
   user; admin screens; and an agent layer.
3. **Never network in a transaction, never via `afterCommit`.** The client refuses a call inside every transaction of
   `withUser` and, after ST-03, `withJob`; the route kit and the runner set a marker for that. Writing to the partner goes
   as a job in its own outbox in the same transaction; the runner executes it idempotently, with the same claim, lease and
   mark cycle as the mail outbox of 0050. The mail outbox stays; merging them is a later decision.
4. **Machine route without sign-in** as one exception in the closed list in §3 (next to R-EXC-02): only under one fixed path
   prefix and only for registered integrations. It falls outside `defineRoute`, sign-in, CSRF and the general `bodyLimit`;
   in their place come a verifier per integration, a time window, its own size limit, a rate limit per IP and an inbox
   that deduplicates on event id. The runner does the processing, not the request. A check fails every route outside
   `defineRoute` that is not in the list of §3. Whether the cron path of ST-03 adopts this shape, ST-03 decides.
5. **Division of administration.** Secrets live in env, checked by `secret()`: outside `local` and `test` no empty, short or
   demo value, and outside `production` no live key according to the pattern that the app ADR of the integration specifies. An admin with MFA turns an integration on or
   off, sees the status and replays a job with a fresh session and an audit row. For that core must be able to register
   its own audit actions; how stays open and falls in the decision PR of the administration. A user connects only their own
   account. There will be no developer role. Managing secrets via the UI requires a separate decision.
6. **Testing.** Integration tests run against a local fake partner (a real HTTP server in the test with recorded
   responses); own code and database stay real. The exception to R-TEST-01 comes in the build PR that delivers the fake
   partner. Every integration also gets one manual run against the partner's test environment, with command and outcome in the PR.
7. **Partner step: permission before the call.** Order: rate limit, role, permission and MFA; in the first `withUser` only
   what the step needs (an external ID, or a token via a `client` function with an actor check) and the state of the
   switch; the call without a transaction; then the second `withUser` with the handler. Error order: `FORBIDDEN`,
   `MFA_REQUIRED` and `NOT_FOUND` go before any `UPSTREAM_*` error; a switched-off integration gives `UPSTREAM_UNAVAILABLE`
   without a call. A route with a partner step uses `rateLimit: 'duur'`.
8. **Vendor-neutral.** Template code, tests, specs and docs name no existing service; only an app ADR
   (`0100`+) names the partner, with scopes, region, processor and retention period.
9. **Agent layer.** A skill `nieuwe-koppeling`, a section "Koppeling" in the spec template and a section `koppelingen`
   in the facts make every agent follow the same pattern.
10. **Build order.** First client, error codes, `secret()` and lint rules; then registry, partner step, fixed shape with
    contract test, and the skill. After the runner (ST-03): outbox and sync, machine route and inbox, token vault,
    administration. Every phase with a migration, database function or role grant gets its own decision PR with a spec.

## Alternatives

- **Every app builds it itself**: no core work, but every integration gets its own shape and its own gaps; that is the trigger.
- **One SDK per partner**: fast, but a dependency per service, without a fixed timeout, error translation or transaction boundary.
- **Secrets in the database**: administration via the UI, but key management, rotation and a new attack path in every app.
- **A separate developer role** for keys and status: an extra role in `can()` and RLS for what env and the admin already cover.
- **Consumer-driven contract testing**: stronger evidence, but requires the partner's cooperation and extra tooling.

## Consequences

- `docs/framework.md` gets the error codes, the network rule, the machine route in §3 and the exception to R-TEST-01, each in
  the build PR that delivers it; the roadmap gets an item of its own.
- The lint rule against network outside the client leaves `src/core/api/mail/smtp.ts`, storage adapters that an ADR allows
  (R-PROV-03) and `deploy/<host>/` out of scope; an allowed SDK gets the client's `fetch`.
- Until the partner step and the fixed shape are built, an app builds no integration; until the runner exists only reading on
  request with an app key.
- A route with a partner step costs an extra short transaction; an outage of the partner holds no database connection.
- Contract tests prove the behaviour against recorded responses, not against the partner itself; the manual run complements that.
