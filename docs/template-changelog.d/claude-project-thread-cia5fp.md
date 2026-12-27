---
kind: changed
---

- The guard of an app asks before a `git commit` or `git push` when a file that decides what the git hooks start is not that of `origin/main`, and names the files: lefthook, `pnpm` and `mise` files, ESLint and Prettier config, the scripts of the hooks, and three scripts and the key `prettier` of `package.json`. A branch that is only behind `main` does not ask (spec `starter-guard-commands`, `starter/hooks/guard.mjs`).
- A commit or push behind a command on the same line that changes such a file or the branch is refused: use two calls.
- `xargs` with a program is refused unless its names come from a list the guard knows, such as `git ls-files`, `grep -l` or `find`, or stand there literally in an `echo`.
- `node scripts/x.mjs` and `bash scripts/x.sh` ask when `package.json` starts that file under a name that asks as `pnpm <name>`.
- The options of `sed` are judged in every form: shortened long names, `-I`, and `perl` in-place behind digits.

### When updating

- The guard comes with the kit (`.claude/hooks/guard.mjs`): nothing to do. Until the update is on `main` and fetched, each commit and push on its branch asks when it changes a file of that list.
