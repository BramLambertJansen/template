# 59: `pnpm kit:update` with its proof

**What to build:** one command brings an app to a newer kit and leaves its own files alone.

**Blocked by:** 55, 57, 58 (pieces 1 to 3)

**Lands:** the owner. Risk work: the test below comes first, from a separate tester

**Status:** waits

**Source:** D26, D27; `../app-updates.md` §8

- [ ] **The proof:** an app from tag N, with its own edits and a newer migration, goes to N+1 with a changed, a deleted and a renamed kit file, a
      changed seed file and an older kit migration. Zero app files change and the checks are green
- [ ] Every row of the table in §8 has a test; until 58 piece 4 a changed, deleted or renamed migration always blocks. A block names every file at once and leaves the worktree unchanged
- [ ] `package.json` is merged per key; a dependency that both changed takes the higher version and the PR text names it. The tied
      keys of §3 take the kit's version, and an app-side change to a script that a required check runs blocks. The other merged files keep the entries of the app
- [ ] The release notes name the lessons a release solves. The PR text lists the app's `kit-lesson: #<nr>` markers whose lesson the new release solves, so the workaround can go, with the full
      `owner/repo#nr` of the kit. It also lists the `kit-lesson: to-file` markers: lessons that were never sent (ADR 0127 point 5)
- [ ] `--take-kit <path>` is for the owner only and prepares the lesson that D27 asks for
- [ ] The unit is one addition, not one file (spec app-extensions, `.kit/adopted-extensions.json`); this ticket builds the function that computes its hash, and the PR text names an extension whose skill is gone
- [ ] An adopted addition with the adopted hash is removed in its own commit, also when the kit adopted it in a skipped release; a changed one stays and is named (D35). This is the only exception to
      zero changed app files
- [ ] The update succeeds with the kit unreachable, also from N to N+2 with a release note, an adopted extension and a `db/init` step in N+1
- [ ] A kit file that the new release drops goes out of the app, also outside the kit's own folders, such as an old workflow: `check:kit` does not see it there (spec check-kit, Edge cases)
- [ ] `check:kit` on a PR that only changes the tag, such as the notice of Renovate, names the exact command: `pnpm kit:update <tag>`, on a new branch from `main` (moved here from ticket 60, because the command did not exist yet). The note of the kit release in `starter/renovate.json` names it too
- [ ] The update code comes from the new tag; the app holds only the small starter script
- [ ] After its merge, `kit:update` runs the rules of `kit-merged.mjs` of the new tag, so it writes what `check:kit` wants (spec check-kit-shared): `package.json` in its plain form with every closed key and tied script of the new release, a package that became the kit's gone from the app's other section, in the lists first the kit's lines and then the app's entries without those that the kit has now; an own config that the new release refuses blocks the update and is named
- [ ] The PR text has the release notes between the tags and the kit changes in seed files; the PR lands with the owner
- [ ] When the ruleset changed, the PR text gives the exact step and its moment; `scripts/github-ruleset.mjs` can do the step before and the one after
      landing; a test for an added, a removed and a renamed check. When `db/init` changed, it gives the
      steps for existing databases, and a release without them is refused. The starter ships `docs/operations/rollen.md` for this
- [ ] `START-NIEUWE-APP.md`, `docs/nieuwe-app.md` (both say "no update route yet") and the update procedure name this route for starter apps, and so does step 4 of `docs/operations/st-09-praktijkproef.md` (from ticket 45)
