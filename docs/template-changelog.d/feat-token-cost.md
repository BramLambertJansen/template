---
kind: added
---

- `pnpm meting:tokens` and `node scripts/kit/retro.mjs` show what the tokens cost at Anthropic's list price, per role and
  model and split in input, cache write, cache read and output (spec `tokens-per-model`, AC-5 and AC-6). The prices and the
  day they were read are in `scripts/kit/token-prices.mjs`; a model without a price shows `?`.
