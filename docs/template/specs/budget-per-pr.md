---
status: approved
namespace: budget-per-pr
---

# Factory growth per PR

## Goal

`pnpm check:budget` compares the factory with the merge-base instead of with totals in a shared file, so two PRs can no
longer conflict on the budget or turn `main` red together (#1542), and tests, docs, specs and changelog fragments no
longer count (#1559). V6 stays the aim; this check makes growth visible per PR and does not cap the sum.

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| agent or Renovate | names growth on a `Factory-growth:` line in the PR body (Renovate: the note of minimum-route/AC-17) | treat that line as consent of the owner |
| owner | reads the line on the PRs that land through them | n/a |

The owner paths do not change (`node scripts/kit/facts.mjs pad <path>`). A PR no longer becomes owner-landed only because of the budget file.

## Data changes (with grants)

n/a: no database.

## Routes and error codes

n/a: no routes.

## Integration

n/a: no external service. CI already hands the PR body to the fast gates as `PR_BODY` (floor-gate/AC-4).

## Copy the shape of

- `scripts/kit/floor-gate.mjs`: compare with the base from `scripts/kit/base.mjs`, a line in the PR body, strict only for
  `pull_request`, a notice elsewhere.
- `test/rails/floor-gate.test.ts`: pure functions with fixtures, plus the CLI on a temporary git repo.

## Reuse and UX

n/a: no UI. Output, each line with the prefix `check:budget: `:

- `factory grows by <n> bytes, <m> files; name it in the PR body on a line that starts with Factory-growth: and gives the reason`
- the five files that grow most, one per line
- when an agent is raised and nothing grows: `an agent is raised; name it in the PR body on a line that starts with Factory-growth: and gives the reason`
- when the body already declares growth, both lines above end in `; the PR body declares it with a Factory-growth: line` instead of asking for it
- `<agent>: model <old> -> <new>` or `<agent>: effort <old> -> <new>` (`-` for an agent that is not on the base)
- `<file>: no longer counted but still there; not counted as shrinkage`
- `<agent>: unknown model "<value>"` or `<agent>: unknown effort "<value>"`
- outside a pull request the growth and agent lines start with `notice: `, except when preflight refuses growth that the body does not declare (pr-body-preflight/AC-1) (the lines about an unknown value do not: they
  are errors); in an app the growth, agent and unknown lines of `check:budget` do, in every event
- rows for the words of a skill and of all descriptions: spec [skill-size-credit](skill-size-credit.md)
- on a first commit: `nothing to compare: this is the first commit`
- without growth one line with the difference, which starts with `no growth: ` only when no agent is raised and no skill grows either

The same lines go to the job summary. `--json` and `--write` go; `--help` stays. No output, help text or PR template holds
a line that itself declares growth.

## Acceptance criteria

- **budget-per-pr/AC-1**: The counted set is every tracked file except product files (the manifest `.kit/starter.json` and
  `starter/`), `pnpm-lock.yaml`, `db/schema.snapshot.sql`, the floor files of floor-gate/AC-6, and everything under
  `test/`, `e2e/`, `db/tests/` and `docs/`. `docs/framework.md`, the binding rulebook, does count. A new top-level folder
  counts until it is excluded. Test: `test/rails/budget.test.ts`
- **budget-per-pr/AC-2**: Base side: paths, sizes, manifest, floor list and agent files from the git tree of the base of
  `scripts/kit/base.mjs`. Head side: the paths in the index with their size in the working tree; a path that is gone from
  disk counts as deleted, an untracked file does not count until it is added. Each side is classified with its own
  manifest and floor list, matched on paths (`files`, `rootFiles`, `trees` minus `exclude`) and never by walking the disk.
  A symlink measures the length of its target on both sides. A counted file of the base that still exists on the head but
  no longer counts there is no shrinkage. Test: `test/rails/budget.test.ts`
- **budget-per-pr/AC-3**: Net growth of the counted set in bytes or in files, a raised agent model or effort, and a skill
  that grows (skill-size-credit/AC-1) are errors on a pull request (`GITHUB_EVENT_NAME` is `pull_request`) unless `PR_BODY` declares growth; elsewhere they are
  notices with exit 0. An agent that is not on the base is a raise. A model or effort outside `MODEL_RANK` or
  `EFFORT_RANK` on the head is an error in the template, also outside a pull request, and no line covers it. Equal and
  shrinkage are green when no agent is raised and no skill grows.
  Test: `test/rails/budget.test.ts`
- **budget-per-pr/AC-4**: A body declares growth with a line `Factory-growth: <reason>` that may start with `- ` or `* ` and
  may end in `\r`. The literal `<reason>`, an empty reason, another spelling and a line inside an HTML comment declare
  nothing. The unchanged `.github/pull_request_template.md` and the output of the check itself, used as a body, declare
  nothing. Test: `test/rails/budget.test.ts`
- **budget-per-pr/AC-5**: In the template a base error of `base.mjs`, a git error, or a missing or unparseable manifest or
  floor list on either side exits 1; so does a `.claude/gates.json` that exists but cannot be parsed. A first commit
  (`basis` and `fout` both null) compares nothing and exits 0. In an app the check reports and exits 0.
  Test: `test/rails/budget.test.ts`
- **budget-per-pr/AC-6**: `.kit/budget.json` is gone, and a PR that changes a file with that name next to documents gets the
  lane `full`. Test: `test/scripts/docs-lane.test.ts`
- **budget-per-pr/AC-7**: `pnpm pr:preflight` prints the growth, agent and growing skill lines of the committed head, the ones about an
  unknown model or effort included, after its landing lines, so the line is in the PR body before the first CI run. An error in this measurement is one line
  on stderr and changes neither the conclusion nor the exit code. In the template, with a body file it exits 1 on growth that the body does not declare
  (spec pr-body-preflight). When preflight itself fails, nothing is measured. Test: `test/scripts/pr-preflight.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Two PRs that both grow the factory land one after the other | no conflict; each is compared with its own merge-base; `main` stays green | n/a |
| A PR moves code from `test/` to `scripts/` | growth of the counted set | n/a |
| A PR moves a script to `test/` or `docs/` | shrinkage: the old path is gone; the diff shows the move | n/a |
| A script is added to the manifest or the floor list | no shrinkage, a line of its own | n/a |
| The line is added to the PR body after CI ran | a rerun still sees the old body; a new push brings it in, as with `Floor-drop:` | n/a |
| An agent writes the line itself | the check is green; the line makes growth visible and is no consent | n/a |
| A push to `main` | a notice only | n/a |
| A docs-only PR without `docs/framework.md` | nothing counted, always green | n/a |
| A PR that is open when this lands and changed `.kit/budget.json` | one last conflict: take the deletion | n/a |
| The PR that builds this | the base still counts `.kit/budget.json`, so its removal is shrinkage of one file; the PR reports its growth without it | n/a |

## Also affects

- Code: `scripts/kit/gates.mjs` (description), `scripts/kit/docs-lane.mjs`, `scripts/kit/pr-preflight.mjs`, the comment at
  `PR_BODY` in `.github/workflows/ci.yml`, `.github/pull_request_template.md` (a hint in a comment).
- Rulebook: `docs/framework.md` (R-CI-08 names the file).
- Docs: `docs/operations/agent-walkthrough.md`, `docs/operations/running-tests.md`, ADR 0122 (names the exception), a
  changelog fragment that also corrects the fragment of the docs lane.
- Specs: `docs-lane` (AC-1, AC-4, the output reason, the rule on the file), `floor-list` (the budget sentence) and
  `floor-gate`: AC-6 becomes "`check:budget` is a fast gate without a CI step of its own, exempts the files that
  `.kit/floor.json` lists and the floor files (`.kit/floor.json`, `scripts/kit/floor.mjs`, `scripts/kit/floor-tests.mjs`,
  `scripts/kit/floor-gate.mjs`), exits 1 when the floor list cannot be read, and only reports in an app; when
  growth is red is in budget-per-pr/AC-3". Its edge rows and OV-2 point here. `agent-samenvoegen` AC-17 (preflight output).
- History stays as it is: `docs/operations/token-baseline.md`, the plans and older specs.

## Out of scope

- A ceiling on the total size: the net growth per PR is visible, the sum over PRs is not limited.
- The reading budgets (`pnpm reading-path`) and the baseline files of the ratchet.
- Agents in a subfolder of `.claude/agents/`: their model and effort are not compared, the same limit as before.

## Test plan

Risk work: the tester writes the tests first. The CLI tests run with an explicit environment, never with the
`GITHUB_EVENT_NAME` and `PR_BODY` of the job around them. The floor exemption is tested with a listed file outside the
excluded folders. By hand: replay the merges since 20 December 2026 and report how many would have needed the line.

Existing tests that change, because this spec replaces their behaviour (R-TEST-02):

- `test/rails/budget.test.ts`: `compare`, `failing`, `render`, `BLOCKING` and the shape of `.kit/budget.json` go or follow
  the new functions; the fixtures no longer baseline with `--write` and no longer grow through `docs/` or `test/`; at least
  one test keeps the id `floor-gate/AC-6`.
- `test/scripts/docs-lane.test.ts`: the budget file next to documents becomes `full`, and the reason
  `only .kit/budget.json changed` goes.

## Open questions

- **OV-1 ✅ decided**: The check compares per PR with the merge-base; there are no shared totals any more. Scripts, checks and
  rules count; growth asks for one line with a reason in the PR (owner, 2026-12-22, over a ceiling with room and over only
  exempting changelog fragments).
