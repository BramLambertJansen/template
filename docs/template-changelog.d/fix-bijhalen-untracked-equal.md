---
soort: opgelost
---

- `bijhalen.mjs main` and `volg` accept an untracked file that is byte for byte equal to its target, and name it under
  `Overgenomen`. A plain `git merge --no-commit origin/main` that breaks off on a read-only path under `.claude/` leaves
  main's new files untracked; the script used to refuse until they were removed by hand. A file that differs stays a
  refusal (spec `bijhalen/AC-15`, issue #1248).
