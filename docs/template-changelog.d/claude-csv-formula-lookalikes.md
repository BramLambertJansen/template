---
soort: opgelost
---

- `toCsv` and `ExportCsvButton` also neutralize a formula start behind a leading run of whitespace, zero-width, soft
  hyphen or bidi characters, and the fullwidth (`＝＋－＠`) and small-form (`﹦﹢﹣﹫`) look-alikes: the cell or header
  gets an apostrophe in front of the original value (spec csv-export, AC-13; `src/core/web/ui/csv.ts`).

### Bij een update

- A cell that starts with whitespace or an invisible character before `= + - @` (or a look-alike) now gets an apostrophe;
  update your own tests that pin such CSV output.
