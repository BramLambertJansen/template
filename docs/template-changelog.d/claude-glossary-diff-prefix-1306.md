---
soort: opgelost
---

- The strict ratchet channels `glossary` and `old-rids` now read file names correctly when a user's git config sets
  `diff.noprefix`, `diff.srcPrefix` or `diff.dstPrefix`; before, those settings gave wrong file names and red hits in
  excluded files such as `docs/glossary.md`. Both channels share one diff with explicit prefixes (specs
  english-conversion-tools AC-17 and english-conversion-expand AC-29, `scripts/kit/glossary.mjs`, `addedLinesSince`).
