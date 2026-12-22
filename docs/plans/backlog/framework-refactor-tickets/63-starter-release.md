# 63: Release to the starter repository

**What to build:** every release of the kit stands in `BramLambertJansen/app-starter` as its production version, made by one command.

**Blocked by:** 41, 50

**Lands:** the owner (`scripts/**`, and the release PR in the starter repository). Risk work: it writes to another repository

**Status:** waits

**Source:** D46; `../app-updates.md` §13

- [ ] Look first at what is in the repository since 17 December: the history holds nothing private, and what of it can stay. The owner then makes it public; ticket 41
      may use the same repository for its proof
- [ ] `pnpm starter:release <tag>` assembles a released kit tag, replaces the whole content of a branch there and opens the PR. It refuses a commit without a tag, a tag that already has a release
      and any other target repository
- [ ] A file that is no longer in the assembly disappears there too; a test for it
- [ ] The PR text gives the release notes, the added and deleted files, and the step that puts the tag on the landed commit. The command refuses to give that step when the landed tree differs
      from the assembly
- [ ] `main` there has a ruleset: only through a PR with green checks. Tags cannot be moved or deleted
- [ ] Renovate is off in the starter repository; versions come from the kit
- [ ] Rules that bind the agent to one repository (role gate, `pr:create`, `pr:merge`) get this route by name and nothing wider
- [ ] `docs/how-it-works.md`, `docs/nieuwe-app.md` and the release procedure name this route
