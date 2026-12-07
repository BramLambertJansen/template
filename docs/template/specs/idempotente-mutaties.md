---
status: proposed # voorstel | goedgekeurd | vervallen — architect of hoofdsessie zet de status in het voorstel, de merge door de eigenaar is het besluit (ADR 0046); gebouwd volgt uit de AC-dekking (ADR 0104)
namespace: idempotentie
---

# Idempotent mutations: one building block for money and stock

Elaboration of R-CODE-11 and [ADR 0045](../adr/0045-railwerk.md) point 28, which name the pattern (request UUID, receipt table with
payload hash, advisory lock, tombstone) without core having a building block for it. Trigger: request by the owner
(2026-11-23), app need: an app with balances and sales can now only invent its own solution per route.

Build in two parts, each its own PR:

| Part | Content | Waits for | ACs |
|---|---|---|---|
| **A — receipt table, route kit and client** | migration `app.request_receipts` with two functions, contract option `idempotent`, flow in the route kit, error code, key in the API client, hook `useRequestKey`, coverage test, golden path | spec `goedgekeurd` | AC-1 through AC-14 |
| **B — tombstone** | job that empties the stored response after the retention period, error code `REQUEST_ALREADY_PROCESSED` | A, and the runner of the spec [achtergrondtaken](achtergrondtaken.md) built (ST-03) | AC-15 through AC-17 |

Until part B is built, the stored response stays; the guarantee "at most once" holds from part A.

## Goal

A route that mutates money or stock processes the same deliberate action at most once, also when the response was lost or
two requests arrive at the same time, via one building block in the route kit that every app reuses.

## Roles and who sees what

| Role | Receipt of an own request | Receipt of someone else |
|---|---|---|
| anonymous | nothing (`UNAUTHENTICATED`) | nothing |
| every logged-in role | the stored response, only via a repetition of the same request on the same route, after the same role, permission and MFA check as the first time | nothing: a key applies per actor, the same key from someone else is a separate request |
| `app_definer` | read and write via the two functions | |
| `app_jobs` | only the function of class `job` from part B | |

No screen and no route shows receipts; an admin role does not see them either.

## Data changes (with grants)

**Part A**, one new migration:

- **`app.request_receipts`**:
  - `actor_id text not null references better_auth."user"(id) on delete cascade`;
  - `request_key uuid not null`; primary key `(actor_id, request_key)`;
  - `operation text not null`, CHECK length 1 through 200: method and path template of the contract (`POST /orders/:id/refund`), never the filled-in path;
  - `payload_hash text not null`, CHECK 64 hex characters: SHA-256 over the validated input in a fixed key order;
  - `response jsonb`: the response validated by the output schema; null after the tombstone (part B);
  - `created_at timestamptz not null default now()`.
- RLS enabled and forced. No grant to `app_authenticated`. `select, insert` to `app_definer` with policy
  `request_receipts_definer_all` (`to app_definer`); in part B `update (response)` is added. Never `delete`: a receipt disappears
  only via the cascade of an account deletion.
- **`app.claim_request(p_key uuid, p_operation text, p_payload_hash text)`** → `table (state text, response jsonb)`, class `client`,
  `security definer`, owner `app_definer`, `set search_path = ''`. Reads the actor from `app.current_user_id()` (without an actor
  42501), takes `pg_advisory_xact_lock(<namespace>, hashtext(actor || p_key))` in the two-key form with its own
  namespace constant, and returns `new` (no receipt), `replay` (receipt with equal `operation` and `payload_hash`, with `response`),
  `conflict` (receipt with a different `operation` or `payload_hash`) or, after part B, `processed` (receipt with `response` null).
- **`app.store_receipt(p_key uuid, p_operation text, p_payload_hash text, p_response jsonb)`** → `void`, same class and shape.
  Refuses with 42501 outside a transaction in which `app.claim_request` returned `new` for the same key (the function checks that
  the advisory lock belongs to this transaction) and refuses a `p_response` above `MAX_RECEIPT_RESPONSE_BYTES`.
- Rows in `db/tests/functies.sql`; row in **`app.retention`**: time column `created_at`, retention period null, cleaner `app`, reason
  "sleutel en hash blijven zolang het account bestaat, anders boekt een late herhaling opnieuw; het antwoord wordt na de
  termijn van deel B geleegd".
- The namespace constant sits next to those of other advisory locks; a test proves that they differ from each other.

**Part B**, its own migration: `app.tombstone_receipts(p_limit integer)` of class `job` (`execute` only to `app_jobs`) sets
`response = null` for receipts older than the `app.retention_cutoff`-style period `RECEIPT_RESPONSE_DAYS`, in batches with a fixed
upper bound in the function.

