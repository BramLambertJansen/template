---
soort: opgelost
---

- In the sandbox of an app, files of packages with `secret` in their name are readable again, so the tests that load them start.
  Such a file outside `node_modules` stays hidden, also in a new folder (spec `claude-sandbox-werkstraat`, AC-17 to AC-19).
