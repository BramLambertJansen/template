---
soort: gewijzigd
---

- The `## Retro` block of a PR ends with a short form (was it needed, what to do better, what the numbers miss, signal
  lines), and what was not measured says so instead of zeros. The PR template has the heading (spec `retro`).
- `node scripts/kit/signal-search.mjs <name>` finds a signal in merged PRs and open lessons. A lesson issue only at the
  second occurrence, or at once in the cases of ADR 0127; the lesson step of `opleveren` is shorter and runs while CI runs.
- `pnpm issue:leerpunt create` and `update` refuse a title or body that does not follow the lesson form.
- `scripts/kit/signal-search.mjs` and `scripts/kit/retro.mjs` run outside the Bash sandbox (`.claude/settings.json`).

### Bij een update

- Add the two `node` patterns to `sandbox.excludedCommands` when the app keeps its own `.claude/settings.json`.