## Routes and error codes

No new route. An existing or new contract gets the option `idempotent: true` (`src/core/shared/contract.ts`, next to
`rateLimit`); `defineContract` refuses the option on `GET`.

| Request on a contract with `idempotent: true` | Outcome |
|---|---|
| without header `Idempotency-Key`, or not a uuid | `VALIDATION`, no call of the handler |
| first time | handler runs; on success receipt and mutation in the same transaction |
| repetition with the same key, route and input | the stored response with the same HTTP status and header `Idempotency-Replayed: true`; the handler does not run |
| the same key with a different route or input | `REQUEST_ID_CONFLICT`, no mutation |
| repetition after the tombstone (part B) | `REQUEST_ALREADY_PROCESSED`, no mutation |

**New error codes**, both in core (`src/core/shared/errors.ts`, text in `src/core/web/copy/errors.ts`):

| Code | HTTP | Part |
|---|---|---|
| `REQUEST_ID_CONFLICT` | 409 | A |
| `REQUEST_ALREADY_PROCESSED` | 409 | B |

**Flow in the route kit** (`src/core/api/route/kit.ts` and the execution in `createApp`), inside the one `withUser()` of the route:

1. session (`UNAUTHENTICATED`), rate limit (`RATE_LIMITED`), input validation with the key from the header (`VALIDATION`);
2. role, permission and MFA (`FORBIDDEN`, `MFA_REQUIRED`): always before the receipt, so that a blocked or demoted user
   also gets nothing back on a repetition;
3. `app.claim_request`: `replay` → the stored response; `conflict` → `REQUEST_ID_CONFLICT`; `processed` →
   `REQUEST_ALREADY_PROCESSED`; `new` → continue;
4. the handler; its response goes through the output schema;
5. `app.store_receipt` with the validated response, then commit.

An error from the handler (also a domain rejection such as insufficient balance) rolls back the transaction: no receipt is
created, and a repetition with the same key is assessed again. On `replay`, `ctx.audit`, `afterCommit` and `afterRollback` do not run:
they belong to the original request. The handler does not see the key; a route has to do nothing except set the option.

**Limits** in `src/core/shared/limits.ts`: `MAX_RECEIPT_RESPONSE_BYTES = 16_384` (hard; a larger response on an idempotent
route is `INTERNAL_ERROR` with rollback) and `RECEIPT_RESPONSE_DAYS` (part B, OV-2).

**Coverage** (R-CODE-11 as a check): a test runs over all contracts of the app and fails when a non-`GET` contract whose
input schema contains `Cents` anywhere lacks `idempotent: true`. Stock has no type of its own; there it stays review (OV-5).

**Partner routes**: `definePartnerRoute` with `idempotent: true` is outside this spec (see Out of scope); `defineContract` refuses
the combination until it exists.

## Integration

n/a — no external service; partner routes are outside this spec (Out of scope).

## Copy the shape of

- `db/migrations/20261103160000_one_time_use.sql` — function of `app_definer` with `set search_path = ''` that claims a one-time use.
- `db/migrations/20261011120000_rate_limits.sql` — internal table without a grant to `app_authenticated`, reachable only via a `client` function.
- `db/tests/one_time_use.sql` — pgTAP for the function and the policy by name; `db/tests/functies.sql` for the catalogue rows.
- `test/auth/eenmalig.int.test.ts` — race test with two simultaneous requests against the real stack.
- `src/core/shared/contract.ts` — contract option next to `rateLimit`, with refusal in `defineContract`.
- `src/core/api/outbound/request.ts` — shape check of an idempotency key.
- `src/core/web/lib/api-client.ts` — the only place with `fetch(`; the header is added here.

## Reuse and UX

- **API client**: for a contract with `idempotent: true` the type of the call requires a `requestKey`; the client sends it
  as `Idempotency-Key`. Without a key the call does not compile.
- **Key**: new hook `useRequestKey()` in `src/core/web/lib/request-key.ts` returns `{ key, renew }`. The key is created with
  `crypto.randomUUID()` before the first request of a deliberate action and stays the same on every repetition. `renew()` follows only
  a confirmed outcome: success, or a response with an error code (also `VALIDATION` and a domain rejection). A
  network error, timeout or `INTERNAL_ERROR` is an unknown outcome and does not renew the key. The key lives in the
  memory of the screen (OV-3).
- **Existing components**: `Form`, `FormErrorSummary`, `Button` (`busy`), `Notice` (`tone=warning`), toasts via `useToast()`.
  No new component.
