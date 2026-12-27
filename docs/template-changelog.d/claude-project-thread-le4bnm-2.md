---
kind: changed
---

- The role gate of the kit refuses the list of forbidden commands of spec `guard-hard-core` (`docs/template/specs/guard-hard-core.md`): push to `main`, changes to `main` and `origin/main`, skipping hooks, writes into `.git/`, another repository or worktree, and `git -c push.…`.
- The guard of an app (`starter/hooks/guard.mjs`) refuses the same list.

### When updating

- Nothing to do: the guard comes with the kit.
