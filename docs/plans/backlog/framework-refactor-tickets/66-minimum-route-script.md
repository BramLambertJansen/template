# 66: The minimum route from a script

**What to build:** a script reads the lowest allowed route from paths: at intake from the paths expected, before review from the real diff. So the
route does not hang on an agent's judgment alone.

**Blocked by:** 65

**Lands:** the owner (`scripts/**`); the change to the landing script is its own PR

**Status:** built (spec `minimum-route`), the owner lands it: PR 1 the landing script (#1677), PR 2 the route script

**Source:** plan §4 stage F ("how the minimum route is read"), D16, D42, D48, P15

- [x] `node scripts/kit/feiten.mjs` gets a form that takes several paths and prints one conclusion: the minimum route, and per path that raises it one
      line with the reason. It reuses the path table and `.kit/floor.json`; no second list of paths
- [x] It says what it cannot see: money, concurrency or a wider trust boundary do not show in a path. The output names the risk list, and the
      consultant answers it. An unknown path, a failed read or an empty list never gives lite
- [x] D48: an owner path decides who lands it, not by itself the route. The paths that guard the work (the list of ticket 65) give ultra. The one way down is a statement by the consultant, with
      its reason, that the change alters no rule, decision, right or instruction. The `reviewer` checks exactly that, not only whether it is text; in doubt it stays ultra
- [x] The guard paths come from existing lists (`besluit-pr` in the path table, the floor files). Where a file mixes rules (`AGENTS.md`, `docs/framework.md`, agent files, skills), the
      script names the file and the consultant and `reviewer` judge the content
- [x] `reviewpakket.mjs` prints the minimum of the real diff next to the chosen route. The reviewer treats a chosen route below it as blocking; the route
      goes up, never down (D42)
- [x] The PR body holds one line with the route and its reason. `pnpm pr:merge` refuses a PR on ultra, or without that line, so the owner lands every ultra
      PR also when no owner path is touched. `pnpm pr:preflight` then names the owner too; today it reads paths only
- [x] A test per kind of path and per failure; corpus: the paths of ten landed PRs, with the expected route written down first
- [x] The starter has no such script: there the list in its `AGENTS.md` decides, until F2 brings the landing floor (ticket 56)
