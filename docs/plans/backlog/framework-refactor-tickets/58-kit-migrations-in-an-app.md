# 58: Kit migrations in an app

**What to build:** an app can take a kit migration that is older than its own newest one.

**Blocked by:** 55

**Lands:** the owner (a gate). Risk work: a separate tester

**Status:** waits

**Source:** spec `template-update`; `../app-updates.md` §9

- [ ] `check:migrations` lets an older added migration through only when its path and hash are in `.kit/owned.json`; an older one of the app stays refused.
      The exemption of spec `migration-safety` (its Known limits) follows the same file, so it also holds in an app made from the starter
- [ ] Proof with the real build in the runner: a kit migration older than one of the app, with a new core function, gives a green `check:migrations`,
      `check:snapshot` and `test:db`
- [ ] The kit has reserved names for new objects and a pattern for migration versions, with a fixed list of the names it already has. `check:migrations` refuses an app
      migration that uses them and a new kit migration that does not
- [ ] A kit migration that still clashes is red in `check:snapshot`, in the build in version order as well as in the second one, and the message says that the
      update waits for the kit
- [ ] A listed replacement of a kit migration works: an app without the old one takes the new one, an app with the old one keeps it, and a replacement that is
      not listed is refused. The release PR in the starter repository is green with a listed one
- [ ] The kit's own `check:migrations` accepts only a listed replacement, with a red test for one that is not listed. A test builds both routes and finds the same
      schema. R-DB-07 gets this exception in the rulebook and `AGENTS.md`; the PR asks the owner for it by name
- [ ] The release carries the list of replaced migrations (§13)
- [ ] The starter ships the route that takes the generated schema from the CI log, so an update can be finished without docker
- [ ] The spec `template-update` and its rule in the rulebook follow
