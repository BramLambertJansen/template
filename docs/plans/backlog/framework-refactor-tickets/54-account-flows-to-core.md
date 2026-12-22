# 54: The other account flows to core

**What to build:** login, invitation, own account and the rest of account management also come from core.

**Blocked by:** 49, 53

**Lands:** the owner (auth, core, permissions). Risk work (R-WORK-04): a separate tester

**Status:** waits

**Source:** ST-17 in `docs/roadmap.md`; owner decision 22 December 2026 (D45); `../app-updates.md` §5

- [ ] One PR per flow: account actions, invitation with its mail, own account with sessions and export, login with the second step, admin
      screens of ST-22 as far as they exist
- [ ] Per flow the same conditions as in 53
- [ ] In an assembled app no account route, screen or test is a seed file, except the thin route files if the spec of 52 gives those to the app; a test on the classes
      proves it
- [ ] The starter docs and the golden path no longer point to app files of the account code as the example; the files feature takes that place
- [ ] The roadmap line of ST-17 is ticked with its proof
