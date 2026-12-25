---
soort: opgelost
---

- The starter guard reads a word with a variable also as bash runs it when that variable is empty. It refuses a computed value such as
  `${X:-a}` in a command that reads files, and asks about a variable that the same command sets (spec
  `docs/template/specs/gate-launchers.md`, AC-27).
- Both guards refuse several forms of a text over more lines that the shell can end elsewhere than the guard does. Put quotes around the delimiter of a
  here-document (`<<'EOF'`) and write an operator on one line (AC-27, AC-28).
