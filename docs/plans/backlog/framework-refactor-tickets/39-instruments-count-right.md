# 39: The instruments count the right thing

**What to build:** the `## Retro` block and the friction numbers show what the session did, and nothing else.

**Blocked by:** None. **Blocks 28**, whose retro feeds the first skill changes; no pass rule depends on it

**Lands:** the owner (`scripts/**`, tests)

**Status:** done (#1648; spec `retro` AC-2, AC-7 and AC-8; #1622)

**Source:** lesson #1622; `docs/operations/token-baseline.md`, owner decision of 21 December 2026 on CI rounds

- [x] `scripts/kit/retro.mjs` counts one CI round per head SHA, as `pnpm meting --branch` does. Spec `retro` OV-2 fixes
      the old count, so the spec and its test change in the same PR
- [x] A unit run writes no refusals into the real measurement directory, with a check on that; records without a session
      id do not count as a measurement (#1622)
