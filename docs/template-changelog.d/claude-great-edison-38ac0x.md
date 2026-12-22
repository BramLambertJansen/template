---
soort: toegevoegd
---

- `pnpm pr:preflight` (`scripts/kit/pr-preflight.mjs`) says before a PR exists who lands it, from the committed changes
  of the branch against `origin/main` (agent-samenvoegen/AC-17). The first line is always who lands it; for the owner it
  also says why. The merge script stays leading. The skill `opleveren`
  runs it before opening the PR.
