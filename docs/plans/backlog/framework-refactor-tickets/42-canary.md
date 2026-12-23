# 42: Canary

**What to build:** the ultra brief runs once in an assembled starter and ends green. The first run
gives the first number for what work in an app costs; the second, after the levers, closes the stop rule of plan §5.

**Blocked by:** 41

**Lands:** the owner (the brief and the result are in `docs/operations/token-baseline.md`)

**Status:** ready-for-human (the owner starts the run)

**Source:** P5, D5, D21, P20; review of 22 December 2026

- [ ] A starter version of the ultra brief, fixed before the run. The current brief names the template's rulebook and
      `pnpm meting:tokens`, and neither ships. The lead session counts the tokens with the template's script
- [ ] The run is recorded with tokens, prompts and CI rounds as the **app starting value** (n=1, a coarse signal), with its green commit and the place where its code is kept,
      because the second run is compared with that code (D51)
- [ ] The first run comes before F1 (ticket 65) and F2 change the starter, and does not wait for round 1. If one of them lands first, the run uses a
      starter assembled from the last commit before it; the record names the commit
- [ ] After F1 and F2, before the first real app, the same run again: green and not dearer than the starting value beyond a wide margin set beforehand, which
      `docs/operations/token-baseline.md` then records next to "one run" (P20, vision
      V7). It cannot show what stages B to D did to app work, because no app value from before them exists
- [ ] The result of the second run gets the side-by-side review of D51 against the first: it is the only measurement in an app, and a worse result fails it
