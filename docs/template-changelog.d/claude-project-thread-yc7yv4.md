---
kind: changed
---

- In an app the production build is its own required check `build`. It was a step inside `typecheck`, so a failed build had the wrong name (spec `starter-build-check`, `starter/github/workflows/ci.yml`, `starter/github/ruleset.json`).

### When updating

- Has an own workflow a job named `build`? Give that job another name first: two checks with one name cannot be told apart.
- The update adds the required check `build`. When and how the owner makes it required on GitHub stands in the text of the update PR. The command for it, `node scripts/github-ruleset.mjs <owner>/<repo>`, writes the whole `.github/ruleset.json`: when `check:kit` was taken out of the required checks because it does not start, add only `build` by hand (Settings, Rules, Rulesets, `main`, source GitHub Actions).
- After that, a PR from before the update waits for `build` until `main` is merged into it.
