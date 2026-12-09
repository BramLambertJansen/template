---
soort: opgelost
---

- When `git diff --quiet HEAD` fails with a git error (a status other than 0 or 1, for example an unreadable object)
  on `origin/main`, the gates that compare against main are now red (most of them with git's stderr) instead of
  comparing HEAD with itself and passing (spec `gate-basis`, AC-10; `scripts/kit/basis.mjs`).
