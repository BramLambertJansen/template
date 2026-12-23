# 0090 — Lighter workflow: architect for full specs, tester for risk work, no decision PR in the template

Status: accepted

Revised: 2026-12-01: punt 3, ook een lichte gedragsfix krijgt buiten risicowerk geen aparte tester; de developer schrijft eerst
de falende test (besluit B3 van de eigenaar in de review van 2026-12-01, R-WORK-03)
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Revised: 2026-12-22: point 1, in the template the architect writes every spec except the mini spec (was: the main session,
the architect on request). Owner decision: the thinking goes into the plan, so the developer can run at low effort;
a fresh one goes one level higher when it gets stuck and in round 3 of ADR 0105 (R-WORK-14)
Revised: 2026-12-23: by [0126](0126-three-work-routes.md): risk work is the route ultra and no longer occurs on the lightest route; on lite the main session
builds and writes the test (point 3); critical work is now a path of R-WORK-05, not a kind of work (point 4)
Revised: 2026-12-23: by [0128](0128-brief-for-full-work.md): points 1 and 2, the architect writes specs only for ultra and for a mechanism others build
on; full starts from a brief by the main session, which the reviewer reads before the build

Changes [0046](0046-werkstraat-en-beslisroute.md) (architect, model per spec, decision PR),
[0057](0057-risicogestuurde-werkstraat.md) and [0058](0058-beperkte-fixroute-en-volledige-featurestraat.md) (roles in the
full route) and [0062](0062-spec-en-bouw-in-een-pr.md) (critical work first in a decision PR). Decisions of the owner,
2026-11-11.

## Context

The full route costs five handovers (architect, spec review, tester, developer, reviewer) and critical work two PRs. In
the template 46 % of the commits are about paper. The check that enforced the decision PR is gone (ADR 0089 point 5); the review by
a code owner on GitHub guards the decision. The rule "model per spec" exists only on paper: the template has no
field and the agent files fix the model.

## Decision

1. **Architect.** In an app the architect writes every spec. In the template too, except the mini spec (R-WORK-18), which the main
   session writes. The main session first asks the owner the open decisions and hands the answers over.
2. **Spec review stays everywhere:** a fresh reviewer checks every spec before building. That is the independent check on the
   design.
3. **Tester only for risk work**, in template and app, in the full and the light route. Risk work is: auth and authorisation (also a new or
   widened permission, A3), RLS and data isolation, money, concurrency, migration on existing rows, provider or dependency
   (A2), a trust boundary or external integration, security, hard recovery, a path of R-WORK-05 with code; when in doubt
   risk work. Elsewhere
   the developer writes the tests first, in new test files, and the reviewer checks them per acceptance criterion. That also applies to
   a light fix that changes or restores behaviour (R-WORK-03): the developer first writes a failing regression test in a new
   test file. If an existing test has to change for that, the main session does so according to R-TEST-02.
4. **Decision PR.** In the template it is dropped: spec, code and tests are in one PR, the spec in an earlier commit; the decision
   is the owner's approval on that PR. In an app the decision PR for critical work stays a working agreement. Rewriting or deleting an
   accepted ADR may be done in the template in any PR (was: only in a decision PR).
5. **Model per spec is dropped.** The model is in the agent file.

## Alternatives

- **Dropping the architect everywhere:** rejected; in an app a designer with a clean context is worth it, and for
  risk work in the template too.
- **Dropping the spec review:** rejected; it is the only independent check before the build.
- **Keeping the tester everywhere:** rejected; outside risk work the handover costs more than it catches, and the reviewer checks the
  tests per acceptance criterion.

## Consequences

- An ordinary feature in the template costs four subagents (architect, spec review, developer, reviewer) instead of five, three
  with a mini spec; risk work five.
- Accepted risk: tests by the builder can mirror its own approach. The reviewer checks them per acceptance criterion; for
  risk work the separate tester stays.
- R-WORK-04, R-WORK-05, R-WORK-07 and R-WORK-19 follow this ADR; so do `AGENTS.md`, `CLAUDE.md`, the agent files, the skill `spec`
  and `docs/dod.md`.
