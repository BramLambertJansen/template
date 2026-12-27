---
kind: changed
---

- The guard of an app finds the words, redirects and here-documents of a command with the reader of the kit, in a new file `lib/shell-exact.mjs` next to the guard (spec `docs/template/specs/guard-one-reader.md`). No command gets a looser verdict. A few rare forms are refused from now on, such as a default with quotes in a here-document without quotes around its delimiter (`${X:-"a"}`; write `${X:-a}`). The role gate of the template and the guard of an app now refuse a target of `>&` with quotes that holds more than plain characters, such as `make >&"$LOG"`; write `make >out.txt 2>&1`. When the file is missing or broken, the guard refuses every command and says how to restore it.

### When updating

- Nothing to do: the file comes with the kit. When the switch to the update branch stops halfway and every command is refused, the owner runs `git restore --staged --worktree .claude/hooks` in a terminal of their own.
