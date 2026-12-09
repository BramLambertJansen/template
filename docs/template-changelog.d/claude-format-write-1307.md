---
soort: opgelost
---

- `pnpm format` now runs `scripts/kit/format-check.mjs --write`, with the same file selection as `pnpm format:check`:
  an unreadable untracked overlay (such as the cloud sandbox's `.bashrc` or `.mcp.json`) is skipped and named on
  stderr instead of failing the run, and an unreadable tracked file still fails. Before, `pnpm format` piped
  `git ls-files` into `xargs prettier --write` and failed on those overlays (issue #1307).
- The role gate treats `node scripts/kit/format-check.mjs --write` and `pnpm format:check --write` like `pnpm format`:
  the main session is asked for approval and subagents are refused (`rails/hooks/lib/rolhek.mjs`).
