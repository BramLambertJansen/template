# 05: Tokens per model

**What to build:** the token measurement splits tokens per model (today it only lists the models per role), and the
baseline protocol uses `pnpm meting --branch` so prompts and CI rounds come from the session events.

**Blocked by:** None (can start immediately)

**Lands:** the main session

**Status:** done (#1532, `perModel` in `scripts/kit/meting-tokens.mjs`)

**Source:** plan B5, D10 trial (Sonnet consultant needs a per-model split)

- [ ] Per-model rows for input, cache read and output, with a test on a fixture with two models
- [ ] Baseline protocol names `pnpm meting --branch`
- [ ] No cost in dollars (owner decision 18 December; replaced on 23 December 2026: the cost at list price now stands next to
      the tokens, spec `tokens-per-model`)
