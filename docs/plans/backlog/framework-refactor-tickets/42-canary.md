# 42: Trial build in the starter (canary)

**What to build:** an agent builds one real feature in a freshly assembled starter, from request to green PR, so that the first real app does not find
out what does not work there.

**Blocked by:** 41 (done) and 62: the starter as the first real app gets it (F2)

**Lands:** the owner (what it leads to in `starter/**`)

**Status:** waits for F2. No ticket of F2 waits for it

**Source:** P5, D5, D52 (owner, 23 December 2026: no measurement rounds); review of 22 December 2026

- [ ] One run, before the first real app. The feature is that of the ultra brief ("manage customers", `docs/operations/token-baseline.md`), written for an app:
      that brief names the template's rulebook and `pnpm meting:tokens`, and neither ships
- [ ] The run ends green on the ultra route, and the reviewer finds no rule, command or file that an app does not have
- [ ] What got stuck becomes a repair in the starter or a lesson, each with its place
- [ ] No token target, no starting value and no second run to compare with. The usual retro numbers stand in the PR
