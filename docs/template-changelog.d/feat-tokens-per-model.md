---
soort: toegevoegd
---

- `pnpm meting:tokens` now reports per role one row per model (calls, input plus cache creation, cache read, output): a
  `Tokens per model:` table in the text output and `perModel` after `models` in each role of `--json`, so a role that used
  two models can be split. The baseline protocol takes prompts and CI rounds from `pnpm meting --branch` (spec
  `tokens-per-model`, `docs/operations/token-baseline.md`).
