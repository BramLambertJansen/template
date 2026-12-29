---
status: approved
namespace: floor-gate
---

# Floor gate

## Goal

Fix the floor (plan `docs/plans/backlog/framework-refactor.md` D1, P3, V4, stage C; ticket 24; lesson #1521): the
vision page in the tree, a gate that refuses a PR whose floor list loses an entry against the merge-base unless the PR
body names the drop, a blocking `check:budget` in the template with floor additions exempt, and R-PRIN-09/10 scoped to
the floor.

## Roles and who sees what

n/a: a kit gate, a docs page and a rulebook change for agents and the owner; no app users. `.kit/**`, `scripts/**`,
`.github/**`, `docs/framework.md` and `docs/vision.md` are owner paths: the owner lands this PR and every later floor
change (D1, V13).

## Data changes (with grants)

n/a: no database.

## Routes and error codes

n/a: no routes.

## Integration

n/a: no external service. CI hands the PR body to the gate through the environment (`PR_BODY`), never through shell
interpolation. A `Floor-drop:` line is written by whoever writes the PR body, an agent too: it makes a drop visible, it is
not consent. The boundary is that `pnpm pr:merge` refuses every floor change (agent-samenvoegen/AC-14), so the owner
lands it and reads every `Floor-drop:` line first.

## Copy the shape of

- `scripts/kit/floor.mjs` and `scripts/kit/floor-tests.mjs` with `test/rails/floor-list.test.ts`: pure functions over
  `.kit/floor.json`, fixture tests plus one test on the real file. The new `scripts/kit/floor-gate.mjs` reuses
  `floorShape` and `floorViolations` and does not parse titles itself.
- `scripts/kit/check-roadmap.mjs` (withdrawn): a fast gate in `scripts/kit/gates.mjs` that compares with the base from
  `scripts/kit/basis.mjs` (`git show <basis>:<file>`), with `::error::` output in GitHub Actions.
- `scripts/kit/budget.mjs` with `test/rails/budget.test.ts`: `countedPaths` holds the floor exemption (spec budget-per-pr).

## Reuse and UX

n/a: no UI. Gate output has one line per finding:

- `check:floor: <outcome>: <file>: dropped from the floor list` (a whole entry is gone)
- `check:floor: <outcome>: <file>: test "<title>" dropped from the floor list`
- the lines of `floorShape` and `floorViolations` with the prefix `check:floor: `
- when a drop is not red (outside a pull request): `check:floor: notice: <the same line>; CI on the PR refuses it unless the PR body names it`

## Acceptance criteria

- **floor-gate/AC-1**: Given two valid lists `base` and `head`, `floorDrops(base, head)` in `scripts/kit/floor-gate.mjs`
  returns every entry of `base` that `head` lacks under the same outcome: `{ outcome, file }` when `head` has no entry
  for that file under that outcome (titles are then not listed one by one), otherwise `{ outcome, file, title }` per
  title that `head` lacks. A title or entry that is added is no drop. A file that moves to another outcome is a drop
  from the old outcome. Equal lists give `[]`.
  Test: `test/rails/floor-gate.test.ts`
- **floor-gate/AC-2**: `declaredDrops(body)` reads the lines of a PR body that match
  `Floor-drop: <outcome> <file> -- <reason>` or `Floor-drop: <outcome> <file> "<title>" -- <reason>`, where `<reason>`
  holds at least one non-space character. A line may start with `- ` or `* ` and may end in `\r`; the title is the text
  between the first `"` after the file and the last `"` before ` -- `, so a title may hold `"`. A line without a reason, with an unknown outcome or in another shape declares
  nothing. A drop is declared when a line names its outcome and file and, for a title drop, the same title; a line
  without a title also declares every title drop of that file under that outcome. A line with a title never declares a
  whole-entry drop (`{ outcome, file }`); that needs a line without a title. `null` or an empty body declares nothing.
  Test: `test/rails/floor-gate.test.ts`
- **floor-gate/AC-3**: `floorGate({ base, head, read, body, strict })` returns `{ errors, notices }`. `errors` holds the
  shape errors of `head` (`floorShape`), the violations of `head` against the tree (`floorViolations`) and, when
  `strict` is true, every drop from `floorDrops(base, head)` that `declaredDrops(body)` does not declare. When `strict`
  is false, undeclared drops are in `notices` instead. `base` null (no `.kit/floor.json` on the base) compares
  nothing. A shape error in `base` is an error (the base list cannot be read), never a silent pass; which
  bases are refused is in AC-8.
  Test: `test/rails/floor-gate.test.ts`
- **floor-gate/AC-4**: `pnpm check:floor` runs `floorGate` on the base from `scripts/kit/basis.mjs`, the
  working-tree list and the tree. It is strict exactly when `GITHUB_EVENT_NAME` is `pull_request`, and it reads the
  body from `PR_BODY`. It exits 1 on any error, also on a base error from `basis.mjs`, a git error, or a missing or
  unparseable `.kit/floor.json` in the working tree, and exits 0 with notices only. It is a fast gate in
  `scripts/kit/gates.mjs`, so `gate:fast` and the pre-push run it. The `gate-fast-part` job in `.github/workflows/ci.yml`
  passes `PR_BODY: ${{ github.event.pull_request.body }}` as an environment variable.
  Test: `test/rails/floor-gate.test.ts`
- **floor-gate/AC-5**: `.kit/floor.json` lists, under `required-checks`, `test/rails/floor-gate.test.ts` and
  `test/rails/floor-list.test.ts`, each with at least one title, so deleting either test is a drop that the gate
  refuses on a PR. The landing script compares no list of its own: `pnpm pr:merge` already refuses every PR that
  touches `.kit/floor.json` or a file it lists (agent-samenvoegen/AC-14), which covers every drop. `VLOER_EIGEN` in
  `scripts/kit/floor.mjs` gains `scripts/kit/floor-gate.mjs`. A fixture shows that a PR that drops an entry, and a
  PR that touches `scripts/kit/floor-gate.mjs`, each get the floor refusal.
  Test: `test/scripts/pr-merge-floor.test.ts`
- **floor-gate/AC-6**: `check:budget` is a fast gate without a CI step of its own, exempts the files that
  `.kit/floor.json` lists and the floor files (`.kit/floor.json`, `scripts/kit/floor.mjs`, `scripts/kit/floor-tests.mjs`,
  `scripts/kit/floor-gate.mjs`), exits 1 when the floor list cannot be read, and only reports in an app; when growth is
  red is in budget-per-pr/AC-3.
  Test: `test/rails/budget.test.ts`
- **floor-gate/AC-7**: `docs/vision.md` holds the vision page of plan §8 (purpose, V1–V14 and the review paragraph) and
  stays under 60 lines. `docs/framework.md` links to it. R-PRIN-09 reads: never weaken a floor outcome or a test
  listed in `.kit/floor.json`; above the floor a check, hook, test, RLS rule or type goes only under V5; a fix that would
  weaken one as a side effect: stop and ask; a stricter check needs no ADR (0046, D1). The "stop and ask" clause keeps
  today's rule for side effects of a fix: V5 covers a deliberate removal, not one hidden in a fix. R-PRIN-10 reads: token
  savings only with numbers; floor tests, negative security cases and independent review do not decrease (0057, D1).
  Test: `test/rails/floor-gate.test.ts`
- **floor-gate/AC-8**: `floorGate` accepts a `base` other than null only with exactly the ten outcomes of
  floor-list/AC-1, in that order. Every other base is an error, strict or not, and then no drop is reported: only the
  first eight outcomes, only one of `agent-boundaries` and `data-access` next to those eight, one of the eight missing, an
  unknown outcome, a wrong order, no outcomes, or any other shape error. The errors are the lines of `floorShape` with the
  prefix `base `, so a base with only the first eight and a valid head give exactly two errors:
  `base floor list: outcome agent-boundaries is missing` and `base floor list: outcome data-access is missing`. A `head`
  with only the first eight is a shape error too, whatever the base. A `Floor-drop:` line lifts none of these errors. Form: `floorShape(value)` in
  `scripts/kit/floor.mjs` takes only the list, and `FLOOR_OUTCOMES` there is one frozen list of the ten names.
  Test: `test/rails/floor-gate.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A floor test title is renamed (for example by the English conversion) | a drop plus an addition: red on the PR until the body has a `Floor-drop:` line for the old title; the owner lands it | n/a |
| The `Floor-drop:` line is added after CI ran | a rerun replays the old event and still sees the old body; only a new push (`pull_request` `synchronize`) brings the new body in | n/a |
| An agent writes a `Floor-drop:` line itself | the gate turns green, but `pr:merge` still refuses (floor file): the owner reads the line before landing | n/a |
| An app, or the `check:new-resource` trial copy, adds a spec, ADR or code | `check:budget` reports and exits 0 (not the template) | n/a |
| A floor test file is deleted together with its entry | a drop; also refused by `pr:merge` (floor file and deleted test) | n/a |
| A floor test file is deleted but its entry stays | `floorViolations` error (`file missing`), with or without a `Floor-drop:` line | n/a |
| A push to `main`, or a local or pre-push run | not strict: a drop is a notice; the shape and the tree are still checked | n/a |
| `merge_group` or any event other than `pull_request` | not strict (the repo has no merge queue today) | n/a |
| No base (`basis.mjs` returns `fout`) | red with its hint, like every base-comparing gate | n/a |
| `.kit/floor.json` is missing on the base | nothing to compare; head is still checked | n/a |
| The base has only the first eight outcomes (code that expects ten on a branch whose merge-base is from before ticket 32, such as a cherry-pick) | red: the base errors name the two missing outcomes (AC-8). Merge `main` into the branch: its merge-base then has the ten | n/a |
| A PR adds, removes or renames an outcome | red, also on the push to `main` that lands it: the base has other outcomes than the head code expects, and a `Floor-drop:` line does not lift that. It takes an owner decision and a temporary exception in AC-8, like the one of ticket 32 (#1621) | n/a |
| `pnpm pr:merge` or `pnpm pr:preflight` runs with code that expects other outcomes than `main` has (such a PR, or a worktree from before it landed) | `floorShape` refuses the list: `pr:merge` gives the "cannot be read: the owner lands it" reason and the preflight counts every file for the owner, also for a PR without a floor file. In an old worktree: merge `main` into the branch and run again | n/a |
| The PR body names a drop that did not happen | ignored; no error | n/a |
| Another PR lands first and grows the factory | no effect: each PR is compared with its own merge-base (spec budget-per-pr) | n/a |
| A template PR adds a spec or ADR | `docs/` does not count (spec budget-per-pr) | n/a |

## Also affects

For AC-8 (ticket 32): `scripts/kit/floor.mjs`, `scripts/kit/floor-gate.mjs`, spec floor-list and the ticket
`docs/plans/backlog/framework-refactor-tickets/32-floor-scope-agents-data-access.md` (status and last checkbox). One
changelog fragment, because the 0.5.0 entry says that such a base is accepted; no release has a floor list with eight
outcomes, so no app that follows the releases notices it. The other readers of the list need no change:

- `scripts/kit/pr-merge.mjs`, `scripts/kit/pr-preflight.mjs` and `scripts/kit/route.mjs` check the shape through
  `vloerBestanden`, which already passes only the list.
- `scripts/kit/floor-tests.mjs` uses `FLOOR_OUTCOMES`, which keeps its names and order.
- `scripts/kit/budget.mjs` and `scripts/kit/guard-shrink.mjs` read the files under any outcome name, without a shape check.

For the gate itself (ticket 24): `package.json` (script `check:floor`), `scripts/kit/gates.mjs` (two fast gates; `test/rails/gates.test.ts` and the
shard split in `test/rails/ci-in-parts.test.ts` follow the registry), `scripts/kit/floor.mjs` (`VLOER_EIGEN`),
`scripts/kit/budget.mjs` (header comment), `.github/workflows/ci.yml` (`PR_BODY` on the gate step; the budget step
goes), `.kit/floor.json` (two entries), `docs/how-it-works.md` (Floor row: the
list check exists), `docs/operations/agent-doorloop.md` (`check:budget` blocks; `check:floor` and the `Floor-drop:`
line), `docs/framework.md` (R-PRIN-09, R-PRIN-10, link to the vision page), `docs/template/specs/floor-list.md` (the
edge row on deleting `floor-list.test.ts` and the budget sentence now point here), the ticket
`docs/plans/backlog/framework-refactor-tickets/24-floor-pr.md` (checkboxes). Growth of the factory: spec budget-per-pr.

## Out of scope

- Proving that a listed test passes: that stays with `pnpm test:unit`, `pnpm test:db` and CI.
- Titles per pgTAP assertion (floor-list OV-4).
- The roadmap's Now: it already points at the plan (ticket 02).
- Which tests prove `agent-boundaries` and `data-access`: spec floor-list AC-4.
- A check on agent access to production data (its own box in ticket 32): own spec and PR.
- A general way to add an outcome without a base error: each addition gets its own owner decision (edge row).

## Test plan

Fixture tests in `test/rails/floor-gate.test.ts` for AC-1 (equal lists, an added title, a dropped title, a dropped
entry, a file moved between outcomes), AC-2 (a title line, a file line covering all titles, no reason, unknown outcome,
another shape, null body, a `- ` prefix, a `\r\n` body, a title holding `"`), AC-3 (strict versus notice, base null, invalid base, an error from `floorViolations` passes
through), AC-4 (the gate is in the registry as fast; the CLI is strict only for `pull_request`, run as a child process
on a temp git repo) and AC-7 (the vision page under 60 lines with V1–V14; the two rule lines). `test/rails/budget.test.ts`
gets AC-6: the floor exemption, the fast gate and no budget step in `ci.yml` (growth: spec budget-per-pr). `test/scripts/pr-merge-floor.test.ts` gets the AC-5 fixture. The tester writes these first
(risk work, R-WORK-04). The existing `the check only reports until decision D1` test changes per this spec.

