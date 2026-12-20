---
status: proposed
namespace: signal-answers
---

# Signal answers enforced

## Goal

The answers to the `## Signals` block (spec `signals`, spec `reviewer-signals`) are enforced instead of only asked for:
the review package names the two answers, the reviewer's SubagentStop gate refuses a report that leaves a non-zero line
unanswered and records how many were answered, the `## Retro` block shows those numbers, and `pnpm pr:merge` refuses a
PR whose description leaves a non-zero line unanswered or holds a circumvention without the owner's approving review on
the head (framework-refactor D29, §4 step 10; the follow-ups of spec `reviewer-signals`). One topic: enforcing the answer
of D29 (owner, 20 December 2026). The block and the gate do not replace the review (R-WORK-17, R-ROLE-05).

## Roles and who sees what

n/a — kit scripts, a hook and agent-facing docs; no app users. The reviewer's SubagentStop gate reads the review package
in `.reviewpakket/` of the worktree and writes one metrics line (counts only, rails/hooks/lib/meting.mjs). `pnpm pr:merge`
(main session) reads the PR description, the PR reviews and the review package. The owner approves a circumvention with
a GitHub review (`APPROVED`) on the head commit.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|

n/a — no routes.

## Integration

n/a — the only external reads are GitHub API reads through the existing `gh api` of `scripts/kit/pr-merge.mjs`.

## Copy the shape of

n/a — no app code, so no path from `docs/gouden-pad.md` applies. The kit shapes:

- `rails/hooks/lib/werkstraat.mjs` `reviewerStop` and `test/hooks/werkstraat-runnerbewijs.test.ts` — a reviewer gate on
  the report with fake `deps`
- `rails/hooks/rolhek.mjs` `recordRefusals` and `refusalRegel` in `rails/hooks/lib/meting.mjs` — a metrics line builder
  and an append that swallows every error
- `scripts/kit/pr-merge.mjs` `hardeRedenenVan` and `test/scripts/pr-merge-vloer.test.ts` — reasons read once with their
  own try/catch, a fake API per endpoint
- `scripts/kit/frictie.mjs` — reading the metrics directory for one branch

## Reuse and UX

n/a — no UI. Reused: `pakketSlug` and `branchVan` (`scripts/kit/reviewpakket.mjs`), `eersteGoedkeurder`
(`scripts/kit/codeowners.mjs`), the `reviewReport` concept of `rails/hooks/lib/bilingual.mjs`, `opslagmap` and
`basisVelden` of `rails/hooks/lib/meting.mjs`.

## Acceptance criteria

Definitions used below.

- A **signal line** is a line of the package between `## Signals` and the next `## ` heading that starts with `- ` (no
  indentation) and holds `: `; its **label** is the text between `- ` and the first `: `, its **value** the rest of the
  line (with any detail). Indented lockfile rows are no signal lines.
- A signal line is **non-zero** unless its value is exactly `0`, `no`, `n/a (no code)` or `not changed` (spec `signals`,
  "Non-zero"; a zero line never has a detail).
- An **answer** to a label is a line of the answering text (the reviewer's report, or the `## Signals` section of the PR
  description), outside fenced code blocks, that holds the label and, after it on the same line, either `Omzeiling: geen`
  or `Circumvention: none` (the pair added to the `reviewReport` concept, AC-3) or `signal <place>` with `<place>` a run
  of non-space characters, `:` and one or more digits (`signal src/a.ts:12`). A line with a `signal <place>` is a
  **circumvention** answer, also when it holds the other answer too.
- The **package of the head** is, among the files in `.reviewpakket/` named `<slug>-<head7>.md` or
  `<slug>-<head7>-fix-<sha7>.md` (as agent-samenvoegen/AC-15), the one modified last (on equal times: byte order of the
  name, last); none when the branch is detached, the head unreadable or no file matches.

Existing texts and tests this changes (R-TEST-02; the main session changes them, the role gate refuses the developer):

- signals/AC-1 (`docs/template/specs/signals.md`): the intro line becomes the one of AC-1 below;
  `test/scripts/signals.test.ts:159` pins the old line and gets the new one.
- retro/AC-3 (`docs/template/specs/retro.md`): the block gains the Signals line of AC-8 after the CI rounds line;
  `test/scripts/retro.test.ts:194` and the block of the next test (`0 sessions`, about line 205) gain that line.
- agent-samenvoegen/AC-16 (`docs/template/specs/agent-samenvoegen.md`): its text gains that `main()` also adds the
  reasons of signal-answers/AC-10; no test of AC-16 changes, because `landRedenen` itself does not change.

- **signal-answers/AC-1** — The intro line under `## Signals` is
  ``Counts over <from7>..<head7>, not findings; the reviewer answers each non-zero line with `Omzeiling: geen` or `signal file:line`. "refused then retried" covers the whole branch.``
  and the head comment of `scripts/kit/signals.mjs` says the same. Test: `test/scripts/signals.test.ts`
