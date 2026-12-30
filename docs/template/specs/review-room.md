---
status: approved
namespace: review-room
---

# More room for the reviewer and the extra readers

Route: ultra (agent instructions of the reviewer and the readers, R-WORK-04). Not `words only`: a limit gets looser and `maxTurns` is a
setting (`.claude/review/README.md`, "Words only"), so the tester changes the tests before the build. The owner lands the PR.

## Goal

The reviewer and the two extra readers can read a whole ultra diff. In the first trial build of an app (an ultra change, 3 hours of work)
all three used up their tool calls and left parts of the diff unread. The owner chose more room on 29 December 2026.

| Limit | Files | Now | Becomes |
|---|---|---|---|
| Budget of the reviewer | `.claude/agents/reviewer.md`, `starter/.claude/agents/reviewer.md` | 25 tool calls | 50 tool calls |
| `maxTurns` of the reviewer | the same two | 40 | 80 |
| Budget of a reader | `.claude/review/hollow-tests.md`, `.claude/review/swallowed-errors.md` | 20 tool calls | 40 tool calls |

Only these numbers change; every word around them stays. A turn is not a tool call: with one call per turn, 40 turns would end the run
before the report. 80 leaves 30 turns above the 50 calls.

**Small work still stops when it is done.** The texts already say so: "max" and "at most" name a ceiling, and each text ends in a report
after a fixed list of things to look at. No words are added; the template file has 8 bytes left under its cap (3,892 of 3,900), so extra words would cost a rule.

## Roles and who sees what

The agent `reviewer` and the two readers (`Explore`) get more room, in the template and in apps. What they may read, write or decide does not change. The two briefs
exist once: `.kit/starter.json` lists `.claude/review`, so apps get the same files. The reviewer has its own file in `starter/`. Apps get both with their next kit update.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no routes.

## Integration

n/a — no external service.

## Copy the shape of

- `test/hooks/agent-budget.test.ts` — `budgetParagraph()`: checks the number and key words in the budget paragraph, no whole sentences (R-TEST-02), except the ceiling and the duty to name what was not checked

## Reuse and UX

n/a — no UI. Existing tests are reused; there is no new test file.

## Acceptance criteria

- **review-room/AC-1** — The paragraph that starts with `Budget:` in each of the two reviewer files names `50 tool calls`, `skeleton` and `not checked`. Test: `test/hooks/agent-budget.test.ts`
- **review-room/AC-2** — `maxTurns` in the frontmatter of each of the two reviewer files is 80. Test: `test/hooks/agent-budget.test.ts`
- **review-room/AC-3** — Each of the two reader briefs names `40 tool calls`, and still says to name what was not checked when the calls run out. Test: `test/rails/sharper-reviewer.test.ts`
- **review-room/AC-4** — The brief review keeps its cap of 10 calls in both reviewer files. Green at once: the text already stands there. Test: `test/hooks/agent-budget.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The diff is too large for the new room too | as now: deliver, and name what was not checked; the reviewer covers what a reader left | n/a |

## Also affects

Every place that names the numbers, found with `git grep` on `tool calls`, `toolcalls`, `maxTurns` and the numbers next to "calls" and "turns":

| Place | Change or leave |
|---|---|
| `test/hooks/agent-budget.test.ts`, test agents-leveren/AC-12 | change: title and pattern 25 → 50 |
| the same file, the sample "red without a budget paragraph" | leave: made-up text, the number plays no part |
| `test/rails/sharper-reviewer.test.ts`, test AC-9 | change: pattern 20 → 40 |
| `test/rails/shared-agents.test.ts` and spec `shared-agents` AC-7 | leave: `maxTurns` 40 there is the architect's; the reviewer is not in that table |
| spec `agents-leveren`, AC-12 and the edge case "Reviewer has not seen everything" | change: 25 → 50 |
| spec `agents-leveren`, point 1c (the Dutch line) and finding 7 (`maxTurns: 40`) and OV-7 (the decision on a hook) | leave: history, what was written and found then |
| spec `sharper-reviewer`, "The two briefs" | change: 20 → 40; its AC-9 says "the budget" without a number and stays |
| spec `reviewer-verdict`, the table of cuts | leave: history of that PR |
| `docs/plans/backlog/starter-design.md`, row `reviewer` ("budget 25 calls") | leave: a design from before the build, marked as reference |
| `docs/operations/token-baseline.md`, "Cost" | leave: names no number; whether two ultra changes fit in 50 calls is not measured |
| `docs/template-changelog.md` (25 tool calls) | leave: a released section never changes |
| `.claude/review/README.md`, `plugins/evals/reviewer/tasks.md` | leave: they name no number |

No corpus or fixture holds these texts. New: the fragment `docs/template-changelog.d/claude-project-thread-eecn05-2.md` (`soort: gewijzigd`), because the name without a suffix
is already on `main`. It has no "Bij een update": an app has nothing to do. No ADR: no provider, auth model, money or integration.

## Out of scope

- A new rule, a size threshold, or splitting a large diff over more readers.
- The budgets and `maxTurns` of the architect, developer and tester.
- A `maxTurns` for the readers: they run as the built-in `Explore`, for which this repo sets none.

## Test plan

- First the tests: the two changed ones and AC-1 to AC-3 are red on the old numbers, AC-4 is green at once. The PR gives this spec as the reason for each changed test (R-TEST-02).
- `pnpm exec vitest run test/hooks/agent-budget.test.ts test/rails/sharper-reviewer.test.ts test/rails/shared-agents.test.ts test/rails/review-checklists.test.ts test/rails/reviewer-verdict-docs.test.ts`, then `pnpm ratchet`.
- Whether 50 and 40 are enough is not proven by a test. The next ultra review shows it: does a report still name unread parts, and how many calls did it use?

## Open questions

None. The owner decided the direction on 29 December 2026 and decides on these numbers by landing the PR.
