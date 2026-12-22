---
status: approved
namespace: docs-lane
---

# Docs-only CI lane

## Goal

A PR that only changes documents runs a short CI lane without the database, browser and image jobs, and no required check
passes on a skip that the classifier did not decide ([ADR 0122](../adr/0122-docs-only-ci-lane.md), ticket 21, plan B9).

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| CI | classifies every PR and runs the lane that fits | choose the lane by a label, title or branch name |
| main session | reads the lane in the summary of the job `docs-lane` | widen the list of docs paths without the owner |
| owner | lands the change to the workflow and the classifier | — |

## Data changes (with grants)

n/a — no migration, table or policy.

## Routes and error codes

n/a — no API route, permission or error code.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/early-tests.mjs`: `changedPaths()` and the way it starts as a CLI.
- `scripts/kit/basis.mjs`: `vergelijkingsbasis()`, the comparison base.
- `.github/workflows/ci.yml`: the pairs `gate-slow-part` and `gate-slow`, `new-resource-part` and `new-resource`.
- `test/rails/ci-scan.test.ts`: running a `run` block of the workflow in the cage.

## Reuse and UX

- Reused: the comparison base, the matrix parts, the summarising jobs under the required names.
- The classifier prints one line and writes the same line to the job summary, verbatim:
  - `docs-lane: docs (<n> changed files, all documents)`
  - `docs-lane: full (<reason>)`, with as reason `not a pull request`, `no changed files`, `only .kit/budget.json changed`,
    `no base: …` (the message of `basis.mjs`) or `<path> is not a docs-only change`, the first such path.
  A path is printed with `JSON.stringify`, so a line break in a file name cannot start a workflow command. Without a message
  from `basis.mjs` (a first commit) the reason is `no base: the first commit has nothing to compare with`.
- The summarising jobs `gate-slow` and `image` print in the docs lane `::notice title=<check>::not run: docs-only PR (docs-lane)`.
- Focus order and keyboard: n/a, no UI.

### How it works (binding)

1. **Classifier.** `node scripts/kit/docs-lane.mjs` reads `EVENT`. Anything but `pull_request` is `full`. Otherwise it reads
   `git diff --raw --no-renames --ignore-submodules=none -z` between the comparison base and `HEAD`, so a rename counts as a deleted and a new path.
2. **Docs-only.** `classify(changes)` takes `{ path, oldMode, newMode }[]`. A change is a document when the path starts with
   `docs/`, ends in `.md`, is not under `docs/operations/`, and both modes are `100644` or `000000` (new or deleted).
   `.kit/budget.json` with those modes may come along, but not alone. One other change makes the lane `full`.
3. **Output.** To `GITHUB_OUTPUT`: `lane=docs` or `lane=full`.
   A failing git command, an unknown line in the diff or a missing `GITHUB_OUTPUT` ends with an exit code other than 0 and
   writes no lane.
4. **Job `docs-lane`** runs on every event with the full history, not required, without `continue-on-error`.
5. **Slow and image.** `gate-slow-part` and the new job `image-build` (name `image (build)`, the steps of the old `image`) have
   `needs: docs-lane` and `if: needs.docs-lane.outputs.lane == 'full'`.
6. **Summaries.** `gate-slow` and the new summarising job `image` need the classifier and their part, with `if: always()`. Green
   when the part is `success`, or when the classifier is `success`, the lane is `docs` and the part is `skipped`. All else is red.
7. **The copy.** `new-resource-part` needs the classifier and has no `if:`. Its matrix is
   `${{ fromJSON(needs.docs-lane.outputs.lane == 'docs' && '["checks"]' || '["checks","test-1","test-2"]') }}`: anything but `docs`
   runs all three. `new-resource`
   does not change: only `success` is green, so a failed classifier (part skipped) is red.
8. **Unchanged.** `gate:fast`, `secrets`, `early-tests`, the other workflows, `requiredChecks`, the ruleset and `pr:verify`.

## Acceptance criteria

- **docs-lane/AC-1** — Given only new, changed or deleted `.md` files under `docs/`, with or without `.kit/budget.json`, the
  lane is `docs`. Test: `test/scripts/docs-lane.test.ts`
- **docs-lane/AC-2** — Given a docs change plus one other path (code, a test, a workflow, `AGENTS.md`, a Markdown file outside
  `docs/`, a non-Markdown file under `docs/`), the lane is `full` and the reason names that path, on one line also when
  the name holds a line break. Test:
  `test/scripts/docs-lane.test.ts`
- **docs-lane/AC-3** — Given any path under `docs/operations/`, alone or next to other docs, the lane is `full`. Test:
  `test/scripts/docs-lane.test.ts`
- **docs-lane/AC-4** — Given a symlink, an executable file or a submodule on a docs path (old or new mode), an empty list, or only
  `.kit/budget.json`, the lane is `full`. Test: `test/scripts/docs-lane.test.ts`
- **docs-lane/AC-5** — Given a real git repository, the CLI writes `lane=docs` for a docs-only branch and
  `lane=full` for a branch where a code file was renamed to `docs/x.md`; an event other than `pull_request` and a repository without a base are `full`;
  a missing `GITHUB_OUTPUT` or a failing `git diff` gives an exit code other than 0 and no lane. Test:
  `test/scripts/docs-lane.test.ts`
- **docs-lane/AC-6** — Given the `run` block of `gate-slow` and of `image` from `ci.yml`, over every combination of
  classifier result (`success`, `failure`, `cancelled`, `skipped`), lane (`docs`, `full`, empty) and part result (`success`,
  `failure`, `cancelled`, `skipped`), it is green only when the part is `success`, or for classifier `success`, lane `docs` and
  part `skipped`, and only then it prints the notice. Test: `test/rails/docs-lane-ci.test.ts`
- **docs-lane/AC-7** — In `ci.yml` the jobs have the `needs`, `if:`, names and matrix of steps 4 to 7, and exactly the right wiring:
  the classifier gets `EVENT: ${{ github.event_name }}` and passes on `lane` from its step, has `fetch-depth: 0` and no
  `continue-on-error`; each summary reads `needs.docs-lane.result`, `needs.docs-lane.outputs.lane` and the result of its own part; `gate-fast-part`, `gate-fast`,
  `secrets` and `early-tests` do not name the classifier. Test: `test/rails/docs-lane-ci.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A later push adds code to a docs PR | the new run classifies the whole PR again: `full` | n/a |
