---
kind: changed
---

- `pnpm check:floor` no longer accepts a base with only the first eight floor outcomes: that exception was for the branches open when `agent-boundaries` and `data-access` came in. No release has such a list (`scripts/kit/floor-gate.mjs`, spec `floor-gate` AC-8).
