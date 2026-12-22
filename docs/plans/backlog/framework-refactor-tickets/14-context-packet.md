# 14: Hand-over by file and a ledger that survives compaction

**What to build:** helpers hand over through files instead of chat, and the consultant keeps a short ledger per branch,
so its context stays small and it picks up after a compaction from the ledger and `git log` instead of re-reading the
branch.

**Blocked by:** 07 (a lever changes only after the starting measurement, §4)

**Lands:** this ticket file: the main session. Parts A to D: the owner (`scripts/**`, `.claude/**`, `docs/operations/**`
and `docs/framework.md` are owner paths; check each with `node scripts/kit/feiten.mjs pad <pad>`). The hook changes in B
and C touch `rails/hooks/**` (decision level `besluit-pr`): a decision PR first, and the ultra route, because they change
a tool that guards the work (D13)

**Status:** ready-for-agent once 07 is done

**Source:** B3, §6 (small consultant context), §7 (`werkpakket`, context packets → `reviewpakket` with a role option),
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

Not in scope: a fresh subagent per plan step (Superpowers' per-task loop), because each helper re-reads the fixed load
of about 93K; model choice per task (stage E, D10).

## A. Measure first (no behaviour change)

- [x] `pnpm meting:tokens` also reports the size of the consultant's dispatch prompts (the `Agent` tool input), next to
  the existing `Agent <type>` rows of the main context mix
- [x] From the starting runs of 07: `Agent <type>` rows plus dispatch size as a share of the consultant's cache reads,
  written in the token baseline
- [x] Go or no-go for B: under 5 % of the consultant's cache reads, B shrinks to the brief file only. Outcome: 2.1 to
  2.8 %, so only the brief file (first item of B) stays (`docs/operations/token-baseline.md`, "Hand-over between the main
  session and its subagents")

## B. Hand-over by file

After the no-go of part A only the first item is built. The other items, and what D and the risks say about the report
file, are dropped; the dispatch names the brief path.

- [ ] `reviewpakket.mjs --rol bouwer|tester` writes a brief to `.reviewpakket/` (already git-ignored): goal, spec path
  and AC ids (light: the task), a verbatim block "Constraints and interfaces" (exact values, names, signatures), paths,
  open choices. Size capped and tested; stdout is only the path, as today
- [ ] The consultant's dispatch holds one line of context, the brief path, decisions the brief cannot know and the
  report path; no pasted spec, diff or earlier conversation (R-WORK-14 already asks this; now a file carries it)
- [ ] `developer` and `tester` write their full report (behaviour per AC, changed paths, check commands with their
  output) to `.reviewpakket/<slug>-rapport-<rol>.md` and return at most five lines: status (`DONE`,
  `DONE_WITH_CONCERNS`, `NEEDS_CONTEXT`, `BLOCKED`), commits, one test line, concerns, report path
- [ ] Fix rounds 1 and 2 (ADR 0105) append to the same report. The fresh developer of round 3 gets only what ADR 0105
  point 5 allows: the open findings (as a file), the spec with its ACs and the branch, never the report with the
  earlier attempts
- [ ] `reviewer` keeps its form: read-only, `## Bevindingen` stays in its message because it is the gate; it gets the
  paths of brief, report and review package, uses the report only for check output and judges behaviour from the diff
- [ ] The SubagentStop hook refuses a `developer` or `tester` end message over five lines or without an existing report
  file (V3: enforce, don't explain), with a test
- [ ] Verified that writing `.reviewpakket/` causes no role-gate refusal and no permission prompt for `developer` and
  `tester`

## C. Ledger and earlier compaction

- [ ] The consultant keeps `.reviewpakket/<slug>-ledger.md` (at most 40 lines, written at each phase end): route, spec
  or brief path, HEAD sha, steps done with commits, rulings where the brief is silent (what, why, cost if wrong), open
  findings, next step. Owner decisions stay owner questions (R-WORK-20); a ruling covers only what the brief leaves to
  the agent
- [ ] The SessionStart hook already runs on `compact` (`.claude/settings.json`); `sessionStart` in
  `rails/hooks/werkstraat.mjs`, which does not read the payload's `source` today, prints the ledger path and its next
  step on that source, and warns when HEAD differs from the ledger's sha. The ledger replaces the consultant's packet
  of plan §7; the `reviewpakket` role option stays for helpers
- [ ] Spike: `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` (present in the installed Claude Code) to compact earlier, near the 130K
  target. Two lite and two full runs: average context, tokens per accepted task, rework after a compaction (repeated
  reads and steps). Adopt only when tokens per accepted task drop and first-time-green and review findings are no worse;
  setting it on the cloud environment or in settings is an owner decision

## D. Docs

- [ ] R-WORK-14 names the brief, report and ledger files; `docs/operations/agent-doorloop.md` and `opleveren` (ledger at
  phase ends) follow in the same PR as the behaviour (R-WORK-15)

## Pass rule

Measured in the round of ticket 28 against the starting values of 07: the consultant's average context and tokens per
accepted task drop; first-time-green, review findings and CI rounds are no worse; the new files add no permission
prompt and no role-gate refusal. A part that does not move its number is reverted (P7).

## Risks

- A helper skips the report: the SubagentStop check refuses it.
- A stale ledger misleads after a compaction: it carries the HEAD sha and the hook warns on a difference.
- Compaction loses nuance and causes rework: the spike measures it before anything is adopted.
- `.reviewpakket/` is lost with the container or by `git clean -fdx`: the durable part (rulings, retro numbers) goes in
  the PR description, as today.
