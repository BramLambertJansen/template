---
soort: toegevoegd
---

- `node scripts/kit/reviewpakket.mjs` writes a `## Signals` heading after `## Spec` with ten fixed lines of counts of
  possible circumvention and of mechanical review checks: added lint suppressions, changed `.kit` baselines, added
  skip/only/todo, removed `expect` calls, deleted and changed tests, changed config files, a refused command followed by
  a similar one, tests after code and a readable lockfile diff. The lines are counts, not findings; the reviewer judges
  each non-zero line (spec `signals`, `scripts/kit/signals.mjs`, `docs/operations/agent-doorloop.md`).
