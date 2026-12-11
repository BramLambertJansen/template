---
soort: opgelost
---

- `toCsv` and `ExportCsvButton` also neutralize a formula start behind any other default-ignorable character (Unicode
  property `Default_Ignorable_Code_Point`), such as the invisible operators (U+2061 to U+2064), variation selectors, the
  Mongolian free variation selectors and the Hangul fillers: the cell or header gets an apostrophe in front of the original
  value (spec csv-export, AC-13, OV-8; `src/core/web/ui/csv.ts`, issue #1397).

### Bij een update

- A cell that starts with one of these characters before `= + - @` (or a look-alike) now gets an apostrophe; update
  your own tests that pin such CSV output. U+E0080 to U+E0FFF now count as part of the leading run as well.
