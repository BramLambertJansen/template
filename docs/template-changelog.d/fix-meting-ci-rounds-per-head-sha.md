---
soort: gewijzigd
---

- `pnpm meting --branch` counts `ci-rondes` once per head SHA instead of once per workflow run, so one push that starts
  several workflows is one CI round; a run without a head SHA counts on its own (`scripts/kit/meting.mjs`, owner
  decision 2026-12-21 in `docs/operations/token-baseline.md`, defect 12). `retro.mjs` still counts each run.
