---
kind: changed
---

- In an app the production build is its own required check `build`. It was a step inside `typecheck`, so a failed build had the wrong name (spec `starter-build-check`, `starter/github/workflows/ci.yml`, `starter/github/ruleset.json`).

### When updating

- Before landing: the update adds the required check `build`. The owner looks that `build` is green on its PR: GitHub does not ask for it yet.
- After landing: once the update is on `main`, the owner makes `build` required on GitHub: in a checkout of `main` after `git pull`, run `node scripts/github-ruleset.mjs <owner>/<repo>`. Earlier, every other PR would wait for a check that `main` does not have. That command writes the whole `.github/ruleset.json`: when `check:kit` was taken out of the required checks because it does not start, add only `build` by hand (Settings, Rules, Rulesets, `main`, source GitHub Actions).
- A PR that was open before the update waits for `build` until `main` is merged into it.
- An own workflow with a job named `build` gives that job another name first: two checks with one name cannot be told apart.
