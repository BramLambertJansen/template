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
- `scripts/kit/check-roadmap.mjs`: a fast gate in `scripts/kit/gates.mjs` that compares with the base from
  `scripts/kit/basis.mjs` (`git show <basis>:<file>`), with `::error::` output in GitHub Actions.
- `scripts/kit/budget.mjs` with `test/rails/budget.test.ts`: `BLOCKING` flips; `split()` gets the floor exemption.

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
  nothing. A shape error in `base` is an error (the base list cannot be read), never a silent pass.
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
  `scripts/kit/pr-merge.mjs` gains `scripts/kit/floor-gate.mjs`. A fixture shows that a PR that drops an entry, and a
  PR that touches `scripts/kit/floor-gate.mjs`, each get the floor refusal.
  Test: `test/scripts/pr-merge-vloer.test.ts`
- **floor-gate/AC-6**: `BLOCKING` in `scripts/kit/budget.mjs` is `true`. In the template (`inTemplate(root)` from
  `scripts/kit/template-release.mjs`) `pnpm check:budget` exits 1 when a factory value is `over` or `new`, and on any
  error; in an app (also the `check:new-resource` trial copy after `app:init`) it reports and exits 0, because app specs,
  ADRs and code must never be refused by the factory budget (§8 Purpose, V2). `under` stays a message. `split(repo)` leaves out of the factory set
  every file that `.kit/floor.json` lists, plus `.kit/floor.json`, `scripts/kit/floor.mjs`, `scripts/kit/floor-tests.mjs`
  and `scripts/kit/floor-gate.mjs`, so adding a floor test or entry never makes `factory.files` or `factory.bytes` over.
  It exits 1 when `.kit/floor.json` cannot be read or parsed. `.kit/budget.json` holds the values measured on this PR's
  head, and its `$comment` and the header of `scripts/kit/budget.mjs` no longer say "report only". `check:budget`
  becomes a fast gate in `scripts/kit/gates.mjs`, and its separate non-blocking CI step goes.
  Test: `test/rails/budget.test.ts`
- **floor-gate/AC-7**: `docs/vision.md` holds the vision page of plan §8 (purpose, V1–V14 and the review paragraph) and
  stays under 60 lines. `docs/framework.md` links to it. R-PRIN-09 reads: never weaken a floor outcome or a test
  listed in `.kit/floor.json`; above the floor a check, hook, test, RLS rule or type goes only under V5; a fix that would
  weaken one as a side effect: stop and ask; a stricter check needs no ADR (0046, D1). The "stop and ask" clause keeps
  today's rule for side effects of a fix: V5 covers a deliberate removal, not one hidden in a fix. R-PRIN-10 reads: token
  savings only with numbers; floor tests, negative security cases and independent review do not decrease (0057, D1).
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
| The PR body names a drop that did not happen | ignored; no error | n/a |
| Another PR (ticket 23) lands first and grows the factory | `check:budget` turns red on this PR after a merge with `main`; the owner reruns `pnpm check:budget --write` before landing | n/a |
| A template PR adds a spec or ADR | `count.specs` or `count.adrs` is over: the PR raises `.kit/budget.json`, which makes it owner-landed (owner decision 2026-12-20) | n/a |

## Also affects

`package.json` (script `check:floor`), `scripts/kit/gates.mjs` (two fast gates; `test/rails/gates.test.ts` and the
shard split in `test/rails/ci-in-delen.test.ts` follow the registry), `scripts/kit/pr-merge.mjs` (`VLOER_EIGEN`),
`scripts/kit/budget.mjs` (header comment), `.github/workflows/ci.yml` (`PR_BODY` on the gate step; the budget step
goes), `.kit/budget.json` (rebaselined, `$comment` updated), `.kit/floor.json` (two entries), `docs/how-it-works.md` (Floor row: the
list check exists), `docs/operations/agent-doorloop.md` (`check:budget` blocks; `check:floor` and the `Floor-drop:`
line), `docs/framework.md` (R-PRIN-09, R-PRIN-10, link to the vision page), `docs/template/specs/floor-list.md` (the
edge row on deleting `floor-list.test.ts` and the budget sentence now point here), the ticket
`docs/plans/backlog/framework-refactor-tickets/24-floor-pr.md` (checkboxes). Every later template PR that grows a factory
value raises `.kit/budget.json` and so becomes owner-landed.

## Out of scope

- Proving that a listed test passes: that stays with `pnpm test:unit`, `pnpm test:db` and CI.
- Titles per pgTAP assertion (floor-list OV-4).
- Making `under` block (a ratchet that forces lowering `.kit/budget.json`).
- The roadmap's Now: it already points at the plan (ticket 02).
- The floor scope for agent boundaries and data access (ticket 32, an owner decision).

## Test plan

Fixture tests in `test/rails/floor-gate.test.ts` for AC-1 (equal lists, an added title, a dropped title, a dropped
entry, a file moved between outcomes), AC-2 (a title line, a file line covering all titles, no reason, unknown outcome,
another shape, null body, a `- ` prefix, a `\r\n` body, a title holding `"`), AC-3 (strict versus notice, base null, invalid base, an error from `floorViolations` passes
through), AC-4 (the gate is in the registry as fast; the CLI is strict only for `pull_request`, run as a child process
on a temp git repo) and AC-7 (the vision page under 60 lines with V1–V14; the two rule lines). `test/rails/budget.test.ts`
gets AC-6: `BLOCKING` true, the floor exemption in `split()`, an exit 1 on growth and on an unreadable floor list in the
template, an exit 0 on growth outside the template, and no budget step in `ci.yml`. `test/scripts/pr-merge-vloer.test.ts` gets the AC-5 fixture. The tester writes these first
(risk work, R-WORK-04). The existing `the check only reports until decision D1` test changes per this spec.

## Open questions

- **OV-1 ✅ decided**: Route: full, risk work, separate tester, no architect (owner, 2026-12-20).
- **OV-2 ✅ decided**: Growth after blocking: rebaseline in this PR; a PR that grows a value raises `.kit/budget.json`
  itself and so becomes owner-landed; floor additions are exempt (owner, 2026-12-20).
- **OV-3 ✅ decided**: An intended drop is named in the PR body on a `Floor-drop:` line; `pr:merge` keeps every floor
  change owner-landed (owner, 2026-12-20).
- **OV-4 ✅ decided**: The vision page is `docs/vision.md`; R-PRIN-09/10 get the D1 wording in the same PR (owner,
  2026-12-20).
