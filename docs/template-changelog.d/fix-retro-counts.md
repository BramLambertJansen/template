---
kind: fixed
---

- `node scripts/kit/retro.mjs` counts one CI round per head SHA, as `pnpm meting --branch` does, instead of one per workflow
  run (spec `retro`, AC-2).
- Events without a session id no longer count as a measurement in the retro block, the friction numbers, `pnpm meting` and
  `## Signals`, and a test run writes its metrics to a directory of its own; it fails when a test writes into the real one
  (spec `retro`, AC-7 and AC-8, lesson #1622).
