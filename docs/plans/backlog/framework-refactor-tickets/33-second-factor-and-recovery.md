# 33: Second factor and account recovery

**What to build:** a change of the second factor, the password or the email address ends everything that was open before
it, as R-AUTH-02 and ADR 0041 already require. Independent of the refactor.

**Blocked by:** None (can start immediately)

**Lands:** the owner (core auth, `scripts/**`). Risk work (R-WORK-04): spec first, a separate tester

**Status:** ready-for-agent

**Source:** review of 22 December 2026, read in the code and not reproduced: `src/core/api/auth/hooks.ts`,
`src/core/api/auth/reset-password.ts`, `src/core/api/auth/profile.ts`, `scripts/admin-create.mjs`

First PR, sessions and links (#1632, `eigen-account/AC-16` to `AC-30`):

- [x] Turning TOTP on or off ends every other session of the user; a test with two browsers
- [x] With TOTP on, the TOTP setup data and turning TOTP off need an `mfa` session, as `/change-password` does today
- [x] A password change also ends a login attempt that waits for its second step
- [x] A password change and a confirmed email change remove open reset links
- [x] A reset works the same however the token is passed, or accepts it in the body only

Second PR, the emergency command `admin:create`:

- [ ] With both reset flags the old password is unusable before the second factor is cleared. Until this is built, one
      line in `docs/operations/eerste-admin.md` gives the order: reset the password first, clear 2FA after it is set
- [ ] Clearing 2FA with the command leaves an audit row (migration and pgTAP test)
- [ ] The command refuses a non-local `APP_ORIGIN` or database together with a local SMTP host (a value can come unseen from
      `.env.local`). It can build on `scripts/db/database-guard.mjs` (#1623)
