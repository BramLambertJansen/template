# 40: Gaps in the floor list

**What to build:** the floor list also names the security outcomes of the product that already have a test, so a cleanup
cannot thin them out unseen. Titles, two small tests and a few protected files; no new mechanism.

**Blocked by:** None. **Blocks stages F and G**

**Lands:** the owner (`.kit/**`, tests)

**Status:** ready-for-agent

**Source:** review of 22 December 2026; spec `floor-list` (known limits)

- [ ] One title each for: refusal of cross-site requests, one-time codes, lockout or rate limit, closed auth endpoints, no
      dev login outside local, the production start-up checks, a spoofed `owner_id`, an expired session
- [ ] The two inner tests "trustDevice is refused" and "turning off 2FA sets the session back to password"
      (`test/auth/auth.int.test.ts`), and the guards on test password hashing and on `security definer` functions
- [ ] The supply-chain title checks the values themselves (release age, trust policy, build scripts) instead of comparing
      with a fixture (`test/rails/claude-sandbox-werkstraat.test.ts:138-140`)
- [ ] One test that every external action in `.github/workflows` and `starter/github/workflows` is pinned to a full SHA
- [ ] The attack corpora and the security registry (`test/hooks/rolhek-aanvalscorpus.ts`, `test/hooks/rolhek-padcorpus.ts`,
      `test/security/resources.ts`) count as floor files for the landing script
- [ ] A keep list for cleanup candidate 10: tests under `test/rails`, `test/hooks` and `test/scripts` that guard product,
      database or agent boundaries