- **signal-answers/AC-2** — `rails/hooks/lib/signal-answers.mjs` (new, builtins only) exports `signalLines(packageText)`
  (the signal lines in order as `{ label, value }`; `[]` without a `## Signals` heading), `isNonZero(value)` and
  `answerCheck(packageText, answeringText)` returning `{ nonZero, unanswered, circumventions }`: the labels of the
  non-zero lines in package order, those without an answer, and per circumvention answer `{ label, place }` in package
  order (one per label, the first answer line). A fixture with all ten lines (three non-zero, one of them
  `unknown (detached HEAD)`, and lockfile rows below the last line) and a report that answers one with `Omzeiling: geen`,
  one with `Circumvention: none` inside a fenced block (does not count) and one with `signal test/a.test.ts:12` gives
  `nonZero` of three, `unanswered` the fenced one, one circumvention. `tests changed` answered on a line that only names
  `tests deleted` does not count. Test: `test/hooks/signal-answers.test.ts` (new)
- **signal-answers/AC-3** — The `reviewReport` concept of `rails/hooks/lib/bilingual.mjs` gains the pair
  `['Omzeiling: geen', 'Circumvention: none']`, with its row in `docs/glossary.md` (the existing reviewer report row or a
  new one) and its entry in `.kit/parser-keywords.json`; `signal-answers.mjs` reads both forms from the concept and holds
  neither literal itself. `pnpm ratchet` (channels `bilingual-table`, `parser-keywords`) stays green. Test:
  `test/hooks/signal-answers.test.ts` (new)
- **signal-answers/AC-4** — `reviewerStop`, after the heading check and before the runner evidence of spec `ci-bewijs`,
  reads the package of the head through a new optional `deps.pakket()` returning `{ name, text }` or `null` (the real deps
  in `rails/hooks/werkstraat.mjs` implement the definition above with the worktree root). When the report leaves a
  non-zero line unanswered it blocks with exactly
  ``Reviewer: answer every non-zero line of ## Signals in .reviewpakket/<name> on its own line: `<label>: Omzeiling: geen` or `<label>: signal <file>:<line>`. Unanswered: <labels joined with ", ">.``
  All answered, or no non-zero line: the gate goes on to the runner evidence as before. Test:
  `test/hooks/werkstraat-signal-answers.test.ts` (new)
- **signal-answers/AC-5** — Without a package of the head (`deps.pakket()` gives `null`) the gate does not block on
  signals and adds the notice (a `systemMessage`, not a block)
  `Reviewer: no review package for this head, so the Signals answers were not checked (run node scripts/kit/reviewpakket.mjs before the review).`
  next to any other outcome (a runner-evidence block keeps its reason). `deps` without `pakket` (callers from before this
  spec) skip the signals check without notice, so their tests do not change. Test:
  `test/hooks/werkstraat-signal-answers.test.ts` (new)
- **signal-answers/AC-6** — Every reviewer stop that passes the heading check, when `deps.pakket` exists, calls the new
  optional `deps.meet(line)` once with `signalsRegel(payload, counts, now)` from `rails/hooks/lib/meting.mjs`:
  `{ ...basisVelden, e: 'Signals', n, a, o, p }` with `n` the non-zero lines, `a` those answered, `o` the circumvention
  answers and `p` 1 with a package, 0 without (then `n`, `a`, `o` are 0); only these numbers, never labels, places or
  report text. Blocked stops are recorded too. The real `meet` appends the JSON line to the session file (`bestand`) and
  swallows every error, as `recordRefusals`. Test: `test/hooks/werkstraat-signal-answers.test.ts` (new)
- **signal-answers/AC-7** — `signalCounts(metingDir, branch)` in `scripts/kit/retro.mjs` (or a module it imports) sums the
  valid `Signals` lines of the branch (`b` equal to the branch; numbers that are not non-negative integers make a line
  invalid): `stops` (lines with `p` 1), `n`, `a`, `o` over those, and `withoutPackage` (lines with `p` 0). A null or missing
  directory gives all zeros. Test: `test/scripts/retro.test.ts`
- **signal-answers/AC-8** — `retroTekst` prints after the `CI rounds:` line an empty line and
  `Signals: <a> of <n> non-zero lines answered in <stops> reviewer stops, <o> as a circumvention; <withoutPackage> stops without a package`
  (retro/AC-3 changes; with no data: `Signals: 0 of 0 non-zero lines answered in 0 reviewer stops, 0 as a circumvention; 0 stops without a package`).
  Test: `test/scripts/retro.test.ts`
