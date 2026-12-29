# 62: One real update in a real repository

**What to build:** the whole route is shown once outside the tests, before an app depends on it.

**Blocked by:** 54, 56, 59, 60, 61

**Lands:** the owner (tags the releases, lands the update)

**Status:** the update from 0.6.0 to 0.7.0 is on `main` of `BramLambertJansen/app-starter-trial` since 27 December 2026 (its PR 2), and Renovate reports 0.9.0 there since 29 December 2026 (its PR 3, which stays open). Done

**Source:** `../app-updates.md` §12; P19

- [x] Two releases in the starter repository, both landed and tagged by the owner; the trial repository starts again from the first, since that of the
      starter proof (41) has no `.kit/owned.json`
- [x] The second release adds a required check, and the live ruleset of the repository has it afterwards: `build`. The owner imported `.github/ruleset.json` by hand on 27 December 2026; the live rules list all 16 checks. Not tried on GitHub: `scripts/github-ruleset.mjs`
- [x] It has its own table, screen, rule and skill extension
- [x] `pnpm kit:update` makes the PR; CI is green; zero app files change, and nothing conflicts in account code (ST-17): 9 kit files replaced, 1 added, `.github/ruleset.json` and the birth card changed; all 16 checks green in one round
- [x] Renovate reports a new release: PR 3 changes only the tag in `.kit/owned.json`, `check:kit` is red on it and names the command, the other 15 checks are green. Renovate stood in silent mode there and reported nothing for almost two days; about a minute after the owner turned that off, turned Automated PRs on and started a run, the PR and the Dependency Dashboard were there (now in the docs). Both switches changed together, so whether the second is needed is not proven
- [x] One lesson is filed from that repository and one edited kit file is refused. Lesson #1865, with its label. In a scratch copy with two edited kit files both `pnpm kit:update` and `check:kit` refuse and name them; without the edits both are fine
- [x] Tokens, rounds and prompts of the update are recorded; what went wrong is fixed or filed. F2 is done
      The update itself, from the plan to an open PR with a green `check:kit`: 8 calls, 1.7M tokens, $1.83 at list price, most of it the long context of this session; one question to the owner; one CI round. The command took 9 seconds to show and 6 to apply
      Went wrong: `check:kit` did not start in a public repository until the owner made an Actions policy (now in the docs), and a missing row in `db/ids.json` gave a message about the wrong cause (#1865)
