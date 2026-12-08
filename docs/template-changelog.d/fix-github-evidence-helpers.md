---
soort: opgelost
---

- `scripts/kit/github-evidence.mjs` (used by `pnpm pr:verify`) now reads `gh` with a PATH without `node_modules/.bin`
  (`ZONDER_BIN`, moved there from `pr-merge.mjs`), so a planted `gh` there cannot supply the GitHub responses. Job logs
  are normalised in one place (`logLines`: BOM, `\r` and the strict GitHub timestamp dropped) for `pr:verify`, `pr:log`
  and `db:generate --van-pr`; a first word that only ends in `Z` is no longer cut off.