| A stacked PR on a branch with code | compared with `main`, so the code counts: `full` | n/a |
| `main` moves on during the run | the merge commit keeps its own base; only the PR's changes count | n/a |
| A PR changes the classifier or `ci.yml` itself | CI runs the version of the PR, so a changed classifier judges itself; the owner lands those paths and `gate:fast` runs its tests | n/a |

## Also affects

- Specs `ci-in-delen` (AC-5, AC-6, step 5) and `een-proefkopie` (the row of CI, step 8), `ci-bewijs` (goal), ADR 0057, 0058, 0073, 0076 and
  0096, R-CI-08.
- Existing tests that fix the old shape of `ci.yml`: `test/rails/ci-in-delen.test.ts`, `test/rails/gate-slow-ci.test.ts`,
  `test/rails/early-tests-ci.test.ts` (the list of `needs`), `test/rails/ci-scan.test.ts` (where the job `secrets` ends),
  `test/scripts/github-ruleset.test.ts` (`docs-lane` is not required, `image (build)` is a part).
- `docs/operations/testuitvoering.md`, `docs/operations/agent-doorloop.md`, the comments in `ci.yml`, a changelog fragment, `.kit/budget.json` (owner decision).

## Out of scope

- The starter: it has its own workflow. CodeQL, osv-scanner and check-core: short, and in their own workflows.
- Leaving out part of `gate:fast` on a docs-only PR.

## Test plan

- Unit: AC-1 to AC-5, AC-5 on a real temporary repository. AC-6 in the cage; AC-7 on the text of `ci.yml`.
- In the PR: this PR itself runs `full`. The first docs-only PR after the merge shows the `docs` lane on GitHub.

## Open questions

None.
