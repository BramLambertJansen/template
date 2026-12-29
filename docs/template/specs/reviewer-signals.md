---
status: approved
namespace: reviewer-signals
template: mini
---

# Reviewer answers every signal

## Goal

The reviewer answers every non-zero line of the `## Signals` block (spec `signals`) with `Omzeiling: geen` or
`signal file:line` (a line without measurement data: `not measured`, signal-answers/AC-15), and a real circumvention stays a blocking finding until the owner approves it in the PR; the block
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

Existing tests this changes (R-TEST-02), because lesson #410 lives only in the Tests bullet that AC-5 removes (the rail
`testChangeRisk`, `rails/hooks/lib/test-condition.mjs`, stays and keeps its own tests):

- `test/rails/review-checklists.test.ts:52`, review-checklists AC-2, drops `#410` from its lesson list;
- `test/docs/english-docs-operations-o.test.ts:93` (withdrawn), english-conversion-docs/AC-16, drops `#410` from `LESSONS`. The AC-16
  text (`docs/template/specs/english-conversion-docs.md:388`, "keeps `#395` to `#412`") stays true: both ends remain.

Room in `reviewer.md` (owner, 20 December 2026; the 3900-byte cap stays): the signals step is paid for by dropping text
that a check already enforces or the checklist already covers: the parenthesis
`` (`REVIEWER_COMMANDS`, `REVIEWER_READS` in `rails/hooks/lib/role-gate.mjs`) `` in the opening paragraph (the role gate
refuses anything else and names the reason), `; for `normen-vervallen.md` or English headings also Docs` in step 2 (the
risk class Docs of the checklist), and `; style: lint` in step 3. No other text of `reviewer.md` changes. The step does
not repeat that the signals do not replace the review; the checklist line says it (AC-4), deliberately, for the budget.

- **reviewer-signals/AC-1** — `.claude/agents/reviewer.md` has exactly one signals step, numbered `7.`, directly after
  step 6 (steps 1 to 6 keep their numbers), with exactly this text (155 bytes with its newline; the cuts free 142 and
  17 bytes were free, so `reviewer.md` ends at 3896 bytes):
  ``7. Answer each non-zero `## Signals` line: `Omzeiling: geen` or `signal file:line`, blocking until the owner approves it in the PR (review-checklists.md).``
  Test: `test/rails/reviewer-signals.test.ts`
- **reviewer-signals/AC-2** — The signals step holds the words `blocking`, `owner` and `PR` (a `signal file:line`
  answer is blocking until the owner approves it in the PR). Test: `test/rails/reviewer-signals.test.ts`
- **reviewer-signals/AC-3** — The checklist has exactly one signals line; it holds the literals
  `` `Omzeiling: geen` ``, `` `signal file:line` ``, ``spec `signals` `` (where non-zero is defined), `unreadable`,
  `unknown`, `blocking`, `owner`, `approving review on the head` and `` `pnpm pr:merge` ``: a real circumvention stays
  blocking until the owner's approving review on the head (spec signal-answers/AC-11), and the main session runs
  `pnpm pr:merge` only after that.
  Test: `test/rails/reviewer-signals.test.ts`
- **reviewer-signals/AC-4** — The signals line says the signals do not replace the review and names `R-WORK-17` or
  `R-ROLE-05`. Test: `test/rails/reviewer-signals.test.ts`
- **reviewer-signals/AC-5** — The manual evasion list is gone from the checklist: it holds none of the literals
  `Spot as a skip yourself`, `testChangeRisk`, `test-condition.mjs`, `test.extend`, `net equal count` and `#424`. Test:
  `test/rails/reviewer-signals.test.ts`
- **reviewer-signals/AC-6** — In the paragraph on the review package in `docs/operations/agent-walkthrough.md` (the one
  signals/AC-13 finds), the sentence "The reviewer judges every non-zero line." is replaced by one that says the reviewer
  answers every non-zero line with `` `Omzeiling: geen` `` or `` `signal file:line` `` (R-WORK-15); the words signals/AC-13
  pins (counts … not findings, `refused then retried`, `friction.mjs`) stay. Test: `test/rails/reviewer-signals.test.ts`
- **reviewer-signals/AC-7** — `.claude/agents/reviewer.md` no longer holds `REVIEWER_COMMANDS`, `normen-vervallen.md` or
  `style: lint` (the cuts above). Test: `test/rails/reviewer-signals.test.ts`

AC-5 and AC-7 are absence tests: they run via `expectAbsent` (`rails/afwezigheid`, #402). Without the step-2 clause the
reviewer walks the Docs list for a `normen-vervallen.md` or heading change when it classes that diff as Docs; the Docs
list itself names both cases (`docs/operations/review-checklists.md`, "Docs and instructions").

The byte limits stay as they are and are proven by the existing tests: `reviewer.md` at most 3900 bytes
(review-checklists AC-3), the checklist at most 4600 bytes with its eight headings (review-checklists AC-1).

Out of scope (follow-ups): a SubagentStop check that the report answers every non-zero line
(`reviewerStop` in `rails/hooks/lib/workflow.mjs`, with the answer word in the `reviewReport` concept of
`rails/hooks/lib/bilingual.mjs`); `pnpm pr:merge` refusing a PR with an unapproved circumvention; measuring "signals
answered" per run (§4 step 10); the intro line of the block (`scripts/kit/signals.mjs`, signals/AC-1, "the reviewer
judges each non-zero line") naming the two answers; the English form of the answer word (its own phase, like `## Bevindingen`).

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
  approves it; only then the main session runs `pnpm pr:merge` (owner, 20 December 2026). Narrowed by spec
  `signal-answers` (owner, 20 December 2026): only the owner's approving review on the head counts, as `pnpm pr:merge`
  checks.
- **OV-5 ✅ decided** — Byte budget of `reviewer.md`: keep the 3900-byte cap and drop the three enforced or duplicated
  phrases named above, rather than raise the cap to 4100 (owner, 20 December 2026).
