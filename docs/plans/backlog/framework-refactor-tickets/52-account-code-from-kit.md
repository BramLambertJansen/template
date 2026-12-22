# 52: Account code from the kit

**What to build:** fixes in login, invitation, own account and account management reach every app through an update.

**Blocked by:** 51 and the owner decision on ST-17 (`../app-updates.md` §5)

**Lands:** the owner (auth and permissions). Risk work (R-WORK-04)

**Status:** waits (owner decision first)

**Source:** ST-17 in `docs/roadmap.md`; `../app-updates.md` §5; D44

- [ ] The routes, contracts, screens, mail and tests of the account code get class kit at their present path (way A), or follow the chosen way
- [ ] They import app files only through the parts of ticket 51
- [ ] HTTP paths, contracts, error codes and texts are unchanged; the existing tests stay green
- [ ] The starter docs say what an app can change here (theme, texts, menu) and that anything else is a lesson
- [ ] The roadmap line of ST-17 follows the decision
