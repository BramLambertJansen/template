# 63: Release to the starter repository

**What to build:** every release of the kit stands in `BramLambertJansen/app-starter` as its production version, made by one command.

**Blocked by:** 41, 50; both done

**Lands:** the owner (`scripts/**`, and the release PR in the starter repository). Risk work: it writes to another repository

**Status:** done: the command (#1735, ADR 0130) and the first release, 0.5.0 (#1810), on 26 December 2026. Renovate is off in the starter: checked by the owner on 25 December

**Source:** D46; `../app-updates.md` §13

- [x] After the look at the history in 41, the owner makes the repository public and switches on the setting Template repository
- [x] `pnpm starter:release <tag>` assembles a released kit tag, replaces the whole content of a branch there and opens the PR. It refuses a commit without a tag, a tag of another form or outside the history of the kit's `main`, a tag that already has a release
      and any other target repository
- [x] A trial run on an untagged commit makes the tree and shows the diff, without a PR
- [x] A place in the release for what §13 lists under `.kit/`. This ticket brings the release notes only and is done with those; later come from 55 the classes of 49 and the check, 57 the adopted extensions, 58 the replaced
      migrations, 59 the update
- [x] A file that is no longer in the assembly disappears there too; a test for it
- [x] The PR text gives the release notes, the added and deleted files, and the step that puts the tag on the landed commit. The command refuses to give that step when the landed tree differs
      from the assembly
- [x] `main` there has a ruleset: only through a PR with green checks. Tags cannot be moved or deleted
- [x] Renovate is off in the starter repository; versions come from the kit
- [x] Rules that bind the agent to one repository (role gate, `pr:create`, `pr:merge`) get this route by name and nothing wider
- [x] `docs/how-it-works.md`, `docs/nieuwe-app.md` and the release procedure name this route
- [x] An app made with `pnpm app:init` keeps the starter tests, which turn red on its first own e2e or API test (no class, ticket 49). Replace that
      route, or run those tests only in the template; no catch-all class

**Proof of the first release** (starter-release, Test plan step 4), as `pnpm starter:release template-v0.5.0` printed it at each step:

```text
PR #4 https://github.com/BramLambertJansen/app-starter/pull/4
template-v0.5.0 landed as 7c6ad819468a1e6fa7825cede1f32f5d658d50ca, equal to the assembly. The owner tags it: https://github.com/BramLambertJansen/app-starter/releases/new?tag=template-v0.5.0&target=7c6ad819468a1e6fa7825cede1f32f5d658d50ca&title=template-v0.5.0
template-v0.5.0 is released: the tag in the starter is on main (7c6ad819468a1e6fa7825cede1f32f5d658d50ca) and equal to the assembly
```

Both rulesets there are active, without bypass actors: `main` only through a PR with green checks, and `template-v*` tags cannot be moved or deleted (read through the GitHub API on 26 December 2026).
