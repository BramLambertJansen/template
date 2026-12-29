# 0057 — Risk-driven workflow with full CI

Status: accepted

Revised: 2026-10-30 (#385): in point 1 the exact mandates for protected source code are withdrawn
([0063](0063-compacte-kennisbasis-en-lichtere-werkstraat.md)).
Revised: 2026-11-03 (#469): changed by [0058](0058-beperkte-fixroute-en-volledige-featurestraat.md) points 1 and 4;
[0069](0069-agent-merge-niet-kritiek.md) (the sentence "automatic agent merges are dropped")
Revised: 2026-11-12 (#696): by ADR 0089 points 2, 5 and 10, point 5, the GitHub App comes to the template repo first, with review by code owners in the ruleset; point 6, the safe status in the build PR lapses as a check with `check-document-status`
Revised: 2026-11-12 (#703): separate tester only for risk work and for a light behavior fix (ADR 0090 point 3)
Revised: 2026-11-16 (#744): shortened to what still applies; the point numbers are unchanged, the old text is in git
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Revised: 2026-12-16: by [0118](0118-pre-push-scoped-to-the-branch.md): point 2, pre-push runs the fast gates scoped to the branch; CI runs them whole
Revised: 2026-12-22: point 3, the handover gets fixed headings in the message (R-WORK-14, owner decision, ticket 14 part B)
Revised: 2026-12-22: by [0122](0122-docs-only-ci-lane.md): point 2 and "Selective CI is dropped": a docs-only PR runs a short lane, every other PR full CI
Revised: 2026-12-23: the last paragraph, no comparison of the same task before and after; the retros of real PRs show it (R-PRIN-07, owner decision)

Changes the fixed role order from framework §8 and [0046](0046-werkstraat-en-beslisroute.md), the organization condition
from [0039](0039-stack-provider-neutraal-en-toolchain.md) point 8 and the activation of [0054](0054-gebouwd-in-de-bouw-pr.md).
Threshold: A3 (reducing local double checks and mandatory role switches), A4 (adjusting existing decisions).

## Trigger

The owner asked for an efficient workflow, mainly for Claude Code: a builder and independent review for ordinary
work, extra specialists at higher risk, full CI on every PR and a separate GitHub App on the current repo.
The current developer stop and pre-push each start a full fast gate. The local facts command even loaded
the UI catalogue for `gates`; five processes took a median of 426 ms, against 32 ms with deferred loading. That proves
needless startup work, not a general guarantee of lead time or token savings.

## Decision

1. **Intake by risk.** Before passing the work on, the main session determines the smallest fitting path from the task, the diff and the existing
   gate paths. Ordinary, reversible app work gets one builder who writes code and tests, followed by an independent
   reviewer. A separate tester follows 0090 point 3 (risk work), the architect 0090 point 1. The existing spec duty for
   migrations, routes and permissions still applies.
2. **One local full final check.** File feedback and targeted lint, type and test checks stay. The developer stop
   does not repeat a full `gate:fast`; before a push it runs once through the existing pre-push hook. Every PR keeps
   full CI, except a docs-only PR ([0122](0122-docs-only-ci-lane.md)). There is no reuse of an old green CI status and no generic cache that can skip tests.
   Fixing errors, source changes and invalid check input call for the applicable checks again.
3. **Context on request.** Every role asks only for task-relevant facts; components only for UI work. What is passed on holds
   the goal, the contract/spec, the changed paths, the choices still open and the exact test results. Raw logs and finished conversations are
   not reloaded by default. ADRs stay findable through the status filter.
4. **Independent review stays mandatory.** The builder does not judge his own work as the independent reviewer. The reviewer
   gets a clean context and only read permissions. If that runtime feature is missing, the owner reviews. After substantive
   changes the difference is reviewed again. The main session collects the evidence; the owner merges.
5. *(withdrawn, see 0089 point 2)*
6. *(withdrawn, see 0089 point 5 and 0054 point 3)*
7. **Activation.** The code on main determines the active permissions. A proposal branch or a local test activates nothing.

## Alternatives and consequences

Selective CI is dropped: the owner wants full CI (since 0122 with one exception: a docs-only PR). A universal
content cache and extra permanent registries now bring more maintenance than proven gain. Extra specialists stay
available when the risk calls for it, without mandatory hand-offs for every small change.

The retros and the metrics table of real PRs show whether this route works: owner questions, role switches, local full
gates, CI rounds and lead time, through the existing metrics (R-PRIN-07). Claim token gains only with consumption figures that are actually available. The number of checks, negative
security cases and the independent review may not decrease.
