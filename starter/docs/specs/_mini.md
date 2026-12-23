---
status: proposed # proposed | approved | withdrawn; set approved in the PR that builds it; proposed only for a parked proposal (see the spec skill)
namespace: <resource>
template: mini
---

# <Feature>

A short spec for limited ultra work. Full work starts from a brief (skill `spec`); limited fixes within existing behaviour need neither. A migration on existing rows,
the roles/RLS model or `security definer` needs the full template (`_template.md`). Every heading below stays and has
content; if a heading does not apply, write "n/a — reason". If an answer is missing, ask for it.

## Goal

<one sentence>

## Roles and who sees what

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|

For routes: describe per path parameter the shape, the contract schema, the error code and validation before an external
call. Fix the error order and any preceding steps, with combined error cases as acceptance criteria; see "Path parameters
and error order" in `docs/gouden-pad.md`. Without routes: "n/a — reason".

## Copy the shape of

Per line an existing path from `docs/gouden-pad.md` (account management) and what you take over.

- `src/api/routes/accounts.ts` — <what you take over>

## Acceptance criteria

Edge cases are criteria too. Every criterion has an id `<namespace>/AC-n` and ends with `Test:` and the test file that
names that id, with `(new)` after it as long as the file does not exist. Remove `(new)` in the PR that builds the
criterion. If the proof is only a CI result or a step in the PR, it belongs in the PR description.

- **<namespace>/AC-1** — Given … when … then … Test: `test/<path>.test.ts` (new)

## Reuse and UX

Not empty from `approved` on; without UI: "n/a — reason".

- Existing components:
- States per screen: loading, empty, error, busy, success, stale
- All visible text verbatim:
- Focus order and keyboard:

## Data changes (with grants)

For a new table: name, columns, RLS rule and grants as `pnpm new:resource` generates them. Otherwise: "n/a — reason".

## Open questions

A question without a recommendation (the owner chooses) blocks `approved`; a question with a recommendation may stay.

- **OV-1 ⚠ open** — <question>; <options> (no recommendation: the owner chooses)
- **OV-2** — <question>; <options>. Recommendation: <choice and reason>
- **OV-3 ✅ decided** — <decision and reason>
