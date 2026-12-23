# 70: The three briefs on the new routes

**Status:** lapsed on 23 December 2026 (D52): there is no measurement round that would use the briefs. They stay as they are, as part of the
benchmark (ticket 71)

**Source:** D21, D47, D52

**For whoever uses a brief again.** They still name the routes from before F1. Checked against the rules of 23 December 2026:

- Lite: "light route (lite once stage F renames it)" is the lite route, and the main session builds and writes the failing test, not the `developer`.
- Full: the plan is the brief of the skill `spec` in the PR, with no architect, spec or ADR. A criterion of `bestandsopslag` that becomes untrue
  still changes along (R-WORK-07).
- Ultra: "the full route" and "risk work" are the ultra route. The main session writing the spec is a difference from ADR 0128.
- An assignment counts as the yes on the plan card when it says it runs without the owner and holds goal, scope and done criteria (skill `intake`).
- `node scripts/kit/feiten.mjs route` on the files of the starting runs gives lite for #1556, full for #1573 and #1575 and ultra for #1579 and #1580, so
  each brief fits its route.
