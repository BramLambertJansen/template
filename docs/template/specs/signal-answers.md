---
status: approved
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
Where the project hooks do not run there is no measurement; on a docs-only PR the answer may then be "not measured"
(AC-15 to AC-18, [ADR 0123](../adr/0123-not-measured-on-docs-only-prs.md), lesson #1611).

## Roles and who sees what

n/a — kit scripts, a hook and agent-facing docs; no app users. The reviewer's SubagentStop gate reads the review package
in `.reviewpakket/` of the worktree and writes one metrics line (counts only, `rails/hooks/lib/meting.mjs`).
`pnpm pr:merge` (main session) reads the PR description, the PR reviews and the review package. The owner approves a
circumvention with a GitHub review (`APPROVED`) on the head commit.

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

n/a — no UI. Layering (R-CODE-01, `test/rails/guard-imports.test.ts`): a hook loads only `rails/hooks`, so the shared
pieces live in the new `rails/hooks/lib/signal-answers.mjs` and the kit scripts import them from there (as
`scripts/kit/reviewpakket.mjs` already imports from `rails/hooks/lib`). Moved there: `pakketSlug` (as `packageSlug`;
`reviewpakket.mjs` keeps exporting `pakketSlug` as that function, so agent-samenvoegen/AC-15 stays true). Also shared
there: `readHeadPackage` (AC-12), `branchFrom` (the branch rule, which `branchVan` now calls with the same behaviour)
and `signalsSection` (the section cut of `signalLines` and `pr-merge.mjs`). Reused: `pakketNamen` (unchanged), `eersteGoedkeurder` (`scripts/kit/codeowners.mjs`), the
`reviewReport` concept (`conceptOf`, `rails/hooks/lib/bilingual.mjs`), `basisVelden` and `bestand` of
`rails/hooks/lib/meting.mjs`. New identifiers are English (owner, 20 December 2026).

For AC-15 to AC-17: `isDocument` of `scripts/kit/docs-lane.mjs` (exported, not changed; no second classifier), and `alle` and
`padenVanBestand` in `pr-merge.mjs` for the file list. `voorwaarden` over `beoordeelMerge` is the shape for
`signalReasonsFrom` over `signalOutcomeFrom`.

## Acceptance criteria

Definitions used below.

- A **signal line** is a line of the package between `## Signals` and the next `## ` heading that starts with `- ` (no
  indentation) and holds `: `; its **label** is the text between `- ` and the first `: `, its **value** the rest of the
  line (with any detail). Indented lockfile rows are no signal lines.
- A signal line is **non-zero** unless its value is exactly `0`, `no`, `n/a (no code)` or `not changed` (spec `signals`,
  "Non-zero"; a zero line never has a detail).
- An **answer** to a label is a line of the answering text (the reviewer's report, or the `## Signals` section of the PR
  description), outside fenced code blocks (between two lines starting with three backticks), that holds the label and,
  after its first occurrence on that line, either the Dutch or the English word of the new `reviewReport` pair
  (`Omzeiling: geen`, `Circumvention: none`, AC-3) or `signal <place>`, with `<place>` a run of non-space characters, `:`
  and one or more digits (`signal src/a.ts:12`). An answer line with a `signal <place>` is a **circumvention** answer,
  also when it holds the other answer too.
- A **not-measured answer** to a label is a line of the answering text, outside fenced code blocks, that holds the label and,
  after its first occurrence on that line, the words `not measured` (exactly so, lower case). It is not an answer in the
  sense above: the label stays in `unanswered` and only AC-15 to AC-17 read it.
- The **head packages** of `(names, branch, head)` are the names `<packageSlug(branch)>-<head7>.md` and
  `<packageSlug(branch)>-<head7>-fix-<sha7>.md` (`<sha7>` seven lowercase hex characters), exactly the matcher of
  agent-samenvoegen/AC-15, with `branch` from the rule of `branchVan` (`git symbolic-ref --short -q HEAD`, `detached`
  when empty or failing) so a detached head matches `detached-<head7>.md`. The **package of the head** is the head
  package modified last; on equal modification times the one last in byte order of the name. None when there is no head
  package or the head is not 40 lowercase hex characters.

Existing texts and tests this changes (R-TEST-02; the main session changes them, the role gate refuses the developer):

- signals/AC-1 (`docs/template/specs/signals.md:62`): the intro line becomes the one of AC-1 below;
  `test/scripts/signals.test.ts:159` pins the old line and gets the new one.
- retro/AC-3 (`docs/template/specs/retro.md:78-110`, block at `:92-93`) and the retro edge case "No metrics directory"
  (`:139`): the block gains the Signals line of AC-8; `test/scripts/retro.test.ts` `fixtureBlock` (`:151-170`, asserted
  at `:182`) and the `0 sessions` block (`:194-211`) gain that line.
- agent-samenvoegen/AC-15 and AC-16 (`docs/template/specs/agent-samenvoegen.md`): AC-15 names `packageSlug` in
  `rails/hooks/lib/signal-answers.mjs`, re-exported as `pakketSlug`; AC-16 gains that `main()` also adds the reasons of
  signal-answers/AC-10. No test of AC-15 or AC-16 changes: `reviewRedenen` and `landRedenen` keep their behaviour.
- agent-samenvoegen/AC-16 again (22 December 2026): `main()` runs `landVerdict` (AC-17 here), which holds `landRedenen` and
  adds the Signals reasons; no test of it changes.
- the goal of `reviewer-signals` (`docs/template/specs/reviewer-signals.md:10`): names the third answer of AC-15.
- reviewer-signals/AC-3 and OV-4 (`docs/template/specs/reviewer-signals.md:65`, `:108`): the owner's approval of a
  circumvention is the approving review on the head (AC-11 here, owner, 20 December 2026), no longer "a PR comment or
  review"; `test/rails/reviewer-signals.test.ts:66` pins the old phrase and gets `approving review on the head`.
- `test/scripts/fixtures/english-conversion/strings/l.json` (withdrawn) keeps the new Dutch parser literals (`Omzeiling: geen`, the
  `meting.mjs` import paths), so the part L strings test stays green.
- signal-answers/AC-15 to AC-17 (OV-11, 22 December 2026): `Circumvention: none` no longer answers the unmeasured value. In
  `test/hooks/signal-not-measured.test.ts` two refused cases become accepted ones; in
  `test/scripts/pr-merge-not-measured.test.ts` three cases that need an answered line use a measured count.

Code text that changes with it (no test pins it): the head comment of `scripts/kit/signals.mjs` and the help text of
`scripts/kit/retro.mjs` (it lists the block lines).

- **signal-answers/AC-1** — The intro line under `## Signals` is
  ``Counts over <from7>..<head7>, not findings; the reviewer answers each non-zero line with `Omzeiling: geen` or `signal file:line`. "guard files touched" and "refused then retried" cover the whole branch.``
  `scripts/kit/signals.mjs` builds the Dutch answer word from the `reviewReport` concept, not as a literal. The intro
  shows the Dutch form because `reviewer.md` does until its English phase; messages to agents (AC-5) and the PR template
  (AC-11) name the English form, as the existing reviewer messages do; both forms are answers. Test:
  `test/scripts/signals.test.ts`
- **signal-answers/AC-2** — `rails/hooks/lib/signal-answers.mjs` (new, imports only builtins and `./bilingual.mjs`)
  exports `signalLines(packageText)` (the signal lines in order as `{ label, value }`; `[]` without a `## Signals`
  heading), `isNonZero(value)` and `answerCheck(packageText, answeringText)` returning
  `{ nonZero, unanswered, circumventions }`: the labels of the non-zero lines in package order, those without an answer
  in package order, and per label with a circumvention answer one `{ label, place }`, from its first circumvention answer
  line, in package order. Fixture: ten lines with four non-zero (one `unknown (detached HEAD)`) and lockfile rows
  below the last line; a report that answers them in reverse package order, one with `Omzeiling: geen`, one with
  `Circumvention: none` only inside a fenced block (does not count), two with `signal <place>` where one label has two
  circumvention lines (`signal b.ts:2` first, `signal a.ts:1` second). It gives `nonZero` in package order, `unanswered`
  the fenced one, and two circumventions in package order with the first place of each. `tests changed` answered on a
  line that only names `tests deleted` does not count; an answering text equal to the intro line of AC-1 answers no
  label. Test: `test/hooks/signal-answers.test.ts`
- **signal-answers/AC-3** — The `reviewReport` concept of `rails/hooks/lib/bilingual.mjs` gains the pair
  `['Omzeiling: geen', 'Circumvention: none']` as its last (fifth) pair, because `rails/hooks/lib/werkstraat.mjs` takes
  the first four by position; readers take the new pair by that position. With its words in the reviewer report row of `docs/glossary.md` (`:121`)
  and its entry in `.kit/parser-keywords.json` for `rails/hooks/lib/bilingual.mjs`. Every other file under
  `scripts/kit/` and `rails/hooks/` reads both forms through `conceptOf('reviewReport')` and holds neither literal, so no
  other parser-keyword entry is needed; `pnpm ratchet` (channels `bilingual-table`, `parser-keywords`) stays green. Test:
  `test/hooks/signal-answers.test.ts`
- **signal-answers/AC-4** — `signal-answers.mjs` exports `packageSlug(branch)` (every character outside `[A-Za-z0-9._-]`
  becomes `-`), `headPackages(names, branch, head)` and `pickPackage(entries)` (`entries` as `{ name, mtimeMs }`; it returns
  the newest entry, ties by byte order of the name, last; `null` for none), per the definitions. `reviewpakket.mjs` exports
  `pakketSlug` as `packageSlug`; `reviewRedenen` in `pr-merge.mjs` uses `headPackages`. Fixture for the tie: the
  entries `B-x.md`, `b-x.md`, `a-x.md` in exactly that order with equal times give `b-x.md` (first seen gives `B-x.md`,
  last seen `a-x.md`, the last by `localeCompare` `B-x.md`; only byte order gives `b-x.md`). Test: `test/hooks/signal-answers.test.ts`
- **signal-answers/AC-5** — `reviewerStop`, after the heading check and before the runner evidence of spec `ci-bewijs`,
  reads the package of the head through a new optional `deps.reviewPackage()` returning `{ name, text }` or `null` (the
  real deps in `rails/hooks/werkstraat.mjs` implement it with `headPackages` and `pickPackage` on the worktree root, the
  branch by the rule of `branchVan` and `git rev-parse HEAD`). When the report leaves a non-zero line unanswered it
  blocks with exactly
  ``Reviewer: answer every non-zero line of ## Signals in .reviewpakket/<name> on its own line: `<label>: Circumvention: none` or `<label>: signal <file>:<line>`. Unanswered: <labels joined with ", ">.``
  (the answer word from the concept). All answered, or no non-zero line: the gate goes on to the runner evidence as
  before. Test: `test/hooks/werkstraat-signal-answers.test.ts`
- **signal-answers/AC-6** — After the heading check (a report without the heading is blocked as before, without notice),
  without a package of the head (`deps.reviewPackage()` gives `null`) the gate does not block on signals and adds the
  notice (a `systemMessage`, not a block)
  `Reviewer: no review package for this head, so the Signals answers were not checked (run node scripts/kit/reviewpakket.mjs --route "<route>: <reason>" before the review).`
  next to the outcome of the runner evidence (a runner-evidence block keeps its reason and gets the notice too). `deps`
  without `reviewPackage` (callers from before this spec) skip the signals check without notice and without a metrics
  line, so their tests and recorded `calls` do not change. The verdict check of reviewer-verdict/AC-2 to AC-6 comes after
  both; its message goes behind this notice. Only a `blocked` verdict is recorded before them (reviewer-verdict/AC-7). Test: `test/hooks/werkstraat-signal-answers.test.ts`
- **signal-answers/AC-7** — Every reviewer stop that passes the heading check, when `deps.reviewPackage` exists, calls
  the new optional `deps.record(line)` once with `signalsLine(payload, counts, now)` from `rails/hooks/lib/meting.mjs`:
  `{ ...basisVelden, e: 'Signals', n, ans, o, p }` with `n` the non-zero lines, `ans` those answered (not `a`, which is
  the agent type of every metrics line), `o` the labels with a circumvention answer and `p` 1 with a package, 0 without (then `n`, `ans`, `o` are 0); only these numbers, never labels,
  places or report text. Blocked stops are recorded too, so a retry counts again (owner, 20 December 2026). The real
  `record` appends the JSON line to the session file (`bestand(payload, env)`) and swallows every error, as
  `recordRefusals`. Test: `test/hooks/werkstraat-signal-answers.test.ts`
- **signal-answers/AC-8** — `signalCounts(metingDir, branch)` in `scripts/kit/retro.mjs` (or a module it imports) sums
  over the valid `Signals` lines of the branch (`b` equal to the branch; `n`, `ans`, `o`, `p` non-negative integers, `p` 0
  or 1, `ans` and `o` at most `n`; anything else makes a line invalid): `stops` (lines with `p` 1), `n`, `a` (the sum of
  `ans`), `o` over those, and `withoutPackage` (lines with `p` 0). A null or missing directory gives all zeros. `retro()` returns it as
  `signals`, and `retroTekst` prints, between the `CI rounds:` line and the friction block, an empty line and
  `Signals: <a> of <n> non-zero lines answered, <o> as a circumvention, summed over <stops> reviewer stops; <withoutPackage> stops without a package`
  so the block reads, from the CI rounds line on (Test: `test/scripts/retro-signals.test.ts`):

  ````text
  CI rounds: <n or unknown> (gh runs of the branch in the session windows, one round per head SHA)

  Signals: <a> of <n> non-zero lines answered, <o> as a circumvention, summed over <stops> reviewer stops; <withoutPackage> stops without a package

  ```text
  <frictieTekst(friction, branch), without its last newline>
  ```
  ````

  With no data the line is
  `Signals: 0 of 0 non-zero lines answered, 0 as a circumvention, summed over 0 reviewer stops; 0 stops without a package`.
  A fixture with an invalid line, a line of another branch, a blocked and an answered stop and one stop with `p` 0 gives
  the expected sums. Test: `test/scripts/retro-signals.test.ts`
- **signal-answers/AC-9** — `signalReasons(packageText, body, { reviews, head, approver })` in `scripts/kit/pr-merge.mjs`
  (three parameters, R-CODE-02; no rest parameter) is pure: `body` is the PR description (`null` counts as `''`); the answering text is its `## Signals` section, from
  that heading line to the next `## ` heading (none without the heading); `reviews` the PR reviews as GitHub returns
  them. It gives no reason when `packageText` is `null` (agent-samenvoegen/AC-15 refuses then, with the same matcher) or
  every non-zero line is answered and there is no circumvention answer. Otherwise, in this order (the third object also takes
  `docsOnly`, which takes not-measured labels out of (a) and can add a reason between (a) and (b): AC-16):
  (a) unanswered lines:
  `the PR description does not answer every non-zero line of ## Signals (<labels joined with ", ">): copy the reviewer's answers under ## Signals`;
  (b) circumvention answers while the owner's deciding review is not `APPROVED`:
  `a circumvention (<label> <place>, … joined with ", ">) needs the owner's approving review on the head <head7>: the owner approves or lands it`.
  The owner's **deciding review** is, among the reviews whose `user.login` equals `approver` ignoring case and whose
  `commit_id` equals `head`, leaving out `COMMENTED` and `PENDING`, the one with the latest `submitted_at` (ties: the
  later one in the array); none gives reason (b) (owner, 20 December 2026). Fixtures: an approval on an older commit, by
  another login, an approval followed by a `COMMENTED` review (no reason), an approval followed by `CHANGES_REQUESTED`
  (reason), a `DISMISSED` approval (reason), and a pair whose array order and `submitted_at` order disagree. Test:
  `test/scripts/pr-merge-signals.test.ts`
- **signal-answers/AC-10** — `main()` of `pr-merge.mjs` adds (through `landVerdict`, AC-17), after the reasons of `landRedenen`, those of
  `signalOutcomeFrom` (AC-17): it reads the PR (`body`), its reviews (all pages, as the
  file list of agent-samenvoegen/AC-3) and `approver` = `eersteGoedkeurder` of `.claude/gates.json` on the tip of main,
  each once; the file list of the PR only in the case of AC-17. A read error, a PR without a `body` key or with a `body` that is neither a string nor `null`, an unreadable
  review list or no approver gives only
  `the Signals answers or the reviews of the PR cannot be read: the owner lands it`. `packageText` comes from
  `readHeadPackage` (AC-12) on `.reviewpakket/` of the worktree, `branchVan` and the local head: its `text`, or `null`
  without a head package; `undefined` (unreadable) gives the unreadable reason above. The temporary exception (`TIJDELIJK_TOT`) never lifts these reasons. Any reason: no write
  action. Test: `test/scripts/pr-merge-signals.test.ts`
- **signal-answers/AC-11** — `.github/pull_request_template.md` has a `## Signals` heading after `## Evidence` with a
  comment saying: copy the reviewer's answer per non-zero line of the package, one line each
  (`<label>: Circumvention: none` or `<label>: signal <file>:<line>`; the Dutch form is read too); a circumvention needs
  the owner's approving review on the head first. `docs/operations/agent-doorloop.md`, in the paragraph on the review
  package, says the SubagentStop gate checks the answers and that the main session copies them under `## Signals` in the
  PR description, which `pnpm pr:merge` checks. `docs/operations/review-checklists.md` ("Way of working") says a
  circumvention stays blocking until the owner's approving review on the head, as `pnpm pr:merge` checks (it said "a PR
  comment or review"). Test: `test/rails/signal-answers-docs.test.ts`
- **signal-answers/AC-12** — `readHeadPackage(dir, branch, head)` in `rails/hooks/lib/signal-answers.mjs` (builtins
  `node:fs` and `node:path` only) reads the package of the head from the folder `dir`: `{ name, text }`; `null` when
  `dir` does not exist or holds no head package; `undefined` when `dir` cannot be listed for another reason or the
  chosen package cannot be stat'ed or read (for example a directory with a package name). `pr-merge.mjs` (AC-10) and the
  real `reviewPackage` of `rails/hooks/werkstraat.mjs` (AC-5; `undefined` counts as `null` there, so the stop gives the
  notice of AC-6) both use it; the branch in the hook comes from one helper with the rule of `branchVan`, not a copy.
  Fixtures in a temporary folder: no folder, a folder without a head package, two head packages with different times
  (the newer), and a directory named as the only head package (`undefined`). Test: `test/hooks/signal-answers.test.ts`
- **signal-answers/AC-13** — The real hook, run as `node rails/hooks/werkstraat.mjs subagent-stop` on a temporary git
  repository with a package of its head in `.reviewpakket/` and `METING_DIR` set to a temporary folder (as
  `test/hooks/werkstraat-script.test.ts` runs it), blocks a reviewer report that leaves a non-zero line unanswered with
  the reason of AC-5 and writes one `Signals` metrics line with `p` 1 to the session file; a report that answers every
  line is not blocked on signals. Test: `test/hooks/werkstraat-signal-answers-script.test.ts`
- **signal-answers/AC-14** — `parse` in `scripts/kit/meting.mjs` skips a `Signals` line as it skips a `Refusal` line
  (refusal-rule-id/AC-7), and the help text says so. A `Signals` line changes no number of `pnpm meting` (prompts,
  refusals, turns, owner messages, pushes, lead time and CI window, per branch, per key, per mode, per role, subagents):
  the overview of a metrics directory with and without such lines is equal, also with `--json`. `signalCounts` of
  `pnpm retro` still reads them (AC-8); its session windows and CI window, which go through `parse`, skip them as they
  skip `Refusal` lines. `docs/operations/agent-doorloop.md:343` says `pnpm meting` skips them. Test:
  `test/scripts/meting-signals.test.ts`
- **signal-answers/AC-15** — `rails/hooks/lib/signal-answers.mjs` exports the constants `RETRIED_LABEL`
  (`refused then retried`) and `NO_MEASUREMENT` (`unknown (no measurement data)`), which `scripts/kit/signals.mjs` uses for the
  line of signals/AC-9 (its output does not change), and `notMeasuredLabels(packageText, answeringText)`: `[RETRIED_LABEL]` when
  that label is non-zero in `answerCheck(…)`, its every non-zero line in the package has exactly that value, it has no
  circumvention answer, and it has a not-measured answer or one of the two answer words (`Circumvention: none`,
  `Omzeiling: geen`: without measurement there is no evidence for them, so they count as "not measured"), otherwise `[]`; no other label ever qualifies, also with that value (the decision is about this line only). `answerCheck` and its
  three keys do not change, so the SubagentStop gate (AC-5) does not either. Not in the result: a label with the value
  `unknown (detached HEAD)`, `unreadable`, `1 (r-x a k)` or `unknown (no measurement data) x`; a not-measured answer inside a
  fenced block, before the label, on a line that names another label only, or written `Not measured`; an answer word
  for a measured count or `unknown (detached HEAD)`; a label that also has a `signal <place>` (then reason (b) of AC-9 holds). Test: `test/hooks/signal-not-measured.test.ts`
- **signal-answers/AC-16** — The third object of `signalReasons` has an optional `docsOnly` (absent counts as `false`). The
  labels of `notMeasuredLabels` never appear in reason (a) of AC-9, which goes away when no other label is left. With
  `docsOnly` `true` they give no reason. Otherwise they give one reason of their own, after (a) and before (b):
  `not measured (<labels joined with ", ">) counts only on a docs-only PR without a lifted owner path or spec status line: the owner lands it`.
  So `Circumvention: none` for that value lands a docs-only PR with the line of AC-17 and refuses every other PR.
  `docsOnly` changes nothing else: another unanswered label still gives (a), a circumvention without the owner's approval (b).
  Test: `test/scripts/pr-merge-not-measured.test.ts`
- **signal-answers/AC-17** — `pr-merge.mjs` exports two functions; `main()` calls the second and holds no decision of its own.
  `signalOutcomeFrom(api, { repo, nummer, head, packageText, reliefAllowed })` returns `{ redenen, notities }` with the reads,
  reasons and unreadable reason of AC-10; `signalReasonsFrom` keeps its signature and returns its `redenen` without relief. Only when `reliefAllowed` is `true`
  (absent counts as `false`) and `notMeasuredLabels` is not empty (without a package it is), it reads the files of the PR once (all pages). `docsOnly`
  is `true` when that list is not empty and every `filename` and `previous_filename` passes `isDocument`. A read error, an item
  without `filename` or more than ten pages gives only the unreadable reason of AC-10. With `docsOnly` `true`, at least one
  such label and no reason left `notities` is the one line
  `NOT MEASURED (ADR 0123): <labels joined with ", ">; accepted because the PR changes only documents`, otherwise `[]`.
  `landVerdict(api, { repo, nummer, head, nu, branch, pakketten, packageText })` returns `{ redenen, notities }`: those of
  `landRedenen`, then those of `signalOutcomeFrom` with `reliefAllowed` `true` only when `landRedenen` returned no `notities`
  (the temporary exception lifted nothing). `packageText` `undefined` gives the unreadable reason of AC-10. With any
  reason `notities` is `[]`; `main()` prints them before the merge (that `main()` calls `landVerdict` is checked in the review:
  a forgotten call refuses). Fixtures on `signalOutcomeFrom` with `reliefAllowed` `true`: only `docs/plans/a.md` (no reason, one line); a second
  file `scripts/a.mjs` (example), `docs/operations/a.md`, `docs/a.png` or `README.md` (each: the reason of AC-16); a rename from `src/a.ts` (example) to `docs/a.md`; the
  one other file on page 2; an empty list (each: that reason). On `landVerdict`: `docs/plans/a.md` (no reason, one line) and an owner-path document such as `docs/template/adr/x.md` before `TIJDELIJK_TOT`
  (the reason of AC-16, although the owner path itself was lifted). Test: `test/scripts/pr-merge-not-measured.test.ts`
- **signal-answers/AC-18** — The docs name the third answer. The signals line of `docs/operations/review-checklists.md` ("Way of
  working") gains: `` `unknown (no measurement data)` is answered `<label>: not measured`, never `Omzeiling: geen` (ADR 0123).`` The file stays within its limit of 4600 bytes.
  The review package paragraph of `docs/operations/agent-doorloop.md` gains: ``Where the project hooks do not run, as in a cloud thread of a Project, "refused then retried" is `unknown (no measurement data)` and the answer is `refused then retried: not measured`: `pnpm pr:merge` accepts it only on a docs-only PR, otherwise the owner lands it (ADR 0123).``
  Line breaks in the texts are free. Test:
  `test/rails/signal-not-measured-docs.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Report answers in English (`Circumvention: none`) | counts as an answer (AC-2, AC-3) | n/a |
| Answer inside a fenced code block | does not count (AC-2) | n/a |
| Several packages of the head (full and fix) | the one modified last (Definitions, AC-4) | n/a |
| Detached head | package `detached-<head7>.md` checked like any other (Definitions) | n/a |
| All lines zero | no answer needed; no `## Signals` section needed in the PR, also with an empty description (AC-5, AC-9) | n/a |
| Owner approved, then a new push | the approval is on an older commit: reason (b) (AC-9) | n/a |
| Owner approved, then a comment review | the approval still decides (AC-9) | n/a |
| PR on an owner path | the owner lands it; `pnpm pr:merge` refuses for the path reasons too | n/a |
| Docs-only PR from a session without hooks, "not measured" in the description | lands, with the line of AC-17 | n/a |
| The same with one code file, or a file renamed from code to a document | refused with the reason of AC-16 | n/a |
| `Circumvention: none` for `unknown (no measurement data)` | `pnpm pr:merge` treats it as "not measured"; the SubagentStop gate still counts it as an answer (AC-15) | n/a |
| "not measured" for a measured count or `unknown (detached HEAD)` | reason (a): not an answer (AC-15) | n/a |
| Owner-path document while the temporary exception is active | the path is lifted, "not measured" is not: refused (AC-17) | n/a |
| Hooks run but there is no metrics directory (`METING_DIR` and `METRICS_DIR` both set) | the SubagentStop gate still blocks a report with "not measured" (AC-5): unset one of the two and make the package again | n/a |
| A symlink, executable file or submodule named `docs/x.md` | counts as a document here: the file list of GitHub has no modes; accepted (ADR 0123) | n/a |

## Also affects

- The reviewer's retries: a block costs one more reviewer turn; the block message names the missing labels so one retry
  suffices.
- `pnpm pr:merge` for every non-owner PR now needs the answers in the PR description when the package has a non-zero line
  ("refused then retried" is often non-zero).
- The `## Retro` block of every PR gains one line.
- AC-15 to AC-18: `scripts/kit/docs-lane.mjs` only exports `isDocument`; the CI lane does not change. Widening that predicate
  now widens this relief too. No test from before AC-15 changes: `answerCheck` keeps its three keys (compared with `toEqual` in
  `test/hooks/signal-answers.test.ts`), and the file list is read only in the case of AC-17 (the exact list of calls in
  `test/scripts/pr-merge-signals.test.ts`). The build PR adds a fragment in `docs/template-changelog.d/`.

## Out of scope

- Reading the answers from anywhere but the report and the PR description; checking that the place of a circumvention
  answer exists.
- The English form in `reviewer.md` and the checklist (its own phase; the readers accept it now).
- The `opleveren` skill text (`.claude/skills/`, owner edit); the PR template and agent-doorloop carry the step.
- The comment in `.github/pull_request_template.md` (always ask the owner): it keeps naming the two usual answers; the third is in
  the checklist and agent-doorloop (AC-18).
- Running the hooks in a cloud thread of a Project, and "not measured" on a PR with code (ADR 0123, alternatives).
- `.claude/agents/reviewer.md`: it points to the checklist, which carries the third answer.
- An approver kept only in an app's `gates.app.json`: the approver comes from `.claude/gates.json` on main.

## Test plan

Unit tests with fake `deps` and a fake GitHub API per endpoint, a temporary metrics directory for AC-8. A test that runs
the real hook (`test/hooks/werkstraat-script.test.ts` shape) sets `METING_DIR` to a temporary directory. No test reads
source code with a regex (R-CODE-01). AC-15 to AC-18 get new test files; `landVerdict` runs on a fake API
with the endpoints of `test/scripts/pr-merge-tijdelijk.test.ts` plus `body`, the reviews and `.kit/floor.json`, with the paging of
`test/scripts/pr-merge-signals.test.ts`, and a date before and after `TIJDELIJK_TOT`. `pnpm ratchet` proves the glossary and parser-keyword entries of AC-3.

## Open questions

- **OV-1 ✅ decided** — Answer word: a bilingual pair in `reviewReport` (owner, 20 December 2026).
- **OV-2 ✅ decided** — No package: no block, a notice and a metrics line with `p` 0 (owner, 20 December 2026).
- **OV-3 ✅ decided** — pr:merge reads the answers under `## Signals` in the PR description and wants an `APPROVED`
  review of the owner on the head for a circumvention (owner, 20 December 2026).
- **OV-4 ✅ decided** — All follow-ups in one PR, as one topic: enforcing the answer of D29 (owner, 20 December 2026).
- **OV-5 ✅ decided** — Risk work: a separate tester before the developer; the main session writes the spec, no
  architect (owner, 20 December 2026).
- **OV-6 ✅ decided** — A `COMMENTED` or `PENDING` review after an approval does not cancel it (owner, 20 December 2026).
- **OV-7 ✅ decided** — Every reviewer stop is recorded, also a blocked one (owner, 20 December 2026).
- **OV-8 ✅ decided** — A detached head uses the same matcher as agent-samenvoegen/AC-15 (owner, 20 December 2026).
- **OV-9 ✅ decided** — New identifiers are English (owner, 20 December 2026).
- **OV-10 ✅ decided** — "Not measured" counts only on a docs-only PR; a PR with code from an unmeasured session stays with the
  owner (owner, 22 December 2026, ADR 0123).
- **OV-11 ✅ decided** — `Circumvention: none` without measurement counts as "not measured", so a PR with code is refused
  (owner, 22 December 2026).
