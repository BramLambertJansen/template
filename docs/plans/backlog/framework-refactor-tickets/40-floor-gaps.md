# 40: Gaps in the floor list

**What to build:** the floor list also names the security outcomes of the product that already have a test, so a cleanup
cannot thin them out unseen. Titles, two small tests and a few protected files; no new mechanism.

**Blocked by:** None. **Blocks the build of F2, stage G and the `ask` rule of 09**

**Lands:** the owner (`.kit/**`, tests)

**Status:** built (spec `floor-list` AC-5 to AC-8, spec `agent-samenvoegen` AC-14); done when the owner lands it

**Source:** review of 22 December 2026; spec `floor-list` (known limits)

- [x] One title each for: refusal of cross-site requests, one-time codes, lockout or rate limit, closed auth endpoints, no
      dev login outside local, the production start-up checks, a spoofed `owner_id`, an expired session
- [x] The two inner tests "trustDevice is refused" and "turning off 2FA sets the session back to password"
      (`test/auth/auth.int.test.ts`), and the guards on test password hashing and on `security definer` functions
- [x] The supply-chain title checks the values themselves (release age, trust policy, build scripts) instead of comparing
      with a fixture (`test/rails/claude-sandbox-werkstraat.test.ts:138-140`)
- [x] One test that every external action in `.github/workflows` and `starter/github/workflows` is pinned to a full SHA
- [x] The attack corpora and the security registry (`test/hooks/rolhek-aanvalscorpus.ts`, `test/hooks/rolhek-padcorpus.ts`,
      `test/security/resources.ts`) count as floor files for the landing script
- [x] The landing script refuses a change to itself and to `scripts/kit/merge-door.mjs` as hard as one to the other floor scripts
      (`VLOER_EIGEN` in `scripts/kit/pr-merge.mjs`), and the test that proves those refusals
      (`test/scripts/pr-merge-vloer.test.ts`) is on the floor list
- [x] The hard-core titles of `test/starter/guard.test.ts` are on the floor list: P9 leans on that file
- [x] A keep list for cleanup candidate 10: tests under `test/rails`, `test/hooks` and `test/scripts` that guard product,
      database or agent boundaries. The files stand in `.kit/floor.json`, so the list is checked