- **States** of a screen with an idempotent mutation: busy (`busy` on the submit button); succeeded (toast of the feature, key
  renewed); rejected (error message of the code, key renewed, input editable); **unknown** (the `Notice` below, the
  fields of the form `disabled`, only "Opnieuw proberen" and "Annuleren" active). "Opnieuw proberen" sends the same
  request with the same key. "Annuleren" asks for confirmation, because the action may already have been processed.
- **All visible text verbatim** (`src/core/web/copy/ui.ts` and `src/core/web/copy/errors.ts`):

  | Place | Text |
  |---|---|
  | Notice on an unknown outcome | "We weten niet zeker of dit is gelukt. Probeer het opnieuw: er wordt niets dubbel verwerkt." |
  | Buttons in that state | "Opnieuw proberen" / "Annuleren" |
  | Confirmation on cancel, title | "Toch stoppen?" |
  | Confirmation on cancel, text | "Het kan zijn dat deze actie al is verwerkt. Controleer het overzicht voordat je het opnieuw doet." |
  | `REQUEST_ID_CONFLICT` | "Deze actie is al met andere gegevens verstuurd. Begin opnieuw." |
  | `REQUEST_ALREADY_PROCESSED` | "Deze actie is al verwerkt." |

- **Focus order and keyboard**: on the unknown outcome the focus goes to the `Notice` (`role="alert"`), then
  "Opnieuw proberen", then "Annuleren". After a successful repetition the focus goes where it goes after a normal success.

## Acceptance criteria

**Part A**

- **idempotentie/AC-1** — Given a contract with `idempotent: true`, when a request arrives without `Idempotency-Key` or with a
  value that is not a uuid, then `VALIDATION` and the handler does not run. Test: `test/api/idempotentie.int.test.ts` (new)
- **idempotentie/AC-2** — Given two equal requests one after the other with the same key, then the handler runs once,
  both responses are equal in status and body, and only the second has `Idempotency-Replayed: true`. Test: `test/api/idempotentie.int.test.ts` (new)
- **idempotentie/AC-3** — Given two equal requests at the same time on two real connections, then the handler runs exactly once
  and both get the same response. Test: `test/api/idempotentie-race.int.test.ts` (new)
- **idempotentie/AC-4** — Given a receipt, when the same actor sends the same key with a different input or on a different
  idempotent route, then `REQUEST_ID_CONFLICT` and nothing changes. Test: `test/api/idempotentie.int.test.ts` (new)
- **idempotentie/AC-5** — Given a receipt of actor A, when actor B sends the same key, then the handler runs for B as
  a first request and the response contains nothing from the receipt of A. Test: `test/api/idempotentie.int.test.ts` (new)
- **idempotentie/AC-6** — Given a handler that throws an error, then no receipt exists and the handler runs again on a repetition
  with the same key. Test: `test/api/idempotentie.int.test.ts` (new)
- **idempotentie/AC-7** — Given a receipt, when the actor has since lost their role or permission, is blocked or (with an
  admin role) has no MFA session, then the repetition returns `FORBIDDEN`, `UNAUTHENTICATED` or `MFA_REQUIRED` and never the
  stored response. Test: `test/api/idempotentie.int.test.ts` (new)
- **idempotentie/AC-8** — Given a repetition, then no second audit row is created and `afterCommit` and `afterRollback` do not
  run. Test: `test/api/idempotentie.int.test.ts` (new)
- **idempotentie/AC-9** — Given a response above `MAX_RECEIPT_RESPONSE_BYTES`, then `INTERNAL_ERROR`, the mutation is
  rolled back and no receipt exists. Test: `test/api/idempotentie.int.test.ts` (new)
- **idempotentie/AC-10** — Given `app_authenticated`, then every direct `select`, `insert`, `update` and `delete` on
  `app.request_receipts` fails; `app.store_receipt` without a preceding `new` from `app.claim_request` in the same transaction returns
  42501; both functions without an actor return 42501. Test: `db/tests/request_receipts.sql` (new)
- **idempotentie/AC-11** — Given `defineContract` with `idempotent: true` on a `GET` or on a partner route, then it throws
  on load. Test: `src/core/shared/contract-idempotent.test.ts` (new)
- **idempotentie/AC-12** — Given a non-`GET` contract with `Cents` in the input and without `idempotent: true`, then the
  coverage test fails and names method and path; a fixture proves that. Test: `test/security/idempotentie-dekking.test.ts` (new)
- **idempotentie/AC-13** — Given `useRequestKey`, then `key` stays the same across renders and repetitions and changes only
  after `renew()`; a call of an idempotent contract without `requestKey` is a type error. Test: `src/core/web/lib/request-key.test.ts` (new)
