# 09: Land without a prompt

The part "without a prompt" lapsed on 2 January 2027, see Status.

**What to build:** the agent lands a green, reviewed plan-only or non-owner PR without a permission prompt; the landing
script itself refuses what the owner must land.

**Blocked by:** nothing any more: 07, 08, 37 and 40 are done

**Lands:** the owner (settings and a floor script)

**Status:** done (#1527: refusals and head check). The `ask` rule stays: on 2 January 2027 the owner chose to keep the question before every landing. The script does not see
changed behavior on route full, which the owner lands (R-REPO-01), so the question is what stops that one

**Source:** P11, D2, B1, lesson #1517

**Split (owner, 2026-12-19):** the refusals and the head check land first (spec agent-samenvoegen AC-14 to AC-16); they
held also during the temporary exception, which lifted only the owner-path and spec-status refusals and is gone since ticket 36. Removing the
`ask` rule, planned as a PR of its own, lapsed on 2 January 2027.

- [x] The script refuses a PR that touches an owner path or a floor file (from ticket 08), deletes a test, or changes
      settings, hooks or workflows; one test per refusal
- [x] Head check: a review package exists for exactly the landed head (#1517). It does not prove that a reviewer approved
      that head; ticket 37 settles that before the `ask` rule goes
- [x] Lapsed (owner, 2 January 2027): the `ask` rule on the landing script is removed
- [x] Lapsed with it, nothing changes there: the same choice for an app, where the guard asks before the landing script runs (from ticket 94)
- [x] The `ask` rules on hooks, settings, `.github/` and the gate files stay
