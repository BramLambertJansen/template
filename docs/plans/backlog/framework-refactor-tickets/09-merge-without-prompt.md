# 09: Land without a prompt

**What to build:** the agent lands a green, reviewed plan-only or non-owner PR without a permission prompt; the landing
script itself refuses what the owner must land.

**Blocked by:** nothing any more: 07, 08, 37 and 40 are done

**Lands:** the owner (settings and a floor script)

**Status:** part done (#1527: refusals and head check); the `ask` rule stays for now: on 27 December 2026 the owner chose to decide on it after 1 January 2027. It then goes in a PR of its own

**Source:** P11, D2, B1, lesson #1517

**Split (owner, 2026-12-19):** the refusals and the head check land first (spec agent-samenvoegen AC-14 to AC-16); they
held also during the temporary exception, which lifted only the owner-path and spec-status refusals and is gone since ticket 36. Removing the
`ask` rule waits for the starting measurements of 07 and is a PR of its own.

- [x] The script refuses a PR that touches an owner path or a floor file (from ticket 08), deletes a test, or changes
      settings, hooks or workflows; one test per refusal
- [x] Head check: a review package exists for exactly the landed head (#1517). It does not prove that a reviewer approved
      that head; ticket 37 settles that before the `ask` rule goes
- [ ] The `ask` rule on the landing script is removed in the same PR; the pinned settings fixture updated
- [ ] The same choice for an app, where the guard asks before the landing script runs (from ticket 94)
- [ ] The `ask` rules on hooks, settings, `.github/` and the gate files stay
