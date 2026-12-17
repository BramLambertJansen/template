---
status: proposed # proposed | approved | withdrawn; set approved in the PR that builds it; proposed only for a parked proposal (see the spec skill)
namespace: <resource>
---

# <Feature>

Every heading below stays and has content. If a heading does not apply, write "n/a — reason", for example
"n/a — no database." A section is mandatory in substance as soon as the work touches it: Data changes (with grants) for
a migration, Routes and error codes for a route or permission, Integration for an external service, Also affects for
work that touches other features. If an answer is missing, ask for it.

## Goal

<one sentence>

## Roles and who sees what

## Data changes (with grants)

Per table: name, columns, RLS rule (enabled and forced), explicit grants and the policies, each with a pgTAP test by
name. Without a database change: "n/a — reason".

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|

For routes: describe per path parameter the shape, the contract schema, the error code and validation before an external
call. Fix the error order and any preceding steps, with combined error cases as acceptance criteria; see "Path parameters
and error order" in `docs/gouden-pad.md`. Without routes: "n/a — reason".

A new error code goes in a table `| Code | Place | HTTP |`.

## Integration

Without an external service: "n/a — reason". Otherwise name the partner (with its app ADR) and classify it:
authorization, direction, cadence, sensitivity, cost and quotas, source of truth. Per call:

| Method | Path template | Timeout | Retryable | Schema | Error code |
|---|---|---|---|---|---|

## Copy the shape of

Per line an existing path from `docs/gouden-pad.md` (account management) and what you take over.

- `src/api/routes/accounts.ts` — <what you take over>

## Reuse and UX

- Existing components:
- States per screen: loading, empty, error, busy, success, stale
- All visible text verbatim:
- Focus order and keyboard:

## Acceptance criteria

Every criterion has an id `<namespace>/AC-n` and ends with `Test:` and the test file that names that id, with `(new)`
after it as long as the file does not exist. Remove `(new)` in the PR that builds the criterion. If the proof is only a
CI result or a step in the PR, it is no criterion but a line in the Test plan.

- **<namespace>/AC-1** — Given … when … then … Test: `test/<path>.test.ts` (new)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|

## Also affects

## Out of scope

## Test plan

## Open questions

A question without a recommendation (the owner chooses) blocks `approved`; a question with a recommendation may stay.

- **OV-1 ⚠ open** — <question>; <options> (no recommendation: the owner chooses)
- **OV-2** — <question>; <options>. Recommendation: <choice and reason>
- **OV-3 ✅ decided** — <decision and reason>
