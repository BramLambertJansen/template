---
status: approved
namespace: floor-list
---

# Floor list

## Goal

`.kit/floor.json` names, per floor outcome, the tests that prove it, and a unit test is red as soon as a listed test
file or test title is gone, so a guard test can no longer vanish with its folder unnoticed (plan
`docs/plans/backlog/framework-refactor.md` §1 goal 3, D1, P3, V4; lesson #1521; ticket 08).

## Roles and who sees what

n/a — a kit file and a unit test for agents and the owner; no app users. `.kit/**` and `scripts/**` are owner paths
(`node scripts/kit/feiten.mjs pad .kit/floor.json`): the owner lands every change to the list.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no routes.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/budget.mjs` with `test/rails/budget.test.ts` — a pure function over a `.kit/*.json` file, a shape test
  on the real file and fixture tests on the function.

## Reuse and UX

n/a — no UI. Output is one line per violation in the failing test: `<outcome>: <file>: file missing` or
`<outcome>: <file>: test "<title>" missing`.

## Acceptance criteria

- **floor-list/AC-1** — Given `.kit/floor.json`, then it has a key `outcomes` with exactly these eight keys, in this
  order: `authentication`, `authorization`, `data-isolation`, `secrets`, `supply-chain`, `negative-security-tests`,
  `review-of-risk-work`, `required-checks`; each holds at least one entry `{ "file": <path>, "titles": [<title>, …] }`
  with at least one title, no duplicate title within an entry, and a `file` that is relative to the repo root, without
  `..`, and ends in `.ts`, `.tsx` or `.sql`. `floorShape(value)` in `scripts/kit/floor.mjs` returns the shape errors
  (empty when valid) and names a missing, extra or misordered outcome, an empty list and a bad path.
  Test: `test/rails/floor-list.test.ts` (new)
- **floor-list/AC-2** — Given a list and a reader (`floorViolations(list, read)`, `read(file)` returns the text or
  `null`), when a listed file is missing, then the result holds `<outcome>: <file>: file missing`; when a title does not
  occur in the file as a complete string literal (between `'`, `"` or `` ` ``), then `<outcome>: <file>: test "<title>"
  missing`; a title whose literal follows directly on `.skip(` or `.todo(` (spaces allowed) counts as missing; a
  title with regular-expression characters (`%s`, `(`, `.`) matches only literally; a valid list gives an empty result.
  Test: `test/rails/floor-list.test.ts` (new)
- **floor-list/AC-3** — Given the real `.kit/floor.json` and the working tree, then `floorShape` and `floorViolations`
  are both empty, so `pnpm test:unit` is red when a listed test file or title is deleted, renamed or skipped. The list
  includes the supply-chain pin `supplychain and refusal of a deviating install stay intact` in
  `test/rails/claude-sandbox-werkstraat.test.ts` (a folder marked for pruning) and, under `required-checks`, this guard
  test itself.
  Test: `test/rails/floor-list.test.ts` (new)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The same file under two outcomes | allowed; each entry is checked on its own | n/a |
| A title from `test.each` with `%s` or `$name` | listed as the literal template string; it matches literally | n/a |
| `test.skip('<title>'` or `describe.todo("<title>"` | the title counts as missing | n/a |
| A title inside a template literal with `${…}` | not supported: list a plain title instead | n/a |
| An integration or pgTAP file (`*.int.test.ts`, `db/tests/*.sql`) | listed like any other file; the guard checks that it and the title exist, not that it passes (that is `pnpm test:db`) | n/a |
| A title is renamed (for example by the English conversion) | red until the same PR updates `.kit/floor.json`; the owner lands it | n/a |
| `.kit/floor.json` is deleted | the test is red (read error), not silently green | n/a |

## Also affects

`docs/how-it-works.md` (the Floor row: no longer "not built yet"), the ticket
`docs/plans/backlog/framework-refactor-tickets/08-floor-list.md` (checkboxes). Ticket 09 (`pr:merge` refuses floor
files) and ticket 24 (CI and `pr-merge` check that the list loses no entry) import `scripts/kit/floor.mjs`.

## Out of scope

- The CI check and the `pr-merge` check that the floor list loses no entry against `main` (ticket 24); lesson #1521
  closes only with that ticket.
- Refusing a PR that touches a floor file in `pr:merge` (ticket 09).
- The vision page, `check:budget` blocking and the roadmap's Now (rest of stage C, ticket 24).
- Proving that a listed test passes: that stays with `pnpm test:unit`, `pnpm test:db` and CI.
- Gaps found while choosing the list, with no test today: a check that every GitHub action is pinned to a SHA, and a
  dedicated "no self-review" test. They are named in the PR as candidates, not built here.

## Test plan

Fixture tests in `test/rails/floor-list.test.ts` for AC-1 and AC-2 (missing, extra and misordered outcome, empty list,
bad path, missing file, missing title, skipped title, regex characters, valid list); AC-3 runs both functions on the real
file and tree. The tester writes the test first (risk work, R-WORK-04); it is red until `scripts/kit/floor.mjs` and
`.kit/floor.json` exist. The PR lists the floor tests per outcome.

## Open questions

- **OV-1 ✅ decided** — Route: full, risk work, separate tester, no architect (owner, 2026-12-19).
- **OV-2 ✅ decided** — Granularity: file plus test titles, not only files (owner, 2026-12-19).
