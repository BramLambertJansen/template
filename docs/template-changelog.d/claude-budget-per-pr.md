---
soort: gewijzigd
---

- `pnpm check:budget` compares the factory with the merge-base instead of with totals in `.kit/budget.json`, which is
  gone: open PRs no longer conflict on it, and tests, docs (except the rulebook) and changelog fragments no longer count.
  On a template pull request net growth or a raised agent asks for a `Factory-growth: <reason>` line in the PR body;
  `pnpm pr:preflight` prints it. `--write` and `--json` are gone. The docs-only CI lane no longer lets
  `.kit/budget.json` come along (spec `budget-per-pr`, `scripts/kit/budget.mjs`).

### Bij een update

- `.kit/budget.json` is gone: on a conflict take the deletion, and drop a call of `check:budget --write` or `--json`. In
  an app the check only reports.
