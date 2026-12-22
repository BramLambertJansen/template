# 56: Kit migrations in an app

**What to build:** an app can take a kit migration that is older than its own newest one.

**Blocked by:** 53

**Lands:** the owner (a gate). Risk work: a separate tester

**Status:** waits

**Source:** spec `template-update`; `../app-updates.md` §9

- [ ] `check:migrations` lets an older added migration through only when its path and hash are in `.kit/owned.json`; an older one of the app stays refused
- [ ] Proof with the real build in the runner: a kit migration older than one of the app, with a new core function, gives a green `check:migrations`,
      `check:snapshot` and `test:db`
- [ ] A kit migration that clashes with one of the app is red in `check:snapshot`, and the message says that the update waits for the kit
- [ ] The starter ships the route that takes the generated schema from the CI log, so an update can be finished without docker
- [ ] The spec `template-update` and its rule in the rulebook follow
