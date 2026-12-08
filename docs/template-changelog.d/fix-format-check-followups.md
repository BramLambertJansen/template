---
soort: opgelost
---

- When `git ls-files` fails, `pnpm format:check` now names the cause in its error: git's own stderr (for example "not a
  git repository") or the spawn error (for example `ENOENT` when git cannot be started), and prints only that message
  with exit 1 instead of a stack trace (`scripts/kit/format-check.mjs`).
