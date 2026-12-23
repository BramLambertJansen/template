# 69: Retro with four questions and a shorter lesson step

**What to build:** every PR ends with a short retro that says what to do better, and step 8 of `opleveren` goes from about 65 to about 20 lines.

**Blocked by:** 17 (`issue:leerpunt` takes over the command forms), 64 (numbers from before) and 65 (both change `opleveren`)

**Lands:** the owner (`.claude/**`, `scripts/**`, the PR template)

**Status:** waits

**Source:** P7, O10, D9, D28, P23; plan §4 stage F and §7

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
- [ ] Proposal, the owner decides by landing: a one-off finding stays in the PR and only a repeat or a hole in a protection becomes a lesson issue. This changes
      ADR 0059, so it takes an ADR
- [ ] A task that never lands (the briefs) still gets its retro, so round 1 delivers the first turn of the loop
- [ ] `docs/how-it-works.md` names these four questions; the starter gets the short form

Not here: the lesson route from an app (ticket 61), `skill-sharpen` and the eval harness (F3).