AC-8 (ticket 32) changes these existing tests (R-TEST-02, reason: AC-8 no longer accepts a base with eight outcomes). Route: ultra, because floor files change. None
of their titles is in `.kit/floor.json`, so no `Floor-drop:` line is needed.

- `test/rails/floor-gate.test.ts`, the block `a base with the first eight outcomes`: the three tests that accept such a base
  (no findings, a drop as error, a drop as notice) become one refusal test with a valid head that also drops a title:
  strict, not strict, and strict with a `Floor-drop:` line for that title and for both missing outcomes. Each time the
  errors are exactly the two `base ` lines and there is no notice. The refused bases, the head with
  eight outcomes and the drops from the two last outcomes stay as they are.
- The same file, `floorShape checks against the outcomes it gets, by default the ten`: only the assertion that a list with
  eight outcomes misses two stays, under a title that fits.
- The same file, the CLI on an eight-outcome base: as `pull_request` it exits 1 and prints both lines with
  `check:floor: base `.
- New in the same file: `floorShape` called with the first eight names as an extra argument still names both missing
  outcomes, and `scripts/kit/floor.mjs` exports no `FIRST_FLOOR_OUTCOMES`.
- `test/scripts/guard-shrink.test.ts` (guard-shrink/AC-20) uses `FIRST_FLOOR_OUTCOMES` only as fixture names: it takes
  `FLOOR_OUTCOMES.slice(0, 8)`, so its expected numbers stay the same.

## Open questions

- **OV-1 ✅ decided**: Route: full, risk work, separate tester, no architect (owner, 2026-12-20).
- **OV-2 ✅ decided**: Growth after blocking: rebaseline in this PR (owner, 2026-12-20). Replaced by spec budget-per-pr
  (owner, 2026-12-22): there are no shared totals; floor additions stay exempt.
- **OV-3 ✅ decided**: An intended drop is named in the PR body on a `Floor-drop:` line; `pr:merge` keeps every floor
  change owner-landed (owner, 2026-12-20).
- **OV-4 ✅ decided**: The vision page is `docs/vision.md`; R-PRIN-09/10 get the D1 wording in the same PR (owner,
  2026-12-20).
