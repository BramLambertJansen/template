# 0107 — Behaviour baseline for text changes

Status: accepted

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-22: by the revision of [0078](0078-leerlus-met-bewijs.md) point 1, in the context, point 7 and the consequences: the job `leerpunt-bewijs` is removed, the form of the baseline is a convention
Revised: 2026-12-23: points 3 to 8, an alternative and the consequences: one failed run on the old text, and as many passed runs on the new text as it took to see it, instead of three and three; a headless session is a second way to run (owner, plan D53 and ticket 74; spec [skill-trial](../specs/skill-trial.md))
Revised: 2026-12-24: by [0129](0129-land-own-skills.md), point 7: for the nine skills on `ownSkills` the reviewer checks the runs from their raw output

Changes [0059](0059-leerlus-van-app-naar-template.md) point 4 and [0078](0078-leerlus-met-bewijs.md) point 2. Threshold: A4
(changes two accepted ADRs). Trigger: takeover plan §6, row 4d.
Proposal by the architect at the request of the main session (2026-11-22); the merge by the owner is the decision.

## Context

The ladder of 0059 point 4 demands for Type and Check a fixture that fails on the old code (0078 point 1). For the steps Skill, Path rule and `AGENTS.md` the evidence is `geen test: <reden>` (0078 point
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
   - `Start state:` the SHA of the merge base and the steps on top of it;
   - `Criterion:` per run a yes or no, readable from the final message or from the commands asked for.
3. **Runs.** First runs on the old text, until the first one that fails, at most three. Then the text is changed, and as many
   runs in a row pass on the new text as it took to see the first failure: one after one, three after three. A failed one means: change the
   text and count again. So this evidence too starts with a fixture that fails on the old. Every run has a fresh context, the same model
   and the same way of running. There are two ways:
   - an ad-hoc subagent that only reads (R-ROLE-02), with the text it tests (old or new) literally in its instruction, because agent
     and skill definitions are loaded at the start of a session. It fits behaviour visible in the final message or in the chosen commands;
   - a headless session on a copy without a remote and without `git push` and `gh`, with the text in place. It also fits behaviour that needs loading or writing.
4. **Passed.** At least one failed run on the old text, and the last text passes every run done on it, at least as many as the old text had.
   A run fails only when the criterion shows it. One that stops on the price limit, crashes or is refused what it needs has no result:
   it proves nothing, stays out of both counts and is done again within the six of point 6. Three good runs on the old text mean that
   the scenario does not reproduce. Then the PR does not change the text, and the owner decides on the lesson.
5. **Recording.** The record is in the PR description, section `## Lesson`, with this line:
   `- #<nr>: step <Skill|Path rule|AGENTS.md>; evidence baseline: without <a>/<n>, with <b>/<b> (<model>)`: `<a>` of the `<n>` runs on
   the old text passed, with `<a>` smaller than `<n>`, and all `<b>` runs on the last text did, `<b>` at least `<n>`. Below it comes a block
   `### Scenario #<nr>` with the three lines from point 2 and one line for every run, also a failed one on a text in between: outcome
   and what happened, in one sentence.
   Transcripts do not go into the repo or into the metrics store; `pnpm meting` counts subagent runs, and the PR names the
   price of headless ones.
6. **Cost.** Only runs started from the session itself: no API key, no headless runs in CI, no new secret, no new workflow or
   dependency. At most six runs per lesson, old and new text together. If the scenario cannot be run that way, or depends on the
   owner, the evidence becomes `evidence no baseline: <reason>`. Still failing after six runs is no such reason: the fix does not
   work, and the PR does not close the lesson.
7. **Form.** No check reads the line or the block. The author keeps to this form and the reviewer reads it:
   - `baseline:` only with the steps from point 1;
   - the counts from point 4;
   - a path from point 1 in the diff;
   - the block `### Scenario #<nr>` with the three lines not empty.
   Whether the runs were really run, the owner checks. He merges, just as with `geen test:` and `meting:`.
8. **Later.** The plan has no eval harness (D53); one with paid runs in CI needs its own ADR.

## Alternatives

- **Every behaviour-relevant text change, also without a lesson:** the boundary is not testable, and every small text fix
  costs runs.
- **Only `.claude/agents/` and `.claude/skills/`, as the takeover plan names:** a path rule or `AGENTS.md` steers the same
  behaviour and would stay an assumption.
- **Three plus three runs (until 2026-12-23), or five plus five:** stronger evidence, but every text fix pays for it. The failed run
  on the old text carries most of the proof; the retro shows whether the problem stays away.
- **Transcripts as a file in the PR or in the metrics store:** the repo grows with them (R-DOC-09) and app data can leak
  along; the line per run is enough for the owner's check.
- **A harness in CI right now:** paid runs and a secret before the measurement basis; the takeover plan postpones that.

## Consequences

- A behaviour lesson costs two to six runs and a block in the PR. A PR without a lesson notices nothing.
- Accepted risk: runs vary, so one failure and one pass can be chance; a problem that shows only now and then asks for more passed runs (point 3). A lesson that returns gets another form of fix (0127 point 6).
- Accepted risk: the main session writes fix, scenario and verdict itself; that is no independent evidence (R-ROLE-05).
  The owner checks it at the merge, as with `geen test:` and `meting:`.
- `geen test:` stays for an integration or e2e test (0078 point 2). For the three text steps it becomes `baseline:` or
  `geen baseline: <reden>`.
- Build PR (after the merge): spec `gedragsbaseline` with ACs; `sluitOordeel` in `scripts/kit/leerpunt.mjs`
  counts a baseline as evidence, with tests; the section
  Leerpunt in `.github/pull_request_template.md`; the closing sentence in `opleveren` step 8 (Edit by the main session with
  approval of the owner); a recipe in `docs/operations/` with the instruction text for a run; R-WORK-13 in the rulebook.
