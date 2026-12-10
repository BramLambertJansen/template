---
soort: opgelost
---

- `pnpm check:invariance` under kind `strings` no longer reports Prettier side effects of a translated literal: a
  trailing comma before `)`, `]` or `}` added or dropped by a reflow, and a switch between `'…'` and `"…"` of a plain
  string literal. Array holes, a switch to or from a template literal and every other token stay red (spec
  english-conversion-strings, Check rule 1, `scripts/kit/invariance-tokens.mjs`).
