---
soort: toegevoegd
---

- `pnpm starter:release` puts a tagged kit release as one branch and one PR in the starter repository, with the release notes under `.kit/release-notes.md`; the owner lands and tags (spec `starter-release`, ADR 0130,
  `docs/operations/kit-release.md`). The tests that assemble the real repository run only in the template.

### Bij een update

- An app from the starter: `scripts/kit/pr-merge.mjs` refuses a PR from a `release/template-v*` branch; the owner lands it in the GitHub UI.
