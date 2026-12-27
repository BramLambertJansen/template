---
kind: changed
---

- The role gate of the kit judges a command that a shell gets as text (`eval`, `bash -c`, a here-string or here-document into a shell, `trap`, `alias`, `-c` of `npx`, `npm exec`, `pnpm` and `mise exec`) as it judges that command itself, also when such texts are nested (spec `docs/template/specs/guard-text-commands.md`). It refuses a text that the shell around it still fills in (`bash <<<"$X"`, `trap "rm $X" EXIT`), a text behind `xargs` or `find -exec`, and more than 32 texts in one command.

### When updating

- Nothing to do: the kit comes with the update.
