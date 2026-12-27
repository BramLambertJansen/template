# 62: One real update in a real repository

**What to build:** the whole route is shown once outside the tests, before an app depends on it.

**Blocked by:** 54, 56, 59, 60, 61

**Lands:** the owner (tags the releases, lands the update)

**Status:** started on 27 December 2026. The required check that the second release adds is `build` (spec `../../../template/specs/starter-build-check.md`); the trial repository is `BramLambertJansen/app-starter-trial`, public, from starter 0.6.0. The second release holds ticket 59 piece 3b (#1861) too

**Source:** `../app-updates.md` §12; P19

- [ ] Two releases in the starter repository, both landed and tagged by the owner; the trial repository starts again from the first, since that of the
      starter proof (41) has no `.kit/owned.json`
- [ ] The second release adds a required check, and the live ruleset of the repository has it afterwards
- [ ] It has its own table, screen, rule and skill extension
- [ ] Renovate reports the second release; `pnpm kit:update` makes the PR; CI is green; zero app files change, and nothing conflicts in account code (ST-17)
- [ ] One lesson is filed from that repository and one edited kit file is refused
- [ ] Tokens, rounds and prompts of the update are recorded; what went wrong is fixed or filed. F2 is done
