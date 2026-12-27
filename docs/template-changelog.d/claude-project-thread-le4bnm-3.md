---
kind: changed
---

- The role gate of the kit judges the command that a package launcher starts (`pnpm`, `npx`, `npm exec`, `yarn`, `bunx`, `mise exec`, `coproc`) as it judges that command itself, also when `xargs` or `find -exec` starts the launcher (spec `docs/template/specs/guard-package-launchers.md`). It refuses a segment that launches more than 32 commands.
- The role gate accepts `git commit` with `--verbose`, `--no-verbose`, `--no-gpg-sign`, `--allow-empty-message`, `--reset-author` or `--no-status` before a message that starts with a dash.

### When updating

- Nothing to do: the kit comes with the update.
