---
soort: toegevoegd
---

- `pnpm meting:tokens` now reports the hand-over between the main session and its subagents: dispatches and reports,
  including those of background subagents, as an estimated share of the main session's cache reads (`Main hand-over:`
  and `mainHandover` in `--json`; spec `context-mix`, `docs/operations/token-baseline.md`).
