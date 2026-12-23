# 69: Retro with four questions and a shorter lesson step

**What to build:** every PR ends with a short retro that says what to do better, and step 8 of `opleveren` goes from 66 to about 20 lines.

**Blocked by:** 17 (`issue:leerpunt` takes over the command forms), 64 (numbers from before) and 65 (both change `opleveren`)

**Lands:** the owner (`.claude/**`, `scripts/**`, the PR template)

**Status:** waits

**Source:** P7, O10, D9, D28, D49, P23; plan §4 stage F and §7

- [ ] The retro starts with need, then cost: was this ticket needed, what was read but not used. "Nothing" is a good answer
- [ ] What stands out during the work gets its line in the PR at that moment (ADR 0126 point 1), with a fixed name of the signal, so repeats can be counted
- [ ] `frictie.mjs` also shows failed commands per form, next to the refusals; the event log already holds them. The fix order is that of ADR 0126 point 7
- [ ] Lessons are written while CI runs, before landing. A notification without news gets no reaction
- [ ] Under the numbers of `retro.mjs` the `## Retro` heading gets the four questions of O10: the agents, the way of working, the use of subagents, the interaction with the
      owner. One line each, with evidence (a number, `file:line` or a PR) or "nothing"; no evidence, no finding
- [ ] The retro also records what the numbers miss: green on the first CI run, blocking review findings, questions to the owner after the yes. What was not measured
      says so
- [ ] Step 8 keeps the decisions (is this a lesson, does it already exist, which outcome); the forms, the target check and the fields move to `pnpm issue:leerpunt`. The PR shows
      per removed rule where it lives now, or why it can go
- [ ] Nothing of the outside-text rule or the ban on app code, app data and secrets in a lesson is lost
- [ ] Learning loop: at each measurement round and kit release the consultant groups the retros since the last time. What came back at least twice becomes a change in the
      lowest form that holds: remove, check, skill, agent text. The next run is the test; no gain means it is reverted
- [ ] Until D34 has a safe form, the owner lands every skill or agent change, with the measured gain in the PR (P23)
- [ ] Step 8 and R-WORK-13 follow ADR 0126: a one-off stays in the PR; an issue at the second occurrence, or at once for a gap in a protection, a risk of
      data loss or a fault that reaches an app. A lesson without a test or baseline is reported as "not proven yet"
- [ ] A task that never lands (the briefs) still gets its retro, so round 1 delivers the first turn of the loop
- [ ] `docs/how-it-works.md` names these four questions; the starter gets the short form

Not here: the lesson route from an app (ticket 61), `skill-sharpen` and the eval harness (F3).
