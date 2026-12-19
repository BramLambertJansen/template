---
soort: toegevoegd
---

- `node scripts/kit/retro.mjs [--branch <naam>]` prints the whole `## Retro` block of a PR from script output: tokens per
  role and model of the whole branch sessions, CI rounds (each gh run once over the session windows) and the friction
  part of `frictie.mjs`; `scripts/kit/meting.mjs` now runs its command only as the entry point, and `collect` of
  `scripts/kit/meting-tokens.mjs` takes an optional session set (spec `retro`, `docs/operations/agent-doorloop.md`
  "Metingen lezen").
