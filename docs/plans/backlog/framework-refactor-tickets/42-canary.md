# 42: Trial build in the starter (canary)

**What to build:** an agent builds one real feature in a freshly assembled starter, from request to green PR, so that the first real app does not find
out what does not work there.

**Blocked by:** nothing any more; 41 and 62 are done: the starter as the first real app gets it (F2)

**Lands:** the owner (what it leads to in `starter/**`)

**Status:** the run is done (29 December 2026, draft PR 17 in `app-starter`, never to be landed); open is one repair, #1937

**Source:** P5, D5, D52 (owner, 23 December 2026: no measurement rounds); review of 22 December 2026

- [x] One run, before the first real app. The feature is that of the ultra brief ("manage customers", `docs/operations/token-baseline.md`), written for an app:
      that brief names the template's rulebook and `pnpm meting:tokens`, and neither ships
- [ ] The run ends green on the ultra route, and the reviewer finds no rule, command or file that an app does not have. The 15 required checks were green.
      Texts did name files that only the template has: #1937 repairs them and adds a check
- [x] What got stuck becomes a repair in the starter or a lesson, each with its place: needless questions of the guard (#1934), a server error on unusable
      list input (#1932), nullable fields in the security suite (#1935), names an app does not have (#1937)
- [x] No token target, no starting value and no second run to compare with. The usual retro numbers stand in the PR
