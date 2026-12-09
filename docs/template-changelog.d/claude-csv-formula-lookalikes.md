---
soort: opgelost
---

- `toCsv` and `ExportCsvButton` also neutralize a formula start behind a leading run of whitespace, zero-width, soft
  hyphen or bidi characters, and the fullwidth (`＝＋－＠`) and small-form (`﹦﹢﹣﹫`) look-alikes: the cell or header
  gets an apostrophe in front of the original value (spec csv-export, AC-13; `src/core/web/ui/csv.ts`).
