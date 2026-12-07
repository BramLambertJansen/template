---
soort: opgelost
---

- `pnpm format:check` skips an untracked path that is not a readable regular file, such as the overlays a cloud sandbox
  lays into the worktree root (`.bashrc`, `.mcp.json`, `.claude/commands`), and names them on stderr; before, Prettier
  failed on them and no push from a cloud session passed gate:fast. A tracked path is always checked
  (`scripts/kit/format-check.mjs`, lesson #1219).
