---
soort: toegevoegd
---

- `pnpm pr:preflight` (`scripts/kit/pr-preflight.mjs`) says before a PR exists what the owner must land, from the
  committed changes of the branch against `origin/main` (agent-samenvoegen/AC-17). The merge script stays leading. The
  skill `opleveren` runs it before opening the PR.
