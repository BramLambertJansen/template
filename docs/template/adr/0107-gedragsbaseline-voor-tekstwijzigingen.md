# 0107 — Behaviour baseline for text changes

Status: accepted

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Changes [0059](0059-leerlus-van-app-naar-template.md) point 4 and [0078](0078-leerlus-met-bewijs.md) point 2. Threshold: A4
(changes two accepted ADRs). Trigger: [takeover plan](../../reviews/2026-11-18-overnameplan-agentic.md) §6, row 4d.
Proposal by the architect at the request of the main session (2026-11-22); the merge by the owner is the decision.

## Context

The ladder of 0059 point 4 demands for Type and Check a fixture that fails on the old code, and the job `leerpunt-bewijs`
tests that (0078 point 1). For the steps Skill, Path rule and `AGENTS.md` the evidence is `geen test: <reden>` (0078 point
2). A text fix for agent behaviour is therefore an assumption: nobody shows that the behaviour goes wrong without the fix
and not with it. The generic reproduction is already in every lesson issue. A full eval harness, with paid runs in CI,
many runs and several models, is large (L) and waits for the measurement basis of ST-09.

## Decision

1. **Scope.** A PR that closes a lesson with step Skill, Path rule or `AGENTS.md` has a behaviour baseline as its
   evidence. That step is the definition of a behaviour lesson. The PR changes text under `.claude/agents/`,
   `.claude/skills/`, `.claude/rules/`, `AGENTS.md` or `CLAUDE.md`. A text change without a lesson does not fall under it.
2. **Scenario.** The scenario is recorded before the first run, from the generic reproduction of the issue. It has three
   lines:
   - `Prompt:` the literal instruction;
   - `Beginstand:` the SHA of the merge base and the steps on top of it;
   - `Criterium:` per run a yes or no, readable from the final message or from the commands asked for.
3. **Runs.** Three runs without the change and three with. The main session runs each run as an ad-hoc subagent: fresh
   context, read only (R-ROLE-02), the same model for all six runs. First the runs on the unchanged text, then the text is
   changed, and then the runs with it follow. So this evidence too starts with a fixture that fails on the old.
   A run passes the text it tests (old or new) literally in its instruction, because agent and skill definitions are
   loaded at the start of a session. Only behaviour visible in the final message or in the chosen commands fits;
   behaviour that needs writing (tests first, commit or PR form) gets `geen baseline: <reden>` (point 6).
4. **Passed.** At least one no in the runs without, and three times yes in the runs with. If all runs without already
   give yes, the scenario does not reproduce. Then the PR does not change the text, and the owner decides on the lesson.
5. **Recording.** The record is in the PR description, section `## Leerpunt`, with this line:
   `- #<nr>: trede <Skill|Padregel|AGENTS.md>; bewijs baseline: zonder <a>/3, met 3/3 (<model>)`. Below it comes a block
   `### Scenario #<nr>` with the three lines from point 2 and per run one line: outcome and what happened, in one sentence.
   Transcripts do not go into the repo or into the metrics store; `pnpm meting` already counts the runs as subagent calls.
6. **Cost.** Only runs in the session itself: no API key, no headless runs in CI, no new secret, no new workflow or
   dependency. At most six runs per lesson. If the scenario does not fit in that, or depends on the owner or on writing,
   the evidence becomes `bewijs geen baseline: <reden>`.
7. **Test.** The job `leerpunt-bewijs` tests only the form:
   - `baseline:` only with the steps from point 1;
   - the counts from point 4;
   - a path from point 1 in the diff;
   - the block `### Scenario #<nr>` with the three lines not empty.
   Whether the runs were really run, the owner checks. He merges, just as with `geen test:` and `meting:`.
8. **Later.** An eval harness with paid runs needs its own ADR after ST-09, with the figures of ST-09.

## Alternatives

- **Every behaviour-relevant text change, also without a lesson:** the boundary is not testable, and every small text fix
  costs six runs.
- **Only `.claude/agents/` and `.claude/skills/`, as the takeover plan names:** a path rule or `AGENTS.md` steers the same
  behaviour and would stay an assumption.
- **Five plus five runs:** stronger evidence, but almost twice as expensive. That only makes sense once ST-09 shows how
  much the runs diverge.
- **Transcripts as a file in the PR or in the metrics store:** the repo grows with them (R-DOC-09) and app data can leak
  along; the line per run is enough for the owner's check.
- **A harness in CI right now:** paid runs and a secret before the measurement basis; the takeover plan postpones that.

## Consequences

- A behaviour lesson costs six subagent runs in the session and a block in the PR. A PR without a lesson notices nothing.
- Accepted risk: the main session writes fix, scenario and verdict itself; that is no independent evidence (R-ROLE-05).
  The owner checks it at the merge, as with `geen test:` and `meting:`.
- `geen test:` stays for an integration or e2e test (0078 point 2). For the three text steps it becomes `baseline:` or
  `geen baseline: <reden>`.
- Build PR (after the merge): spec `gedragsbaseline` with ACs; `scripts/kit/leerpunt.mjs` reads and tests `baseline:`,
  `geen baseline:` and the scenario block, and `sluitOordeel` counts a baseline as evidence, with tests; the section
  Leerpunt in `.github/pull_request_template.md`; the closing sentence in `opleveren` step 8 (Edit by the main session with
  approval of the owner); a recipe in `docs/operations/` with the instruction text for a run; R-WORK-13 in the rulebook.
- Done when: the job `leerpunt-bewijs` approves a correct baseline line and refuses with an error message: `baseline:`
  with step Check, `met 2/3`, `zonder 3/3`, a missing scenario block, and a diff without a path from point 1.
