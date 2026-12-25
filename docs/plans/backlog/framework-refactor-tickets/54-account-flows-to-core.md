# 54: The other account flows to core

**What to build:** login, invitation, own account and the rest of account management also come from core.

**Blocked by:** 49, 53

**Lands:** the owner (auth, core, permissions). Risk work (R-WORK-04): a separate tester

**Status:** waits

**Spec:** `docs/template/specs/account-module.md`, PR 3 to PR 7

**Source:** ST-17 in `docs/roadmap.md`; owner decision 22 December 2026 (D45); `../app-updates.md` §5

- [ ] One PR per flow: account actions (API only), invitation with its mail, own account with sessions and export, login with the second step, admin
      screens of ST-22 as far as they exist
- [ ] Per flow the same conditions as in 53
- [ ] In an assembled app no account route, screen or test is a seed file, except the files that the spec names under "What the app holds", such as the thin route files; a test on the classes
      proves it
- [ ] The starter docs and the golden path no longer point to app files of the account code as the example; the files feature takes that place
- [ ] The roadmap line of ST-17 is ticked with its proof
- [ ] `safeRedirect` compares whole path segments: today it drops every return path that starts with the text of the login path, so with login `/in` also `/instellingen` (fails safe,
      not an open redirect; a change in behaviour, so not in 53)
- [ ] `scripts/kit/feiten-secties.mjs` finds the handler file of a moved account route without a list by hand (`inCore`)
