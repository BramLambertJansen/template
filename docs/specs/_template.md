---
status: proposed # proposed | approved | withdrawn — the architect or the main session sets the status in the proposal, the owner's merge is the decision (ADR 0046); built follows from the AC coverage (ADR 0104)
namespace: <resource>
---

# <Feature>

Every heading below stays and has content. If a heading does not apply, write "n/a — reason", for example
"n/a — no database." A new or changed spec with a missing or empty heading turns `pnpm ratchet` red (spec
spec-koppen). Mandatory in substance as soon as the work touches it: Data changes (with grants) for a migration, Routes
and error codes for a route or permission, Integration for an external service, Also affects for risk work
(R-WORK-04); the spec review checks that nothing is missing. If an answer is missing, the agent asks for it.

## Goal

<one sentence>

## Roles and who sees what

## Data changes (with grants)

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|

For routes: describe per path parameter the shape, the contract schema, the error code and validation before an external
call. Fix the error order and any preceding steps, with combined error cases as acceptance criteria;
see "Path parameters and error order" in `docs/golden-path.md`. Without routes: "n/a — reason".
A new error code goes in a table `| Code | Place | HTTP |`; an app code always gets 409 from `statusFor`
(`src/core/api/errors.ts`), and `pnpm ratchet` checks the HTTP column against it.

## Integration

Without an external service: "n/a — reason". Otherwise following the skill `new-integration` and the app ADR that names
the partner. Classification: authorization, direction, cadence, sensitivity, cost and quotas, source of truth; every
value built according to `node scripts/kit/facts.mjs integrations`. Per call:

| Method | Path template | Timeout | Retryable | Schema | Error code |
|---|---|---|---|---|---|

## Copy the shape of

Per line an existing path from `docs/golden-path.md` (the files feature) and what you take over; `check-docs` checks the
path.

- `src/api/routes/files.ts` — <what you take over>

## Reuse and UX

- Existing components:
- States per screen: loading, empty, error, busy, success, stale
- All visible text verbatim:
- Focus order and keyboard:

## Acceptance criteria

Every criterion ends with `Test:` and the test file that names `<namespace>/AC-n`, with `(new)` after it as long as it
does not exist. A new or changed AC without a valid `Test:` turns `pnpm ratchet` red at once. When that test file
names the id, the AC is built; in the PR that builds or changes it, the `Test:` path must then exist, without `(new)`,
and name the id, otherwise `pnpm ratchet` is red (spec ac-toets, AC-7). If the proof is only a CI result, a step in the
PR or the absence of something that was removed, it is no criterion but a line in the Test plan. An absence that protects
something, such as a workflow that never checks out a PR, is one.

- **<namespace>/AC-1** — Given … when … then … Test: `test/<path>.test.ts` (new)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|

## Also affects

## Out of scope

## Test plan

## Open questions

A question without a recommendation (the owner chooses) blocks `approved`; a question with a recommendation may stay.
`check-docs` counts every line in this section with the warning sign and "open" (also with U+FE0F or a capital, also
without a bullet).

- **OV-1 ⚠ open** — <question>; <options> (no recommendation: the owner chooses)
- **OV-2** — <question>; <options>. Recommendation: <choice and reason>
- **OV-3 ✅ decided** — <decision and reason>
