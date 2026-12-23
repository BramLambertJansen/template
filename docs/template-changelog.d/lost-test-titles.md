---
soort: gewijzigd
---

- The `## Signals` block of the review package has a line `test titles lost`: every test that the branch renames, removes or switches off, with its title
  (`scripts/kit/lost-titles.mjs`, spec signals). `pnpm check:brief` refuses a PR with `Route: full` without a brief or a spec under `## Spec`.
