# 09: Land without a prompt

**What to build:** the agent lands a green, reviewed plan-only or non-owner PR without a permission prompt; the landing
script itself refuses what the owner must land.

**Blocked by:** 07, 08

**Lands:** the owner (settings and a floor script)

**Status:** ready-for-agent

**Source:** P11, D2, B1, lesson #1517

**Split (owner, 2026-12-19):** the refusals and the head check land first (spec agent-samenvoegen AC-14 to AC-16); they
hold also during the temporary exception, which keeps lifting only the owner-path and spec-status refusals. Removing the
`ask` rule waits for the starting measurements of 07 and is a PR of its own.

- [ ] The script refuses a PR that touches an owner path or a floor file (from ticket 08), deletes a test, or changes
      settings, hooks or workflows; one test per refusal
- [ ] Head check: the landed head equals the reviewed head (#1517)
- [ ] The `ask` rule on the landing script is removed in the same PR; the pinned settings fixture updated
- [ ] The `ask` rules on hooks, settings, `.github/` and the gate files stay
