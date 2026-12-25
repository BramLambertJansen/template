# 0127 — A lesson becomes an issue only when it repeats or is serious; apps send their own

Status: accepted

Revised: 2026-12-25: point 8, the retro no longer asks what was read but not used: no answer in the retros of 24 and 25 December led to a change (owner decision); in force once the form and its docs follow

Changes [0059](0059-leerlus-van-app-naar-template.md) points 1 to 3 and 5, [0078](0078-leerlus-met-bewijs.md) points 1 and 7,
[0081](0081-leerlus-schrappen-en-vereenvoudigen.md) point 4 and [0101](0101-leerpunt-bijwerken-en-sluiten.md) point 6 (the timing).
Threshold: A4 (accepted ADRs change). Trigger: question of the owner, 23 December
2026: was each lesson issue necessary, how do the factory and the apps each learn, and how do apps send template problems back well and
efficiently. The owner chose two things that day: the stricter filter, and that apps send lessons themselves. The rest is a proposal
that his merge makes binding.

## Context

Every signal could become an issue. Counted on 23 December 2026 over the issues with label `leerpunt` since 27 October: 309 issues, of which 146 are
not linked to any other lesson, 198 propose a check and 9 propose to remove or simplify something. The links are filled in by
agents, so 146 is an estimate of the one-offs, not proof that they were useless. Lessons that were closed as solved came back in a new form:
starting pnpm gave #593, #621, #720 and #858 one after the other, protected skill files #338, #789 and #1099.

There is no measured best practice for a loop from generated apps to their template. Small studies point the same way on two parts: a
check stops a repeat better than text ([one repo, three runs per case](https://arxiv.org/pdf/2610.32578)), and a lesson is worth
keeping once its repair has been verified ([one model](https://arxiv.org/pdf/2612.07455)).

## Decision

1. **Notice in one line, when it happens.** What went wrong, or could clearly be simpler or faster, becomes one line in the session's notes and then under
   `## Retro` of the PR: `- signal: <name>; <place>; <evidence>`. The name is the rule id, check name or command prefix; for
   an observation, the path and two or three words. It is not built on the spot, unless it is part of the assignment.
2. **An issue only when needed.** A line becomes a lesson issue at the second occurrence: one search for `signal: <name>` in the merged PRs of the
   same repository, and one in the open lessons. It becomes one at once in three cases: a gap in a protection, a risk of data loss, or
   an app that cannot go on without a workaround. The cases of D27 (a missing extension point, `--take-kit`) and D35 (a skill
   proposal) also go at once. Everything else stays in its PR.
3. **An app sorts first.** A problem of the app itself becomes a test, a line in `docs/app.md`, a spec or an ADR in the app. It is a problem of the
   template when it reproduces on a fresh starter or sits in a kit-owned file. In doubt it stays in the app.
4. **The app sends it itself.** A template problem that passes point 2 goes from the app session to the template repository. The linter of D30
   reads every text that is sent: title, body, update and comment. A matching open lesson gets a comment with the occurrence, also at the first
   one in this app; a closed one gets a new issue with `earlier: #<nr>`. When the session cannot write there, the lesson stays in the app PR under
   `## Lesson (to file)`; the next app session that can write files it, and the update lists what is still unsent.
5. **A workaround is marked.** App code that works around a template problem carries `kit-lesson: #<nr>`, or `kit-lesson: to-file` while there is no issue. The
   release notes name the lessons a release solves, and the update lists the marked places that can go.
6. **Solved means proven.** The evidence of 0078 and 0107 stays. A PR whose line says `no test:` or `no baseline:` tells the owner in its text that the
   lesson is not proven yet. When a solved lesson comes back, the new fix takes another form than one more rule of the same kind.
7. **Commands are counted, not remembered.** Refused and failed commands come from the event log. A failed one is only a candidate: a red test is no broken
   command. A form that is wrong repeatedly is fixed in this order: make the command work, let its error name the right form, add a recipe.
8. **Need before cost, and before landing.** The retro first asks whether the ticket was needed and what was read but not used, and then what it cost. Lessons are
   written while CI runs, not after the merge.
9. **Clean up at each kit release and each new model.** Rules and checks outside the safety floor that no longer catch or change anything are proposed for removal (V5).
10. **Not everything is public.** A weakness that lets someone into a running app, or at its data, never goes in a public issue, comment or PR text, also when
    point 2 says "at once": the agent reports it to the owner directly. This partly reverses 0078 point 7 ("public is fine"), which was chosen
    before there was any app to protect; it stays for gaps in the role gate. This point must be in force before the first real app.

## Alternatives

- **The factory collects lessons from the PRs of apps.** Proposed for its single privacy check; rejected by the owner: apps send.
- **Every signal stays an issue.** Complete, but the list grows faster than it is triaged, and mostly adds checks.
- **A threshold without exceptions.** A rare but costly fault would wait for a second victim.

## Consequences

- A one-off is easier to miss, and so is a problem that hits several apps once each. After the first kit release with a real app, check which one-offs should
  have been issues.
- The present rules apply until tickets 61, 69 and 72 land. They change the texts: R-WORK-13, R-PRIN-12, the lesson step of
  `opleveren`, `docs/how-it-works.md`, and the specs `issue-leerpunt` and `frictie`.
- Counting depends on the same name for the same signal. A refusal or check has a fixed one, an observation does not always.
- In a session without project hooks, such as a project thread, commands are not counted; the retro reports "not measured".
