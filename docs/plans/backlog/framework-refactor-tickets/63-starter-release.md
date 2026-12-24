# 63: Release to the starter repository

**What to build:** every release of the kit stands in `BramLambertJansen/app-starter` as its production version, made by one command.

**Blocked by:** 41, 50; both done

**Lands:** the owner (`scripts/**`, and the release PR in the starter repository). Risk work: it writes to another repository

**Status:** ready-for-agent

**Source:** D46; `../app-updates.md` §13

- [ ] After the look at the history in 41, the owner makes the repository public and switches on the setting Template repository
- [ ] `pnpm starter:release <tag>` assembles a released kit tag, replaces the whole content of a branch there and opens the PR. It refuses a commit without a tag, a tag of another form or outside the history of the kit's `main`, a tag that already has a release
      and any other target repository
- [x] A trial run on an untagged commit makes the tree and shows the diff, without a PR
- [x] A place in the release for what §13 lists under `.kit/`. This ticket brings the release notes only and is done with those; later come from 55 the classes of 49 and the check, 57 the adopted extensions, 58 the replaced
      migrations, 59 the update
- [x] A file that is no longer in the assembly disappears there too; a test for it
- [x] The PR text gives the release notes, the added and deleted files, and the step that puts the tag on the landed commit. The command refuses to give that step when the landed tree differs
      from the assembly
- [ ] `main` there has a ruleset: only through a PR with green checks. Tags cannot be moved or deleted
- [ ] Renovate is off in the starter repository; versions come from the kit
- [ ] Rules that bind the agent to one repository (role gate, `pr:create`, `pr:merge`) get this route by name and nothing wider
- [x] `docs/how-it-works.md`, `docs/nieuwe-app.md` and the release procedure name this route
- [x] An app made with `pnpm app:init` keeps the starter tests, which turn red on its first own e2e or API test (no class, ticket 49). Replace that
      route, or run those tests only in the template; no catch-all class
