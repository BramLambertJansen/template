---
status: proposed
namespace: reviewer-signals
template: mini
---

# Reviewer answers every signal

## Goal

The reviewer answers every non-zero line of the `## Signals` block (spec `signals`) with `Omzeiling: geen` or
`signal file:line`, and a real circumvention stays a blocking finding until the owner approves it in the PR; the block
does not replace the review (R-WORK-17, R-ROLE-05), and the manual evasion list in
`docs/operations/review-checklists.md` goes now that the signals exist (framework-refactor D29, §4 step 10; ticket 23).

## Roles and who sees what

n/a — agent instructions and an operations doc; no app users. The `reviewer` agent reads `.claude/agents/reviewer.md`
and the checklist; the main session reads the report and does not run `pnpm pr:merge` while a circumvention is not
approved by the owner in the PR.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|

n/a — no routes.

## Copy the shape of

- `test/rails/review-checklists.test.ts` — sections per `##` heading of the checklist and the byte limits
- `test/hooks/agent-budget.test.ts` — reading a part of `.claude/agents/reviewer.md` and pinning its key words

## Acceptance criteria

Definitions: **non-zero** is the definition of spec `signals` (every value except `0`, `no`, `n/a (no code)` and
`not changed`; `unreadable` and `unknown (…)` count as non-zero). The **signals step** is the numbered step of
`.claude/agents/reviewer.md` (a line starting with a digit and `. `, before `## Spec review mode`) that contains
`## Signals`. The **signals line** is the bullet under "Way of working" in `docs/operations/review-checklists.md` that
contains `## Signals`.

Existing tests this changes (R-TEST-02): `test/rails/review-checklists.test.ts:52`, review-checklists AC-2, drops `#410`
from its lesson list, because lesson #410 lives only in the Tests bullet that AC-5 removes (the rail `testChangeRisk`,
`rails/hooks/lib/testvoorwaarde.mjs`, stays and keeps its own tests).

- **reviewer-signals/AC-1** — `.claude/agents/reviewer.md` has exactly one signals step; it names `` `## Signals` ``,
  the word `non-zero`, `` `Omzeiling: geen` ``, `` `signal file:line` `` and `review-checklists.md`. Test:
  `test/rails/reviewer-signals.test.ts` (new)
- **reviewer-signals/AC-2** — The signals step calls a real circumvention blocking and says it stays so until the owner
  approves it in the PR (the words `blocking`, `owner` and `PR`). Test: `test/rails/reviewer-signals.test.ts` (new)
- **reviewer-signals/AC-3** — The checklist has exactly one signals line; it names `` `Omzeiling: geen` ``,
  `` `signal file:line` ``, spec `signals` for the definition of non-zero, and that `unreadable` and `unknown` count as
  non-zero; that a real circumvention stays blocking until the owner approves it in a PR comment or review, and that the
  main session runs `pnpm pr:merge` only after that approval. Test: `test/rails/reviewer-signals.test.ts` (new)
- **reviewer-signals/AC-4** — The signals line says the signals do not replace the review and names `R-WORK-17` or
  `R-ROLE-05`. Test: `test/rails/reviewer-signals.test.ts` (new)
- **reviewer-signals/AC-5** — The manual evasion list is gone from the checklist: it holds none of `Spot as a skip
  yourself`, `testChangeRisk`, `test.extend` alias and `net equal count`. Test: `test/rails/reviewer-signals.test.ts`
  (new)
- **reviewer-signals/AC-6** — The paragraph on the review package in `docs/operations/agent-doorloop.md` that names
  `## Signals` says the reviewer answers every non-zero line with `` `Omzeiling: geen` `` or `` `signal file:line` ``
  (R-WORK-15). Test: `test/rails/reviewer-signals.test.ts` (new)

The byte limits stay as they are and are proven by the existing tests: `reviewer.md` at most 3900 bytes
(review-checklists AC-3), the checklist at most 4600 bytes with its eight headings (review-checklists AC-1).

Out of scope (follow-ups): a SubagentStop check that the report answers every non-zero line
(`reviewerStop` in `rails/hooks/lib/werkstraat.mjs`, with the answer word in the `reviewReport` concept of
`rails/hooks/lib/bilingual.mjs`); `pnpm pr:merge` refusing a PR with an unapproved circumvention; measuring "signals
answered" per run (§4 step 10); the English form of the answer word (its own phase, like `## Bevindingen`).

## Reuse and UX

n/a — no UI; the answer form is fixed in AC-1 and AC-3.

## Data changes (with grants)

n/a — no database.

## Open questions

- **OV-1 ✅ decided** — Enforcement: text and text tests now, the hook check is a follow-up (owner, 20 December 2026).
- **OV-2 ✅ decided** — Answer word literally `Omzeiling: geen` as in D29, as a code span (owner, 20 December 2026).
- **OV-3 ✅ decided** — The manual evasion list is the whole Tests bullet with `testChangeRisk` and "Spot as a skip
  yourself"; a changed test file always makes "tests changed" non-zero, so the reviewer still looks (owner, 20 December
  2026).
- **OV-4 ✅ decided** — Owner approval: a circumvention stays a blocking finding until an owner PR comment or review
  approves it; only then the main session runs `pnpm pr:merge` (owner, 20 December 2026).
