# 0058 — Limited fix route and full feature workflow

Status: accepted

Revised: 2026-10-30 (#385): in point 6 "source code mandate" lapses
([0063](0063-compacte-kennisbasis-en-lichtere-werkstraat.md)).
Revised: 2026-11-12 (#703): point 2, in the full route the developer writes the tests first outside risk work; architect in the template on request (ADR 0090 points 1 and 3)
Revised: 2026-11-16 (#744): shortened to what still applies; the point numbers are unchanged, the old text is in git
Revised: 2026-12-01: point 3 and Trigger, a separate tester only for risk work; otherwise the developer writes the failing regression test
(decision B3 of the owner in the review of 2026-12-01, ADR 0090 point 3)
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Revised: 2026-12-16: by [0118](0118-pre-push-scoped-to-the-branch.md): point 6, pre-push runs the fast gates scoped to the branch; CI runs them whole
Revised: 2026-12-22: by [0122](0122-docs-only-ci-lane.md): point 6, a docs-only PR runs a short CI lane
Revised: 2026-12-23: by [0126](0126-three-work-routes.md): light is lite, and on lite the main session builds; risk work is ultra (points 1, 3 and 5)

Changes [0057](0057-risicogestuurde-werkstraat.md) points 1 and 4 and the mini spec duty from
[0056](0056-functionele-ui-in-een-pr.md) for exclusively the light route below.
Threshold: A3 (review without mandatory technical role separation for limited fixes), A4 (existing workflow agreements).

## Trigger

The owner does not want ADRs and specs to grow because of small fixes. On 26 October 2026 he limited the light route to
bugs and very small UI or functionality changes to existing behavior. New features, pages and interactions
must get the full workflow. In the light route a failing test up front comes back only for changes in behavior.

## Decision

1. **Light is limited.** Only a bounded bug fix or a very small change within an existing functionality
   and an existing interaction can be light. Examples: fixing a local error in existing validation, correcting a
   label or restoring an existing layout/focus. No new feature, page, interaction, public contract,
   component API, route, permission, migration or dependency. Auth, data isolation, the RLS/roles model,
   limits of trust, hard recovery and A2/A3/A4 are always full. Doubt or scope growth goes to full.
2. **Full feature workflow.** New features, pages and interactions always get a spec (architect: 0090 point 1),
   a contract where it applies, tests before the implementation (tester: 0090 point 3), a builder, independent review, full
   CI and the owner merge. That also applies when the code is short or reversible. A fitting existing feature spec can be
   reused; the existing decision route for changes to binding specs still applies.
3. **First a failing test when behavior changes.** Light work that changes or restores functional behavior gets
   a test first: from a separate tester before the builder for risk work, otherwise from the developer (0090 point 3). That
   test is a substantive regression against the intended outcome, first red on an
   assertion. Pure text, formatting or document corrections without functional or accessibility behavior need
   no failing test up front. Applicable existing checks stay; in the full workflow 0090 point 3 applies.
4. **No document per small fix.** Light work gets no new ADR, spec or mini spec and no separate
   approval record. Expected behavior, bounded scope and evidence are stated briefly in the task/PR; existing
   feature specs stay binding. Update relevant existing user docs along with it. This also applies to limited fixes
   to existing core UI in the template, within the UI paths of 0056; an app still does not change core.
   New functionality gets a feature spec, not automatically an ADR. The ADR thresholds stay unchanged.
5. **Review agent for light work.** A separate review agent gets a clean, task-focused context, only read tasks,
   the diff, the expected outcome and the test evidence. The builder does not review himself. Use technical role restriction where
   available; its absence alone does not make a human or external reviewer mandatory for light work. Then do not claim
   technically enforced independence. The tester only writes tests. If a separate review agent is missing
   entirely, the owner reviews. For full work, technical role separation and the owner as the backstop still apply.
6. **Checks and permissions stay.** The classification gives no extra write permissions and bypasses no protected path,
   RLS, test rule or existing binding decision. Do not delete, skip or weaken a test on
   the grounds of the light route. Pre-push (scoped, [0118](0118-pre-push-scoped-to-the-branch.md)) and full CI (a docs-only PR: the short lane, 0122) stay for every PR; do not reuse an old green result.
   The owner keeps deciding on the merge. There is no extra label, triage registry or document check per fix.
7. **One implementation of this agreement.** The framework, agent profiles, skills and user docs follow the same two routes.

## Consequences

A bug in an existing form can be handled through a builder (first a failing test) and a review agent without a new spec.
A new button with a new action, a new page or an extension of the permission model goes full.
The choice of route is a substantive judgement of the main session and the reviewer; the word "bug" or a small diff alone
proves no low risk. Compare role switches and lead time through the existing metrics, without inventing token gains.
