# 14: Hand-over with fixed headings and a ledger that survives compaction

**What to build:** helpers hand over under fixed headings, and, as a trial, the consultant keeps a short ledger per branch,
so its context stays small and it picks up after a compaction from the ledger and `git log` instead of re-reading the
branch.

**Blocked by:** 07 (a lever changes only after the starting measurement, §4); part C also 11, because compacting near 130K on
a fixed load of 93K (before ticket 11) leaves too little room to work and would distort the spike

**Lands:** this ticket file: the main session. Parts A to D: the owner (`scripts/**`, `.claude/**`, `docs/operations/**`
and `docs/framework.md` are owner paths; check each with `node scripts/kit/feiten.mjs pad <pad>`). The hook change in
C touches `rails/hooks/**` (decision level `besluit-pr`): a decision PR first, and the ultra route, because it changes
a tool that guards the work (D13)

**Status:** A done; B built, its effort trial is done, the trial of a smaller model lapsed with D52; C rejected after the spike (#1656), so D lapses

**Source:** B3, §6 (small consultant context), §7 (`werkpakket`, context packets),
R-WORK-14, ADR 0057. Pattern: Superpowers `subagent-driven-development` (task brief, report file, ledger; MIT; external
sweep of 21 December 2026) and Pocock `handoff`

## Why

The consultant uses 73 to 84 % of the tokens of a run, with an average context of 141K to 146K (lite) and 251K (run 3)
against a target of at most 130K (`docs/operations/token-baseline.md`; plan §5). Every helper report and every dispatch
prompt stays in that context and is re-read on every later call. Expected gain, to be verified in part A:

- hand-over by file alone is small, an estimated 1 to 4 % of a task (a few reports of a few thousand tokens, re-read
  over the rest of the run); the context-mix measurement of 18 December found the rest of the context spread over many
  small reads (`docs/template/specs/context-mix.md`);
- the larger gain is part C: with a ledger an earlier compaction becomes safe, which lowers the average context itself.

Not in scope: a fresh subagent per plan step (Superpowers' per-task loop), because each helper reads its own load
again (41K to 66K per call in lite run 1); the consultant's model (stage E, D10).

## A. Measure first (no behaviour change)

- [x] `pnpm meting:tokens` also reports the size of the consultant's dispatch prompts (the `Agent` tool input), next to
  the existing `Agent <type>` rows of the main context mix
- [x] From the starting runs of 07: `Agent <type>` rows plus dispatch size as a share of the consultant's cache reads,
  written in the token baseline
- [x] Go or no-go for B: under 5 % of the consultant's cache reads, B shrinks to the brief file only. Outcome: 2.1 to
  2.8 %, so the full form is off (`docs/operations/token-baseline.md`, "Hand-over between the main
  session and its subagents"); the owner then dropped the brief file too, see part B

## B. Hand-over with fixed headings

Owner decision, 22 December 2026, after part A and a council discussion: fix the content, not the packaging. No brief
or report files, no generator and no hook; the ledger only as the trial of part C.

- [x] R-WORK-14 fixes the headings of a dispatch and of a report from `developer` and `tester`, in the message; both
  agent files name the report headings
- [x] A dispatch names the files to start from, what may change and the existing tests known to break; `developer` and
  `tester` stop and ask instead of guessing. In five of the six starting runs a helper reported a consequence
  outside its task, mostly an existing test or fixture that the change broke (final helper reports in the session events
  of PRs 1556, 1561, 1573, 1579 and 1580; none found in 1575)
- [x] `reviewer` keeps its form: read-only, `## Bevindingen` stays in its message because it is the gate

The heavier form comes back to the owner when one of these is seen on a real app (thresholds are a judgement, not measured):

- files: the hand-over is 5 % or more of the main session's cache reads in two consecutive accepted tasks
  (`Main hand-over` of `pnpm meting:tokens`);
- enforcement, for the part that failed: in 2 of 10 consecutive tasks a helper stops for something the hand-over
  should have held, or a fix round traces to it (a stop for a real question is the wanted behaviour);
- a script that compares the diff with `may change`: two unreported edits outside `may change` in accepted tasks.

### Trial: lower effort, then a smaller model

The owner's aim with the headings is helpers that need less effort and a smaller model, with fewer errors and stray
edits. Before the trial `developer` and `tester` ran on Sonnet at medium effort, and nothing below that was measured.

- [x] Effort first, same model: replay the developer step of one lite and one full task from their base commits, with
  the current agent files on that old code and the same new-style hand-over, at medium and at low effort (four runs).
  Score: acceptance tests, edits outside `may change`,
  guesses against proper stops, follow-ups, total tokens including repairs
- [x] Stop at the first stray edit, guessed decision or failed acceptance test that medium does not share. If low
  passes, repeat it once before the owner decides.
  Outcome, 22 December 2026: low passed all four runs, both repeats included
  (`docs/operations/token-baseline.md`, "Developer at low effort"). Not covered: risk work and tests that need a database.
  Owner decision the same day: `developer` at low by default, at medium on risk work (R-WORK-04); `tester` stays at medium
- [ ] Only then a smaller model, the same way, on lite work only; design, risk work and review stay on their model

## C. Ledger and earlier compaction

Owner decision, 22 December 2026: a trial. The spike below comes first, with a ledger kept by hand; the hook change is built
only when the spike passes.

Outcome, 23 December 2026: **rejected**, so the ledger and the hook change below are not built. Tokens fell (lite 39 %, full
13 %), but the main session cost the same on lite and a third more on full. Lite met the adopt rule below; full did not,
with two blocking review findings against none (`docs/operations/token-baseline.md`, "Earlier compaction with a ledger").

- [ ] The consultant keeps `.reviewpakket/<slug>-ledger.md` (at most 40 lines, written at each phase end): route, spec
  path, HEAD sha, steps done with commits, rulings where the spec is silent (what, why, cost if wrong), open
  findings, next step. Owner decisions stay owner questions (R-WORK-20); a ruling covers only what the spec leaves to
  the agent
- [ ] The SessionStart hook already runs on `compact` (`.claude/settings.json`); `sessionStart` in
  `rails/hooks/werkstraat.mjs`, which does not read the payload's `source` today, prints the ledger path and its next
  step on that source, and warns when HEAD differs from the ledger's sha. The ledger replaces the consultant's packet
  of plan §7
- [x] The spike ends with adopt or reject before round 1 starts; the two do not share runs, because 28 waits for this answer
- [x] Spike: `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` (present in the installed Claude Code) to compact earlier, near the 130K
  target. Two lite and two full runs: average context, tokens per accepted task, rework after a compaction (repeated
  reads and steps). Adopt only when tokens per accepted task drop and first-time-green and review findings are no worse;
  setting it on the cloud environment or in settings is an owner decision. Run as one run with and one without per task,
  from one commit, because too much had changed since the starting runs to compare with those

## D. Docs

- [ ] If the ledger is adopted: R-WORK-14 names it; `docs/operations/agent-doorloop.md` and `opleveren` (ledger at
  phase ends) follow in the same PR as the behaviour (R-WORK-15)

## Pass rule

Lapsed with D52: there is no round. What was meant: measured in the round of ticket 28 against the starting values of 07: the consultant's average context and tokens per
accepted task drop; first-time-green, review findings and CI rounds are no worse; the new files add no permission
prompt and no role-gate refusal. A part that does not move its number is reverted (P7).

## Risks

- Headings that nothing enforces erode: part B names when enforcement comes back to the owner.
- A stale ledger misleads after a compaction: it carries the HEAD sha and the hook warns on a difference.
- Compaction loses nuance and causes rework: the spike measures it before anything is adopted.
- `.reviewpakket/` is lost with the container or by `git clean -fdx`: the durable part (rulings, retro numbers) goes in
  the PR description, as today.
