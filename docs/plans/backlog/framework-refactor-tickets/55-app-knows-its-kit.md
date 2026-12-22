# 55: The app knows its kit

**What to build:** an app carries the version of its kit and a check that no kit file was edited.

**Blocked by:** 40, 51, 63

**Lands:** the owner (`.kit/**`, `starter/**`, `.github/**`). Risk work: a separate tester

**Status:** waits

**Source:** `../app-updates.md` §6 and §13; D26, D46

- [ ] The assembly writes `.kit/owned.json`: starter and kit repository, tag, commit of the kit, hash per kit file, and the birth hash per seed file. Without a release tag it refuses, except with a flag for
      tests and the canary
- [ ] `check:kit` compares the app with the release in the starter repository. It runs on `pull_request_target` from `main`, reads the PR only as git data and takes
      its code from that release; it is in the ruleset of the starter
- [ ] In the starter repository itself the check assembles the kit tag and wants an equal tree; a test with one hand-made edit is red
- [ ] Red, each with a test: an edited, missing or extra kit file, an edited `.kit/owned.json`, an older tag, a tag whose commit changed, a tag of another form or outside the
      history of `main` of the starter repository, a release that cannot be fetched, a changed birth hash, a changed kit value in a merged file, a changed tied key of §3 in `package.json`, a changed or missing script that a
      required check runs, a nested `eslint.config.js`. The spec checks which other tool configs can shadow the kit's file in the same way
- [ ] Green, each with a test: an app with changed seed files and its own files; an added entry in each merged file; an update to a tag in which the kit
      changed a seed file, where the birth hash stays
- [ ] The message names the file and the way out: extend, or file a lesson
