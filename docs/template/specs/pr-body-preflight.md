---
status: approved
namespace: pr-body-preflight
---

# Preflight reads the PR body

## Goal

Whoever opens a PR sees before it exists that required text is missing from the body, so the first CI run does not turn red on text.

Cause: 9 of the 20 really red heads in the last 60 merged PRs (#1725 to #1789) were text: 7 times a missing `Factory-growth:` line, 2 times a
brief that `check:brief` refuses. Route: ultra, because it changes the skill `deliver`, which guards the work (owner, 2026-12-26). No existing
check gets weaker.

## Roles and who sees what

n/a — a kit command for agents, no app users. The owner lands this change.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route.

## Integration

n/a — no external service and no network call.

## Copy the shape of

- `scripts/kit/brief-gate.mjs`: `main` reads a body file and gives `briefGate` a `read` function.
- `test/scripts/pr-preflight-route.test.ts`: the temporary repository, as template and as app.

## Reuse and UX

n/a — no screen. The command, from the repository root:

`pnpm pr:preflight [lite|full|ultra [<body-file>]]`

### Order with a body file (binding)

1. The argument list; wrong: the usage line (minimum-route/AC-3).
2. The body file; unreadable: AC-13.
3. The landing lines of today. When these fail, or there is nothing to land, it stops there as today and does not judge the body.
4. The growth lines, then the brief. A fault in one never skips the other. Any fault: exit 1.

### Output (verbatim)

| Case | Stream | Lines |
|---|---|---|
| growth refused | stdout | those of `check:budget` on a pull request: without `notice: `, ending in `name it in the PR body on a line that starts with Factory-growth: and gives the reason` |
| growth declared | stdout | with `notice: ` as today, ending in `the PR body declares it with a Factory-growth: line` |
| brief refused | stderr | each error as `check:brief` prints it, then `pr-preflight: test and spec files are read from the last commit, not from the working tree` |
| brief fine | stdout, last | the one line that `check:brief` prints, for example `check:brief: 3 done criteria, each with its test` |
| body file unreadable | stderr | `pr-preflight: <body-file>: cannot be read` |

### Shared code (binding)

- `budget.mjs` exports one function that says whether growth is refused, from the result, "is this the template" and "does the body declare it".
  `check()` and preflight both call it. Preflight reads the declaration with `declaresGrowth` and the lines with `growthLines` (parameter `declared`).
- `brief-gate.mjs` exports one function that gives the printed lines (escaped, with prefix) and whether they are errors, from a body and `read`.
  Its own `main` and preflight both call it. The output and exit code of `check:brief` do not change.
- Preflight's `read` gets the file from `HEAD` with `git cat-file blob HEAD:<path>`, without a shell; a failure is `null`. `briefGate` checks the
  path from the body before it calls `read` (`isTestPath`, `SPEC_PATH`), so nothing outside the repository is read.

### Skill text (binding)

`.claude/skills/deliver/pull-request.md` has 1 word of room (deliver/AC-11); this change adds no word and keeps the key texts of deliver row 10. Line 12
and line 28 stay. Lines 10 and 11 become:

```text
- After both succeeded: the PR template (`.github/pull_request_template.md`), the lesson search, `pnpm metrics --trend` and `pnpm reading-path`.
- The title and body files, complete except what only exists after CI. Next response: `pnpm pr:preflight <route> <body-file>`, its output in the body. Then the PR:
```

Line 27 becomes:

```text
3. **Preflight.** `pnpm pr:preflight <route> <body-file>` says who lands by path and refuses missing text (`pnpm check:brief <body-file>` included). Full with added or changed behavior is the owner's, also when it names the main session.
```

## Acceptance criteria

"Refuses" means exit 1 with the lines of "Output"; the landing lines are still on stdout. All in a temporary repository, through the command.

- **pr-body-preflight/AC-1** — Given the template and a committed factory that grows, when the body file has no `Factory-growth:` line, then it refuses. Test: `test/scripts/pr-preflight-body.test.ts`
- **pr-body-preflight/AC-2** — Given a raised agent and no factory growth, when the body has no such line, then it refuses. Test: `test/scripts/pr-preflight-body.test.ts`
- **pr-body-preflight/AC-3** — Given a growing skill and no factory growth, when the body has no such line, then it refuses. Test: `test/scripts/pr-preflight-body.test.ts`
- **pr-body-preflight/AC-4** — Given each case of AC-1 to AC-3, when the body has a valid line, then it exits 0 with the declared lines; a line inside an HTML
  comment does not count. Test: `test/scripts/pr-preflight-body.test.ts`
- **pr-body-preflight/AC-5** — Given the cases of AC-1 to AC-4 and AC-6, and one without growth, when `check:budget` runs on the same commit with
  `GITHUB_EVENT_NAME=pull_request` and that body in `PR_BODY`, then its exit code equals that of preflight. Test: `test/scripts/pr-preflight-body.test.ts`
- **pr-body-preflight/AC-6** — Given an app whose factory grows, when the body has no such line, then the growth line stands there with `notice: ` and it exits 0. Test: `test/scripts/pr-preflight-body.test.ts`
- **pr-body-preflight/AC-7** — Given growth that cannot be measured, then stderr has the one line of today (`pr-preflight: factory growth not measured: <cause>`) and it exits 0 with
  a good brief and 1 with a bad one. Test: `test/scripts/pr-preflight-body.test.ts`
- **pr-body-preflight/AC-8** — Given a brief that names a missing test file, or a test without that title, then it refuses, in the template and in an app. Test: `test/scripts/pr-preflight-body.test.ts`
- **pr-body-preflight/AC-9** — Given a brief whose test exists only in the working tree, then it refuses with `does not exist`; a committed test that is deleted only in the
  working tree still counts. Test: `test/scripts/pr-preflight-body.test.ts`
- **pr-body-preflight/AC-10** — Given a body with `Route: full` and a spec path instead of a brief, when that spec is not committed, then it refuses; once committed it
  exits 0. Test: `test/scripts/pr-preflight-body.test.ts`
- **pr-body-preflight/AC-11** — Given a brief whose every line has its committed test, then it exits 0 and the `check:brief` line is last on stdout. Test: `test/scripts/pr-preflight-body.test.ts`
- **pr-body-preflight/AC-12** — Given undeclared growth and a bad brief, then one run prints both faults and exits 1. Test: `test/scripts/pr-preflight-body.test.ts`
- **pr-body-preflight/AC-13** — Given a body file that is missing or a directory, then stdout is empty, stderr is exactly its one line and it exits 1, also without
  `origin/main`. Test: `test/scripts/pr-preflight-body.test.ts`
- **pr-body-preflight/AC-14** — Given the repository of AC-12, when preflight runs without a body file, with and without a route, then it exits 0, the growth lines have `notice: ` and ask for
  the line, and no line starts with `check:brief: `. Test: `test/scripts/pr-preflight-body.test.ts`
- **pr-body-preflight/AC-15** — Given no committed changes, also when the last commit on `main` made the factory grow, when the body has a bad brief, then stdout has only the `lands: nothing to land` line and it exits 0. Test: `test/scripts/pr-preflight-body.test.ts`
- **pr-body-preflight/AC-16** — In `pull-request.md` the three lines stand as under "Skill text"; under "Together in one response" the body files come before
  preflight, preflight before `pnpm pr:create`, and no line there runs preflight without `<body-file>`. Test: `test/scripts/pr-preflight-body.test.ts`
- **pr-body-preflight/AC-17** — Given declared growth, or growth in an app, when the brief is bad, then the growth lines keep `notice: `, the brief error is on stderr and it exits 1. Test: `test/scripts/pr-preflight-body.test.ts`
- **pr-body-preflight/AC-18** — Given undeclared growth, when the body file is empty, then it refuses the growth and stdout ends with `check:brief: no PR body, nothing to check`. Test: `test/scripts/pr-preflight-body.test.ts`
- **pr-body-preflight/AC-19** — Given an unknown agent model and no growth, when the body has a good brief, then the line about the model stands there and it exits 0. Test: `test/scripts/pr-preflight-body.test.ts`
- **pr-body-preflight/AC-20** — Given no `origin/main`, when the body has a bad brief, then stdout is empty, stderr has only the cause of today and it exits 1. Test: `test/scripts/pr-preflight-body.test.ts`
- **pr-body-preflight/AC-21** — Given a growing factory and a `.claude/gates.json` whose invalid `onderhoud` leaves open whether this is the template, when the body has a good brief, then stderr has one line that starts with
  `pr-preflight: .claude/gates.json` and it exits 1, and the brief is still judged; without a body file it exits 0 as today. Test: `test/scripts/pr-preflight-body.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A body file named `lite`, `full` or `ultra` | usage line; write it as `./full` | n/a |
| An empty body file | read as a body (AC-18) | n/a |
| A test file that is a symlink | `HEAD` gives the path it points to, so the title is missing and it refuses; the repository has none | n/a |
| The route argument differs from the `Route:` line | the argument decides the landing lines, the body whether a brief is needed; `pr:merge` judges the line | n/a |
| An unknown agent model or effort | printed as today, exit code unchanged (AC-19): no text in the body solves it | n/a |
| `main` moved on after the branch point | CI judges the branch together with `main`, preflight the head alone; CI stays leading | n/a |

## Also affects

- Specs, updated with this one: minimum-route/AC-3, agent-samenvoegen/AC-17, budget-per-pr/AC-7 and its output list, the output list of skill-size-credit, floor-gate (preflight "only prints" the floor shape), deliver row 10.
- Code: `scripts/kit/pr-preflight.mjs` (also its header: "informs and never blocks", usage), `scripts/kit/budget.mjs`, `scripts/kit/brief-gate.mjs`;
  `.kit/parser-keywords.json` when its check asks for it.
- Docs, by the developer: `docs/operations/recipes.md` ("What the owner must land": the command and "blocks nothing"),
  `docs/operations/agent-walkthrough.md` (the paragraphs on `check:budget` and `check:brief`), a changelog fragment.
- The skill, by the main session with the owner's approval: the sandbox and the role gate shield `.claude/skills/`.
- Existing tests (R-TEST-02): in `test/scripts/pr-preflight-route.test.ts` only `USAGE` changes, and refusal rows are added for a body file without a route
  and for a third argument. `test/rails/deliver-moved-rules.test.ts`, `test/rails/budget.test.ts` and `test/rails/brief-gate.test.ts` stay green unchanged.
- Checks: `pnpm ratchet`, `check:budget` (this PR grows the factory and carries the line).

## Out of scope

- `pr:create`: a project thread cannot use it when `scripts/` or `rails/` change and opens the PR with `gh api`.
- Growth that a later push adds, the `Floor-drop:` line, a missing or malformed `Route:` line (`pr:merge` refuses it), PRs of Renovate.
- The CI checks themselves; the starter, which ships none of these scripts.

## Test plan

- An AC with more than one case (AC-4, AC-5, AC-7 to AC-10, AC-13, AC-14, AC-17) gets a test title per case.
- The tester writes the tests first. They all run the command, so no stub is needed.
- Run with `pnpm exec vitest run`: the new file, both existing preflight tests and the three `test/rails` files named above.
- The tests set or strip `PR_BODY` and `GITHUB_EVENT_NAME` themselves, because CI sets both.
- By hand: preflight on the body of this PR, once without its `Factory-growth:` line (exit 1) and once complete (exit 0).

## Open questions

n/a — none.