- **idempotentie/AC-14** — Given a screen with an idempotent mutation, when the response to the first request is lost,
  then the `Notice` is shown with the verbatim text, the fields are `disabled`, and "Opnieuw proberen" leads to one processed
  mutation and the normal success message. Test: `e2e/idempotentie.spec.ts` (new)

**Part B**

- **idempotentie/AC-15** — Given a receipt older than `RECEIPT_RESPONSE_DAYS`, when the job runs, then `response` is null and
  key, operation and hash remain; a younger receipt stays unchanged. Test: `test/jobs/idempotentie-tombstone.int.test.ts` (new)
- **idempotentie/AC-16** — Given a receipt with `response` null, when the same request comes again, then
  `REQUEST_ALREADY_PROCESSED` and the handler does not run; with a different input `REQUEST_ID_CONFLICT`. Test: `test/jobs/idempotentie-tombstone.int.test.ts` (new)
- **idempotentie/AC-17** — Given `app_authenticated` or `app_definer` without the job role, then `app.tombstone_receipts` is not
  executable. Test: `db/tests/request_receipts.sql` (new)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Repetition while the first request is still running | waits for the advisory lock, then `replay` or (after a rollback) a first processing | |
| Repetition with the same key after a domain rejection | assessed again; may succeed this time | |
| Key in upper case or with braces | not a uuid in the fixed form | `VALIDATION` |
| Account deleted | receipts disappear via the cascade | |
| `lock_timeout` or `statement_timeout` while waiting for the lock | existing translation of `withUser()`; no receipt, repeating is allowed | `INTERNAL_ERROR` |
| Two tabs each with their own key and equal input | two deliberate actions: two mutations | |
| Page reloaded on an unknown outcome | the key is gone; the user checks the overview (OV-3) | |

## Also affects

- `check:migrations`, `check:secdef`, `db/tests/functies.sql`, `db/tests/invarianten.sql` and the retention catalogue (`db/tests/retention.sql`).
- `docs/framework.md`: R-CODE-11 gets the name of the building block and the coverage test; `docs/gouden-pad.md` gets a section
  "Geld of voorraad muteren" (contract option, key in `queries.ts`, the unknown state).
- The route kit is core and a gate path: risk work with a separate tester (R-WORK-04).
- After ST-05 the receipt belongs to the deleter of the account (cascade) and not to the export: it contains no data that the
  route itself does not already show.

## Out of scope

- Idempotency for partner routes and passing the key on to an external service (ADR 0077; comes with the outbox after ST-03).
- Keeping the key across a reload or between tabs (OV-3).
- An admin screen for receipts; deleting receipts by hand.
- Idempotency for routes without money or stock: the option is allowed, the coverage test does not require it.

## Test plan

- Part A: unit tests for contract and hook; integration tests against the real stack via a test route in the fixture of the
  route kit (`src/core/api/route/fixture.test-helper.ts`), because the template itself has no money route; race test on two
  connections; pgTAP for table, functions and catalogue; e2e with an interrupted response on a test screen under `/design-system`.
- Part B: integration test with the runner; pgTAP for the job function.
- `pnpm gate:fast`, `pnpm gate:slow` and `pnpm ratchet` green; result in the PR.

## Open questions

A question without a recommendation (the owner chooses) blocks `goedgekeurd`; a question with a recommendation may remain. `check-docs` counts every line in this section with the warning sign and "open" (also with U+FE0F or a capital letter, also without a bullet).

- **OV-1** — Scope of a key: per actor (the same key from someone else is a separate request) or global (the same
  key from someone else is `REQUEST_ID_CONFLICT`). Recommendation: per actor; it does not leak whether a key exists and gives the same
  protection.
- **OV-2** — Period `RECEIPT_RESPONSE_DAYS` after which the response is emptied. Recommendation: 30 days; in practice a repetition comes
  within minutes, and the stored response can contain personal data.
- **OV-3** — The key only in the memory of the screen, or also stored in the browser (per actor and operation, with Web
  Locks against simultaneous tabs) so that a reload on an unknown outcome can finish the same action. Recommendation:
  memory only at first; storing in the browser as its own extension as soon as an app has an unattended or shared device that
  reloads often.
- **OV-4** — Whether a domain rejection gets a receipt. Recommendation: no, only success; a rejection mutates nothing and may be
  assessed again on a repetition.
- **OV-5** — How the coverage test recognises stock. Recommendation: only `Cents` for now; a brand of its own for stock quantities
  (`Quantity`) only when an app tracks stock.
- **OV-6** — Name of the header. Recommendation: `Idempotency-Key`, equal to the outbound client; `X-Request-Id` stays the
  server-generated request id and is never the key here.
