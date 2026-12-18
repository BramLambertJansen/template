---
soort: gewijzigd
---

- `.claude/settings.json` no longer has `Bash(pnpm new:resource *)`, `Bash(pnpm run new:resource *)`,
  `Bash(pnpm pr:log *)` and `Bash(pnpm pr:snapshot *)` in `permissions.ask`. An `ask` rule prompts even where the role
  gate allows the command, so a planned run stopped on it (`docs/operations/token-baseline.md`, run 3). `pr:log` and
  `pr:snapshot` stay outside the sandbox and out of `allow`: the role gate allows only the exact form under the anchor
  check, every other form still prompts (ADR 0102, 0119). `new:resource` runs in the sandbox.

### Bij een update

- `.claude/settings.json` comes from the template; an app that added these rules to `ask` itself keeps them until it
  removes them.
