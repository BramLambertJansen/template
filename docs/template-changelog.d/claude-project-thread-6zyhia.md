---
soort: gewijzigd
---

- `pnpm meting --trend` counts the red CI runs of a PR from its opening to its merge, no longer all runs ever on its branch
  name. Reused names (Renovate, project threads) made "CI-rood" rise without a cause (`scripts/kit/meting-trend.mjs`).
