# 80: Skill `tdd`

**What to build:** tests that fail for the right reason and break when the behavior breaks, for whoever writes them: consultant, `developer` or `tester`.

**Blocked by:** 74

**Lands:** the owner (`.claude/**`, `starter/**`)

**Status:** ready-for-agent

**Source:** `../skills-plugin.md` §3; superpowers and supermatt `tdd`; supermatt `improve-tests`; lessons #1536, #1145 and #1208

- [ ] Name the break: each test says which fault it catches. Cheapest level that catches it
- [ ] The failing run is seen, and it fails on the behavior, not on an import or a typo
- [ ] No test that reads source text to prove behavior; a completeness list has an independent count (#1536, #1145)
- [ ] The rules on tests in `developer.md` and `tester.md` that say the same move into it, so they stand in one place
- [ ] Tried as in ticket 74. Two tasks come from the test defects of run 3 (ticket 19)
