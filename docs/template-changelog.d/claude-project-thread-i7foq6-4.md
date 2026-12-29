---
soort: opgelost
---

- In the sandbox of an app, files of packages with `secret` in their name are readable again, so the tests that load them can start.
  Your own files with such a name stay hidden, also in a new folder. Below any `node_modules`, also one in your own folders, such a file
  becomes readable, also one named `.env.secret`: keep no real secrets there. It counts only in a folder that you trust in Claude Code; the
  proof there is still to come (spec `claude-sandbox-werkstraat`, AC-17 to AC-19).
