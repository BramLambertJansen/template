---
soort: gewijzigd
---

- The ADR template (`docs/adr/_template.md`), the design mapping template (`docs/ontwerp/_template.md`), the PR
  template (`.github/pull_request_template.md`) and the lesson issue form (`.github/ISSUE_TEMPLATE/leerpunt.yml`) are
  English (spec english-conversion-strings, part Z; ADR 0116). New ADRs, mapping documents, PR bodies and lessons get
  English headings, labels and options: `Status: accepted`, `## Decision`; `## Source` to `## Deliberately left out`;
  `## In plain words` to `## Checklist` with the PR section `## Lesson` and the line form
  `- #<nr>: step <…>; evidence <…>`; the form fields `Kind` to `Earlier` with English kinds and places. The label stays
  `leerpunt` and the form keeps its file name until phase 8.
- The readers keep reading both languages, so existing Dutch ADRs, PR bodies and lesson issues stay valid:
  `scripts/kit/leerpunt.mjs` now also reads an English issue form (`leesSjabloon` returns its labels and options in
  their Dutch form), and the PR section, issue headings, kinds and places are read in both languages as before.
- When updating: nothing to do for existing documents. An app that copied the Dutch skill text of `opleveren` step 8
  gets the English CLI block with the update of `.claude/skills/opleveren/SKILL.md`.
