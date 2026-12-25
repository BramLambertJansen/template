---
soort: opgelost
---

- The starter guard reads a word with a variable also as bash runs it when that variable is empty. It refuses a computed value such as
  `${X:-a}` in a command that reads files, and asks about a variable that the same command sets (spec
  `docs/template/specs/gate-launchers.md`, AC-27).
