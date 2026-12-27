# 59: `pnpm kit:update` with its proof

**What to build:** one command brings an app to a newer kit and leaves its own files alone.

**Blocked by:** nothing any more: 55, 57 and 58 (pieces 1 to 3) are on `main`

**Lands:** the owner. Risk work: the test below comes first, from a separate tester

**Status:** cut in four pieces (agreed by the owner on 26 December 2026), each its own PR, all ultra, each with its own plan card and yes:

1. The command shows the whole plan of an update and every block at once, and writes nothing. In two PRs: first the plan as data, then the command. Spec: `../../../template/specs/kit-update.md`. On `main`: the plan (#1830) and the command (#1831)
2. The command does the update: it all goes well or nothing changes, with the proof from tag N to N+1. On `main` since 27 December 2026, in two PRs (#1849, #1852)
3. The PR text says what the owner has to know and do. In parts: 3a the text itself, on `main` (#1858); 3b the steps for the ruleset, built, the owner lands it; `db/init` and lessons when there is a reason
4. The two exceptions: `--take-kit`, and removing an adopted addition. Blocked by 2, and built only when first needed (owner, 26 December 2026): the update code comes from the
   new tag, so it also reaches an app that exists by then. Until then an edited kit file blocks, and an adopted addition stays and is named

**Source:** D26, D27; `../app-updates.md` §8

**Piece 1**

- [x] Every row of the table in §8 has a test; until 58 piece 4 a changed, deleted or renamed migration always blocks. A block names every file at once and leaves the worktree unchanged
- [x] `package.json` is merged per key; a dependency that both changed takes the higher version and the command names it. The tied
      keys of §3 take the kit's version, and an app-side change to a script that a required check runs blocks. The other merged files keep the entries of the app
- [x] A kit file that the new release drops goes out of the app, also outside the kit's own folders, such as an old workflow: `check:kit` does not see it there (spec check-kit, Edge cases)
- [x] The update code comes from the new tag; the app holds only the small starter script
- [x] After its merge, `kit:update` runs the rules of `kit-merged.mjs` of the new tag, so it writes what `check:kit` wants (spec check-kit-shared): `package.json` in its plain form with every closed key and tied script of the new release, a package that became the kit's gone from the app's other section, in the lists first the kit's lines and then the app's entries without those that the kit has now; an own config that the new release refuses blocks the update and is named

**Piece 2**

Spec: `../../../template/specs/kit-update-apply.md`. In two PRs: 2a the command with its guard and proof, 2b the message of `check:kit`, the note of Renovate and the docs. **No kit release goes out before 2b is on `main`**; it is since 27 December 2026 (#1849, #1852).

- [x] **The proof:** an app from tag N, with its own edits and a newer migration, goes to N+1 with a changed, a deleted and a renamed kit file, a
      changed seed file and an older kit migration. Zero app files change and the checks are green
- [x] The update succeeds with the kit unreachable, also from N to N+2 with a release note, an adopted extension and a `db/init` step in N+1
- [x] `START-NIEUWE-APP.md`, `docs/nieuwe-app.md` (both say "no update route yet") and the update procedure name this route for starter apps, and so does step 4 of `docs/operations/st-09-praktijkproef.md` (from ticket 45)
- [x] `check:kit` on a PR that only changes the tag, such as the notice of Renovate, names the exact command: `pnpm kit:update <tag>`, on a new branch from `main` (moved here from ticket 60, because the command did not exist yet). The note of the kit release in `starter/renovate.json` names it too
- [x] The writer refuses a path outside the worktree or in `.git`, or one that a Mac or Windows disk reads as another (`git~1`, a trailing space or dot, `C:`, an invisible character), and a delete never takes a file of the app that differs only in capitals

**Piece 3**

- [ ] The release notes name the lessons a release solves. The PR text lists the app's `kit-lesson: #<nr>` markers whose lesson the new release solves, so the workaround can go, with the full
      `owner/repo#nr` of the kit. It also lists the `kit-lesson: to-file` markers: lessons that were never sent (ADR 0127 point 5). The markers are read with `markersIn()` of `scripts/kit/lesson-marker.mjs`
- [x] The PR text has the release notes between the tags, the kit changes in seed files and what the plan names under "To know", such as a dependency that takes the higher version; the PR lands with the owner (3a: of the notes only the part "When updating", spec kit-update-text, OV-1)
- [ ] (ruleset part built in 3b, `db/init` part is 3c) When the ruleset changed, the PR text gives the exact step and its moment; `scripts/github-ruleset.mjs` can do the step before and the one after
      landing; a test for an added, a removed and a renamed check. When `db/init` changed, it gives the
      steps for existing databases, and a release without them is refused. The starter ships `docs/operations/rollen.md` for this

**Piece 4** (only when first needed)

- [ ] `--take-kit <path>` is for the owner only and prepares the lesson that D27 asks for
- [ ] The unit is one addition, not one file (spec app-extensions, `.kit/adopted-extensions.json`); this ticket builds the function that computes its hash, and the PR text names an extension whose skill is gone
- [ ] An adopted addition with the adopted hash is removed in its own commit, also when the kit adopted it in a skipped release; a changed one stays and is named (D35). This is the only exception to
      zero changed app files
