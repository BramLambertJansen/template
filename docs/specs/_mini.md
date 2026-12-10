---
status: proposed # proposed | approved | withdrawn — the architect sets the status in the proposal, the owner's merge is the decision (ADR 0046); built follows from the AC coverage (ADR 0104)
namespace: <resource>
template: mini
---

# <Feature>

Limited fixes need no mini spec; a mini spec shortens the document, not the roles — route and roles: framework §8
(ADR 0058).

A short spec for app work (ADR 0046 point 13), or a functional UI change in the template
(ADR 0056). For that UI scope you add `scope: functionele-ui` to the front matter. Existing components in
`src/core/web/ui` and fixed texts in `src/core/web/copy` may then go in the same PR with their UI tests and user
documentation, without a prior source-code mandate. The owner judges the behaviour and the changed tests and merges the
complete PR. Auth, API/contracts, other core, queries, dependencies, agent instructions and safeguards fall outside this
UI scope; an app may not change core. A migration on existing rows, the roles/RLS model or `security definer` needs the
full template (`_template.md`). Every heading below stays and has content; if a heading does not apply, write
"n/a — reason". A new or changed spec with a missing or empty heading turns `pnpm ratchet` red (spec
spec-koppen). If an answer is missing, the agent asks for it.

## Goal

<one sentence>

## Roles and who sees what

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|

For routes: describe per path parameter the shape, the contract schema, the error code and validation before an external
call. Fix the error order and any preceding steps, with combined error cases as acceptance criteria;
see "Padparameters en foutvolgorde" in `docs/gouden-pad.md`. Without routes: "n/a — reason".

## Copy the shape of

Per line an existing path from `docs/gouden-pad.md` (account management) and what you take over; `check-docs` checks the
path.

- `src/api/routes/accounts.ts` — <what you take over>

## Acceptance criteria

Edge cases are criteria too. Every criterion ends with `Test:` and the test file that names `<namespace>/AC-n`, with
`(new)` after it as long as it does not exist. A new or changed AC without a valid `Test:` turns `pnpm ratchet` red at
once. When a test names the id, the AC is built; in the PR that builds or changes it, the `Test:` path must then exist,
without `(new)`, and name the id, otherwise `pnpm ratchet` is red (spec ac-toets, AC-7). If the proof is only a CI
result or a step in the PR, it is no criterion but belongs in the PR description.

- **<namespace>/AC-1** — Given … when … then … Test: `test/<path>.test.ts` (new)

## Reuse and UX

Mandatory and not empty from `approved` on; without UI: "n/a — reason".

- Existing components:
- States per screen: loading, empty, error, busy, success, stale
- All visible text verbatim:
- Focus order and keyboard:

## Data changes (with grants)

For a new table: name, columns, RLS rule and grants as `pnpm new:resource` generates them. Otherwise: "n/a — reason".

## Open questions

A question without a recommendation (the owner chooses) blocks `approved`; a question with a recommendation may stay.
`check-docs` counts every line in this section with the warning sign and "open" (also with U+FE0F or a capital, also
without a bullet).

- **OV-1 ⚠ open** — <question>; <options> (no recommendation: the owner chooses)
- **OV-2** — <question>; <options>. Recommendation: <choice and reason>
- **OV-3 ✅ decided** — <decision and reason>
