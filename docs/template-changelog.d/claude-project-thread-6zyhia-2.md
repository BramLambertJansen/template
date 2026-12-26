---
soort: gewijzigd
---

- `pnpm pr:preflight <route> <body-file>` refuses text that is missing from the PR body before the PR exists: an
  undeclared `Factory-growth:` in the template and a brief that `check:brief` refuses (spec `pr-body-preflight`,
  `scripts/kit/pr-preflight.mjs`). Without a body file it only informs, as before.
