# 0126 — A lesson becomes an issue only when it repeats or is serious; apps send their own

Status: accepted

Changes [0059](0059-leerlus-van-app-naar-template.md) points 1 to 3 and 5, and [0078](0078-leerlus-met-bewijs.md) points 1 and 7.
Threshold: A4 (accepted ADRs change). Trigger: question of the owner, 23 December 2026: was each lesson issue necessary, and how do the
factory and the apps each learn, and how do apps send factory problems back well and efficiently. The owner chose the stricter filter
and that apps send lessons themselves. The merge by the owner makes the rest of this text binding.

## Context

Every signal could become an issue. Counted on 23 December 2026 over the issues with label `leerpunt` since 27 October: 309 issues, of which 146 are
not linked to any other lesson, 198 propose a check and 9 propose to remove or simplify something. The links are filled in by
agents, so 146 is an estimate of the one-offs, not proof that they were useless. Lessons that were closed as solved came back in a new form:
starting pnpm gave #593, #621, #720 and #858 one after the other, protected skill files #338, #789 and #1099.

There is no measured best practice for a loop from generated apps to their template. Small studies point the same way on two parts: a
check stops a repeat better than text ([one repo, three runs per case](https://arxiv.org/pdf/2610.32578)), and a lesson is worth
keeping once its repair has been verified ([one model](https://arxiv.org/pdf/2612.07455)).

## Decision

1. **Notice, in one line, when it happens.** Anything that went wrong, or could clearly be simpler or faster, gets one line under `## Retro` of the
   PR: a short fixed name of the signal (the rule id, check name or command), the place and the evidence. It is not built on the spot, unless it is part of
   the assignment.
2. **An issue only when needed.** A line becomes a lesson issue at the second occurrence, or at once when it is a gap in a protection, a
   risk of data loss, or a fault in the template that reaches or blocks an app. Everything else stays in its PR.
3. **An app sorts first.** A problem of the app itself becomes a test, a line in `docs/app.md`, a spec or an ADR in the app. It is a problem of the
   template when it reproduces on a fresh starter or sits in a kit-owned file. In doubt it stays in the app.
4. **The app sends it itself.** A template problem that passes point 2 goes from the app session to the template repository as a lesson issue, after the linter
   of D30. "Second occurrence" counts within that app, or against an existing lesson in the template: then the app adds a comment with its
   occurrence instead of a second issue. When the session cannot write there, the lesson stays in the app PR under
   `## Lesson (to file)`.
5. **A workaround is marked.** App code that works around a template problem carries `kit-lesson: #<nr>`. The text of a kit release names the lessons it solves, and
   the update lists the marked places that can go.
6. **Solved means proven.** The evidence of 0078 and 0107 stays. A lesson that lands without a test or baseline is reported as "not proven yet". When a solved
   lesson comes back, the new fix takes another form than one more rule of the same kind.
7. **Commands are counted, not remembered.** Refused and failed commands come from the event log. A form that fails repeatedly is
   fixed in this order: make the command work, let its error name the right form, add a recipe.
8. **Clean up at each kit release and each new model.** Rules and checks outside the safety floor that no longer catch or change anything are proposed for removal (V5).
9. **Not everything is public.** 0078 point 7 stays for gaps in the role gate. A weakness that lets someone into a running app, or at its data, never goes in a public
   issue or PR text: the agent reports it to the owner directly.

## Alternatives

- **The factory collects lessons from the PRs of apps.** Proposed for its single privacy check; rejected by the owner: apps send.
- **Every signal stays an issue.** Complete, but the list grows faster than it is triaged, and mostly adds checks.
- **A threshold without exceptions.** A rare but costly fault would wait for a second victim.

## Consequences

- A one-off is easier to miss. After the first kit release with a real app, check which one-offs should have been issues.
- The text of R-WORK-13, the lesson step of `opleveren` and `docs/how-it-works.md` follow in ticket 69; the route from an app in ticket 61. Until then the
  present rules apply.
- Counting repeats depends on using the same name for the same signal; a failed command or refusal has one, an observation does not always.
- In a session without project hooks, such as a project thread, nothing is counted; it reports "not measured".
