# 55: The app knows its kit

**What to build:** an app carries the version of its kit and a check that no kit file was edited.

**Blocked by:** 40, 51, 63

**Lands:** the owner (`.kit/**`, `starter/**`, `.github/**`). Risk work: a separate tester

**Status:** done, except one setting of the owner in the starter repository. Cut in four pieces (agreed by the owner on 25 December 2026), each its own PR, all ultra:

1. The birth card `.kit/owned.json` and the classes `.kit/classes.json` in the release; no assembly without a release tag, except a trial. Spec:
   `../../../template/specs/app-knows-its-kit.md`. On `main` (#1797)
2. `check:kit` in an app: kit files, card and tag, on `pull_request_target`. Spec: `../../../template/specs/check-kit.md`. On `main` (#1801)
3. Merged files, the scripts of required checks and tool configs that shadow the kit's file. Spec: `../../../template/specs/check-kit-shared.md`. On `main` (#1805)
4. The same check in the starter repository itself. Spec: `../../../template/specs/check-kit-starter.md`. On `main` (#1813). The check runs in the starter since 28 December 2026: green on the release PRs of 0.8.0
   and 0.9.0 (13 and 16), red on a PR that changed something else (17). Those three PRs show what steps 2 and 3 of "Once: make it a required check" in `docs/operations/kit-release.md` ask for; left is step 4, by the owner

**Source:** `../app-updates.md` §6 and §13; D26, D46

- [x] The assembly writes `.kit/owned.json`: starter and kit repository, tag, commit of the kit, release hash, hash per kit file, and the birth hash per seed file. Without a release tag it refuses, except with a flag for
      tests and the canary
- [x] `check:kit` compares the app with the release in the starter repository. It runs on `pull_request_target` from `main`, reads the PR only as git data and takes
      its code from that release; it is in the ruleset file that the starter ships
- [ ] In the starter repository itself the check assembles the kit tag and wants an equal tree; a test with one hand-made edit is red. It
      becomes a required check there only after the release that brings it, because it runs from `main`
- [x] Red, each with a test: an edited, missing or extra kit file, an edited `.kit/owned.json`, an older tag, a tag whose release hash changed (also when the kit commit in it is the same and the moved tag
      brings a check that always says green), a tag of another form or outside the
      history of `main` of the starter repository, a release that cannot be fetched, a changed birth hash, a changed kit value in a merged file, a changed tied key of §3 in `package.json` (`packageManager` first: `mise.toml` reads it in the job of `check:kit`), a changed or missing script that a
      required check runs, a nested `eslint.config.js`. The spec checks which other tool configs can shadow the kit's file in the same way
- [x] `src/core/api/db/schema.ts` has the class generated but is the same in every app: `check:kit` compares it as a kit file. Without that an app that changes a kit table regenerates and commits it, and
      `check:snapshot` is green again; its red message also says to commit the result, which is wrong for this file in an app
- [x] The release carries the classes of 49 (§13)
- [x] The release carries the code of the check (§13)
- [x] Green, each with a test: an app with changed seed files and its own files; an added entry in each merged file; an update to a tag in which the kit
      changed a seed file, where the birth hash stays
- [x] The message names the file and the way out: extend, or file a lesson
