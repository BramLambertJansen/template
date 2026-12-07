---
soort: gewijzigd
---

- `pnpm ratchet` (`docs:changelog-behoud:<version>`, rule 19 in `scripts/kit/check-docs.mjs`) now accepts a released
  section of `docs/template-changelog.md` that is a translation out of Dutch: the heading line stays byte-equal, the
  B1 buckets and B2 structure stay equal and every changed text unit goes from Dutch to English (spec
  english-conversion-docs D1). Any other change is still refused, now with an English message naming the reason.
