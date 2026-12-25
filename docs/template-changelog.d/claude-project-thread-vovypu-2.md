---
soort: opgelost
---

- The starter guard reads the assignments of `env` and `sudo` with any name, and a brace list as the words bash makes of it. It refuses a
  word around a launcher, a tool name of `mise exec` and an option of `find` that is not literal. Both guards refuse a word with `=` after
  `sudo --` (spec `docs/template/specs/gate-launchers.md`, AC-21 and AC-24 to AC-26).
