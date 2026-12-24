# 69: Retro with four questions and a shorter lesson step

**What to build:** every PR ends with a short retro that says what to do better, and step 8 of `opleveren` goes from 66 to about 20 lines.

**Blocked by:** 17 (`issue:leerpunt` takes over the command forms), 64 (numbers from before) and 65 (both change `opleveren`)

**Lands:** the owner (`.claude/**`, `scripts/**`, the PR template)

**Status:** built, the owner lands it (specs `retro` and `issue-leerpunt`)

**Source:** P7, O10, D9, D28, D50, P23; plan §4 stage F and §7

- [x] The retro starts with need, then cost: was this ticket needed, what was read but not used. "Nothing" is a good answer
- [x] What stands out during the work gets the line `- signal: <name>; <place>; <evidence>` (ADR 0127 point 1). One command searches the merged PRs of the
      repository and the open lessons for that name and prints the hits; tested with none, one and two hits,
      and with a name that is the start of another name
- [x] Lessons are written while CI runs, before landing (ADR 0127 point 8)
- [x] Under the numbers of `retro.mjs` the `## Retro` heading gets the four questions of O10: the agents, the way of working, the use of subagents, the interaction with the
      owner. One line each, with evidence (a number, `file:line` or a PR) or "nothing"; no evidence, no finding
- [x] The retro also records what the numbers miss: green on the first CI run, blocking review findings, questions to the owner after the yes. What was not measured
      says so
- [x] Step 8 keeps the decisions (is this a lesson, does it already exist, which outcome); the forms, the target check and the fields move to `pnpm issue:leerpunt`. The PR shows
      per removed rule where it lives now, or why it can go
- [x] Nothing of the outside-text rule or the ban on app code, app data and secrets in a lesson is lost
- [x] Learning loop: at each kit release, and once during F3, the consultant groups the retros of real PRs since the last time. What came back at least twice becomes a change in the
      lowest form that holds: remove, check, skill, agent text. The retros of the next real PRs are the test; what does not help is reverted (D52). The way of working stands in `docs/operations/leerpunten-voorsorteren.md`; the first grouping is still to come
- [x] Until D34 has a safe form, the owner lands every skill or agent change, with the problem it solves in the PR (P23, D52)
- [x] Step 8, R-WORK-13 and R-PRIN-12 follow ADR 0127 point 2: a one-off stays in the PR; an issue at the second occurrence, or at once in the cases listed there.
      A weakness that opens a running app or its data goes to the owner, never in public text (point 10). `no test:` and `no baseline:` are reported as "not proven yet"
- [x] A task that never lands (the briefs) still gets its retro.
- [x] `docs/how-it-works.md` names these four questions; the starter gets the short form

Not here: the lesson route from an app (ticket 61), `skill-sharpen` (ticket 87).
