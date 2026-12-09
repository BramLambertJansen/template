---
soort: opgelost
---

- `scripts/kit/github-evidence.mjs` (`ZONDER_BIN`, used by `pnpm pr:verify`, `pr:log`, `pr:merge`, `pr:resolve` and
  `db:generate --van-pr`) now keeps only absolute PATH entries without `node_modules/.bin`: an empty or relative entry
  (`::`, `.`, `bin`) means the working directory, so a `gh` planted there can no longer supply the GitHub responses.
  If no entry is left, PATH is left out instead of empty (spec `ci-log`).