- **signal-answers/AC-9** — `signalReasons(packageText, body, reviews, { head, goedkeurder })` in
  `scripts/kit/pr-merge.mjs` is pure: `body` is the PR description (the answering text is its `## Signals` section, from
  that heading to the next `## ` heading; none without the heading), `reviews` the PR reviews as GitHub returns them. It
  gives no reason when `packageText` is `null` (AC-15 already refuses) or every non-zero line is answered and there is no
  circumvention answer. Otherwise, in this order:
  (a) unanswered lines: `the PR description does not answer every non-zero line of ## Signals (<labels>): copy the reviewer's answers under ## Signals`;
  (b) circumvention answers without a review whose `user.login` equals `goedkeurder` ignoring case, whose `state` is
  `APPROVED` and whose `commit_id` equals `head`:
  `a circumvention (<label> <place>, …) needs the owner's approving review on the head <head7>: the owner approves or lands it`.
  An approval on an older commit, by another login, or a later `CHANGES_REQUESTED` or `DISMISSED` review of the owner
  after the approval (the owner's last review on the head counts) gives reason (b). Test:
  `test/scripts/pr-merge-signals.test.ts` (new)
- **signal-answers/AC-10** — `main()` of `pr-merge.mjs` adds the reasons of `signalReasonsFrom(api, { repo, nummer, head,
  packageText })` after those of `landRedenen`: it reads the PR (`body`), its reviews (all pages, as the file list) and
  `goedkeurder` = `eersteGoedkeurder` of `.claude/gates.json` on the tip of main, each once; a read error, a missing body
  field or a missing goedkeurder gives only `the Signals answers or the reviews of the PR cannot be read: the owner lands it`.
  `packageText` is the text of the package of the head in the worktree, or `null`. The temporary exception
  (`TIJDELIJK_TOT`) never lifts these reasons. Any reason: no write action. Test: `test/scripts/pr-merge-signals.test.ts` (new)
- **signal-answers/AC-11** — `.github/pull_request_template.md` has a `## Signals` heading after `## Evidence` with a
  comment saying: copy the reviewer's answer per non-zero line of the package (`<label>: Omzeiling: geen` or
  `<label>: signal <file>:<line>`); a circumvention needs the owner's approving review on the head before `pnpm pr:merge`.
  `docs/operations/agent-doorloop.md`, in the paragraph on the review package, says the SubagentStop gate checks the
  answers and that the main session copies them under `## Signals` in the PR description, which `pnpm pr:merge` checks.
  Test: `test/rails/signal-answers-docs.test.ts` (new)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Report answers in English (`Circumvention: none`) | counts as an answer (AC-2, AC-3) | n/a |
| Answer inside a fenced code block | does not count (AC-2) | n/a |
| Several packages of the head (full and fix) | the one modified last (Definitions) | n/a |
| Detached HEAD | no package: notice, no block (AC-5) | n/a |
| All lines zero | no answer needed; no `## Signals` section needed in the PR (AC-4, AC-9) | n/a |
| Owner approved, then a new push | the approval is on an older commit: reason (b) (AC-9) | n/a |
| PR on an owner path | the owner lands it anyway; pr:merge refuses for other reasons first | n/a |

## Also affects

- The reviewer's retries: a block costs one more reviewer turn; the block message names the missing labels so one retry
  suffices.
- `pnpm pr:merge` for every non-owner PR from now on needs the answers in the PR description when the package has a
  non-zero line ("refused then retried" is often non-zero).
- The `## Retro` block of every PR gains one line.

## Out of scope

- Reading the answers from anywhere but the report and the PR description; checking that the place of a circumvention
  answer exists.
- The English form `Circumvention: none` in `reviewer.md` and the checklist (its own phase; the readers accept it now).
- The `opleveren` skill text (`.claude/skills/`, owner edit); the PR template and agent-doorloop carry the step.

## Test plan

Unit tests only, with fake `deps` and a fake GitHub API per endpoint, a temporary metrics directory for AC-7; no mocks of
git in `signals.test.ts` (as today). `pnpm ratchet` proves AC-3's glossary and parser-keyword entries.

## Open questions

- **OV-1 ✅ decided** — Answer word: a bilingual pair in `reviewReport` (owner, 20 December 2026).
- **OV-2 ✅ decided** — No package: no block, a notice and a metrics line with `p` 0 (owner, 20 December 2026).
- **OV-3 ✅ decided** — pr:merge reads the answers under `## Signals` in the PR description and wants an `APPROVED`
  review of the owner on the head for a circumvention (owner, 20 December 2026).
- **OV-4 ✅ decided** — All follow-ups in one PR, as one topic: enforcing the answer of D29 (owner, 20 December 2026).
- **OV-5 ✅ decided** — Risk work: a separate tester before the developer; the main session writes the spec, no
  architect (owner, 20 December 2026).
