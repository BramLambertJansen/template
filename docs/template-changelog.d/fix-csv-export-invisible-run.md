---
soort: opgelost
---

- `toCsv` and `ExportCsvButton` also neutralize a formula start behind the Arabic letter mark (U+061C), the Mongolian
  vowel separator (U+180E), the combining grapheme joiner (U+034F) and the tag characters (U+E0000 to U+E007F): the cell
  or header gets an apostrophe in front of the original value (spec csv-export, AC-13, OV-7;
  `src/core/web/ui/csv.ts`, issue #1365).

### Bij een update

- A cell that starts with one of these characters before `= + - @` (or a look-alike) now gets an apostrophe; update
  your own tests that pin such CSV output.
