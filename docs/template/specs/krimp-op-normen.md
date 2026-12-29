---
status: approved # #439
namespace: krimp-op-normen
---

# Shrink check on norms

## Goal

No norm disappears from the rulebook unnoticed, not even in a small PR or with an inventory that can be filled with nothing ([ADR 0067](../adr/0067-krimp-op-normen.md)). Trigger: findings L1, L2 and L3 of the review of main on 2 November 2026. This spec replaces [leesbudget](leesbudget.md)/AC-6; the rest of leesbudget still applies.

## Roles and who sees what

n/a — `check-docs` and the reviewer agent; no app users.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no routes.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/reading-budget.mjs` — `krimpViolations` and `regelProblemen` (the current shrink check)
- `scripts/kit/check-docs.mjs` — violations that never enter the baseline

## Reuse and UX

n/a — no UI. A violation names per R-id or document what is missing or wrong and refers to `docs/normen-vervallen.md`.

## Acceptance criteria

- **krimp-op-normen/AC-1** — An R-id is defined in `docs/framework.md` when a line outside a code block and outside an HTML comment starts exactly with `- **R-<GROEP>-<n>**` or `- **R-<GROEP>-<n><letter>**` (one pattern, shared by `check-docs` and the shrink check). A line that looks like a definition (`- **R-` or `* **R-`) but does not match the pattern, or an R-id defined twice, makes `check-docs` red; a definition takes one line, and an indented continuation line directly below a definition is red as well. Every R-id that is defined at `git merge-base origin/main HEAD` and no longer in the worktree is listed in `docs/normen-vervallen.md` under `## docs/framework.md` as a list line `R-id → R-id` or `R-id → geschrapt: <reden>`. Otherwise `check-docs` is red, however many bytes the rulebook shrinks, with one violation per missing R-id.
  Test: `test/rails/shrink-on-norms.test.ts`
- **krimp-op-normen/AC-2** — A target is valid if it is `geschrapt: <reden>` with a reason of at least three words, or an R-id that is defined in the worktree, or an R-id that itself stands on the left of the list and through that chain ends at a defined R-id or a dropped one (`R-DOC-07 → R-DOC-12` and later `R-DOC-12 → geschrapt: …`). A violation is: an invalid target; an R-id on the left that is still defined in the worktree; the same R-id twice on the left; a circular reference.
  Test: `test/rails/shrink-on-norms.test.ts`
- **krimp-op-normen/AC-3** — If `docs/framework.md`, `AGENTS.md`, `CLAUDE.md`, a file in `.claude/rules/` or `docs/dod.md` shrinks by more than 20 % and at least 1 KB compared with the merge-base, `check-docs` is red, unless the diff adds to `docs/normen-vervallen.md` under `## <pad>` at least one new list line `<oude norm> → R-id` or `<oude norm> → geschrapt: <reden>`, with the target rules of AC-2; the heading may already exist. For `docs/framework.md` the lines from AC-1 count towards this. A heading `Normeninventaris` in another file no longer counts.
  Test: `test/rails/shrink-on-norms.test.ts`
- **krimp-op-normen/AC-4** — `docs/normen-vervallen.md` starts with an explanation: everything before the first `## ` heading, without list lines, code blocks or HTML comments. After that it holds only headings `## <pad>`, list lines `- <oud> → <doel>` and empty lines; a code block (```` ``` ```` or `~~~`), an HTML comment, an indented line or other text is a violation. It never shrinks: a line or heading that was at the merge-base and is now missing or reads differently is a violation. The path is in `.claude/gates.json` in `gates` and `voorReview`, just like `docs/framework.md`, and in `.github/CODEOWNERS`.
  Test: `test/rails/shrink-on-norms.test.ts`
- **krimp-op-normen/AC-5** — Violations from AC-1 to AC-4 inclusive never enter the baseline. A missing merge-base or `origin/main` is red locally and in CI (`docs:normen:geen-basis`, spec gate-basis), with the hint `git fetch origin main`. With an up-to-date `origin/main` local and CI are equal. Test: `test/rails/shrink-on-norms.test.ts`
- **krimp-op-normen/AC-6** — `check-docs` reports (without a violation) every R-id whose definition line in `docs/framework.md` changed compared with the merge-base; that is an extra signal. `docs/operations/review-checklists.md` and `.claude/agents/reviewer.md` ask, when the diff changes a definition line in `docs/framework.md` or touches `docs/normen-vervallen.md`: is the changed norm not hollowed out, does a moved norm sit in substance with the new R-id, is the reason for dropping acceptable, and is no norm missing that stood only in the text (without an R-id). The PR template asks under "Bewijs" which R-ids were withdrawn or changed. The byte limits of `test/rails/review-checklists.test.ts` still apply.
  Test: `test/rails/shrink-on-norms.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| One R-id dropped in a PR that makes the rulebook grow | red without a line on the list (AC-1) | n/a |
| R-id renumbered (`R-DOC-07` becomes `R-DOC-12`), later `R-DOC-12` dropped | `R-DOC-07 → R-DOC-12`, then `R-DOC-12 → geschrapt: …`; the old line stays valid through the chain (AC-2) | n/a |
| Two norms merged | both old R-ids to the new one | n/a |
| `alles → geschrapt: .`, a line for an R-id that still exists, a reason of one word | red (AC-2) | n/a |
| Heading `Normeninventaris` in a scratch file, or a list line in a code block or comment | does not count; in `normen-vervallen.md` red (AC-3, AC-4) | n/a |
| Definition in an HTML comment or code block in `framework.md` | does not count as defined (AC-1) | n/a |
| `* **R-DOC-07**` or `- **R-DOC-07 **` | red: looks like a definition but does not match (AC-1) | n/a |
| Text of an R-id hollowed out, the R-id stays | report (AC-6); the reviewer assesses it | n/a |
| `docs/framework.md` deleted or renamed | every R-id has disappeared; each is on the list | n/a |
| R-id disappears and comes back elsewhere in `framework.md` in the same PR | no disappeared R-id; but a report if the text changed (AC-6) | n/a |
| Second shrink of `AGENTS.md` in a later PR | new lines under the existing heading `## AGENTS.md` (AC-3) | n/a |
| Shallow checkout in CI | red (AC-5) | n/a |

## Also affects

`scripts/kit/reading-budget.mjs` (`krimpViolations`, `inventarissen`, `regelProblemen`), `scripts/kit/check-docs.mjs` (the R-id check and `docsShrink` share the pattern of AC-1), `test/rails/reading-budget.test.ts` (shrink cases of leesbudget/AC-6 become cases of this spec; no cases removed without replacement, with the reason in the PR), `test/rails/reading-budget-instructions.test.ts` (leesbudget/AC-8 now names "Normeninventaris" in an R-DOC line; changes with the reason in the PR), `.claude/gates.json` and `.github/CODEOWNERS` (protected path), `docs/framework.md` R-DOC-07, `docs/template/specs/leesbudget.md`, `.github/pull_request_template.md`, `docs/operations/review-checklists.md`, `.claude/agents/reviewer.md`.

## Out of scope

Shrinking in steps below 20 % for the documents of AC-3 (stays the existing roadmap item); R-ids that are only named in other documents; a historical list of norms that were withdrawn before this spec.

## Test plan

Table tests in `test/rails/shrink-on-norms.test.ts` with fixtures for AC-1 to AC-5 inclusive, the report of AC-6 and every edge case. Every negative test fails on the current code (R-PRIN-04).

## Open questions

None. The choice for a fixed list instead of the PR text is in ADR 0067 (alternatives).
