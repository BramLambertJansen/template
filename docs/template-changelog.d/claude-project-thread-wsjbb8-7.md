---
kind: added
---

- When a kit release changes `.github/ruleset.json`, the PR text of `pnpm kit:update` says what the owner does before and after landing, with the command. `node scripts/github-ruleset.mjs <owner>/<repo> --without <check> …` takes checks that the update drops out of the live ruleset and leaves the rest. In an app the guard hook now refuses to start that script, for every role: the owner runs it in a terminal of their own (spec `kit-update-text`).
