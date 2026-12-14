---
status: approved
namespace: csv-export
template: mini
scope: functionele-ui
---

# CSV export of a list

## Goal

Every app can download the rows a list shows at that moment, without a route or server, as a CSV file that
Dutch Excel opens correctly right away.

## Roles and who sees what

No new roles or permissions. The export holds exclusively the rows and columns the caller passes in; whoever may see
the list may export the same rows. The catalogue shows the example on the existing admin route `/design-system`,
behind the existing guard, with the local sample data of the DataTable example (R-WEB-08).

## Routes and error codes

n/a — the export runs entirely in the browser: no route, permission, error code, migration, provider or dependency.

## Copy the shape of

- `src/core/web/ui/copy-button.tsx` — shape of an action button in the kit: `Button variant="outline"`, labels as props with
  defaults from `uiTexts`, an always present `role="status"` and `role="alert"` line, catching an error without throwing.
- `src/core/web/ui/data-table.tsx` — a generic `<Row>` type with readonly rows and a column type with `id`/`header`, and
  `assert()` on invalid input during render.
- `src/web/features/design-system/data-display-examples.tsx` — place and data of the catalogue example (DataTable section).

## Acceptance criteria

Notation: `﻿` is the BOM, `\r\n` is CRLF, `\n` LF, `\r` CR, `\t` tab. Sample columns: `Naam` (`row.name`) and
`Rol` (`row.roleLabel`).

- **csv-export/AC-1** — Given rows Anna de Vries/Gebruiker and Bert Jansen/Beheerder, when `toCsv(rows, columns)`
  runs, then the output is exactly `﻿Naam;Rol\r\nAnna de Vries;Gebruiker\r\nBert Jansen;Beheerder`: BOM in front,
  headers in column order, semicolon as the separator, CRLF between lines and no trailing CRLF. Test: `src/core/web/ui/csv.test.ts`
- **csv-export/AC-2** — Given a cell with `;`, `"`, `\r` or `\n`, then the cell is between double quotes and
  every `"` is doubled; line breaks inside the cell stay unchanged. Exactly: `a;b` → `"a;b"`, `Zeg "hoi"` →
  `"Zeg ""hoi"""`, `regel1\nregel2` → `"regel1\nregel2"`, `a\r\nb` → `"a\r\nb"`. A cell without those characters gets no
  quotes (`Anna de Vries` → `Anna de Vries`). Test: `src/core/web/ui/csv.test.ts`
- **csv-export/AC-3** — Given a cell whose first character is `=`, `+`, `-`, `@`, `\t` or `\r`, then that cell gets
  an apostrophe in front, before quoting. Exactly: `=SOM(A1)` → `'=SOM(A1)`, `+31 6` → `'+31 6`, `-5` → `'-5`, `@x` → `'@x`,
  `\tx` → `'\tx`, `\rx` → `"'\rx"`, `=a;b` → `"'=a;b"`. Otherwise only the first character counts, apart from the leading run
  of AC-13: `a=1` and `'x` stay unchanged; an empty cell stays empty. Headers follow the same rules as cells. Test: `src/core/web/ui/csv.test.ts`
- **csv-export/AC-4** — Given zero rows, then the output is exactly `﻿` plus the header row (`﻿Naam;Rol`). Given
  zero columns or a header that is empty after trimming, then `toCsv` throws via `assert()`; duplicate headers are allowed. Test: `src/core/web/ui/csv.test.ts`
- **csv-export/AC-5** — Given a cell with `é`, `ë`, `€` and an emoji, then the UTF-8 encoding (`TextEncoder`) of
  the output of `toCsv` starts with the bytes `EF BB BF` and holds those characters unchanged; nothing is replaced or
  dropped. AC-12 tests the bytes of the downloaded file. Test: `src/core/web/ui/csv.test.ts`
- **csv-export/AC-6** — Given `ExportCsvButton` with rows, columns and `filename="voorbeeldgegevens"`, when the
  user clicks, then exactly one `Blob` is created with type `text/csv;charset=utf-8` and content equal to
  `toCsv(rows, columns)`, one anchor element with `download="voorbeeldgegevens.csv"` and the object URL as `href`
  is clicked, that anchor is no longer in the document afterwards, and the same object URL is released with
  `URL.revokeObjectURL` in the next macrotask at the latest. Test: `src/core/web/ui/export-csv-button.test.tsx`
- **csv-export/AC-7** — File name: `filename` is trimmed; if it does not end in `.csv` (case-insensitive), then
  `.csv` is added. Exactly: `rapport` → `rapport.csv`, ` rapport.csv ` → `rapport.csv`, `Rapport.CSV` →
  `Rapport.CSV`. A `filename` that is empty after trimming, an empty `columns` or a column whose `header` is empty after trimming
  throws via `assert()` during render, so that those programming errors reach the ErrorBoundary; with valid props
  `toCsv` in the click handler cannot fail on those asserts. Test: `src/core/web/ui/export-csv-button.test.tsx`
- **csv-export/AC-8** — Given the DataTable example on `/design-system` with two shown rows, when the user
  chooses "CSV exporteren", then the file holds the header row plus exactly those two rows in the shown order (filter and
  sort applied), without a total line, count line or rows that are not loaded; after "Meer laden" a new
  export holds three rows. Test: `e2e/csv-export.spec.ts`
- **csv-export/AC-9** — After a successful export the `role="status"` line shows "CSV-bestand aangemaakt." and the
  `role="alert"` line is empty. If building (for example a `value` function) or downloading (for example
  `URL.createObjectURL`) throws, then the alert shows "Exporteren is niet gelukt. Probeer het opnieuw.", the status stays empty,
  no anchor is clicked and the error reaches no ErrorBoundary. The outcome of a click replaces the previous
  message: after an error followed by a successful export the alert is empty and the status is shown; after a successful export
  followed by an error the status is empty and the alert is shown.
  Own `label`, `doneLabel` and `errorLabel` replace the three default texts. Test: `src/core/web/ui/export-csv-button.test.tsx`
- **csv-export/AC-10** — With `disabled` the button is natively disabled and a click creates no Blob and no download.
  Enter and Space on the focused button start the export; after the export the focus stays on the button. Test: `src/core/web/ui/export-csv-button.test.tsx` and `e2e/csv-export.spec.ts` (Enter and Space, which jsdom does not activate natively)
- **csv-export/AC-11** — `ExportCsvButton`, `ExportCsvButtonProps`, `toCsv` and `CsvColumn` can be imported from
  `src/web/ui/index.ts`; the catalogue example is inside `#example-data-table`. Test: `src/web/features/design-system/csv-export-example.test.tsx`
- **csv-export/AC-12** — On the real local stack the button in the DataTable example gives a download named
  `voorbeeldgegevens.csv` whose bytes start with `EF BB BF` and whose first line after the BOM is `Naam;Rol`; `scanAxe`
  at 375 and 1280 px reports no violations, light and dark, without page overflow. Test: `e2e/csv-export.spec.ts`
- **csv-export/AC-13** — The formula rule of AC-3 also applies behind a leading run of whitespace and invisible characters,
  and to look-alike formula starts. Decision order: (1) if the very first character is one of AC-3, AC-3 applies; (2)
  otherwise skip the leading run, the longest prefix of: JavaScript `\s` except tab and CR (so also U+00A0, U+2000 to U+200A,
  U+3000, U+FEFF, LF, U+000B, U+000C), plus every character with the Unicode property `Default_Ignorable_Code_Point` (so also
  U+2061 to U+2064 and U+206A to U+206F, the variation selectors U+FE00 to U+FE0F and U+E0100 to U+E01EF, the Mongolian
  selectors U+180B to U+180D and U+180F, U+17B4, U+17B5, the Hangul fillers U+115F, U+1160, U+3164 and U+FFA0, U+FFF0 to U+FFF8,
  U+1BCA0 to U+1BCA3, U+1D173 to U+1D17A and the whole block U+E0000 to U+E0FFF), plus the explicit list U+00AD, U+034F,
  U+061C, U+180E, U+200B to U+200F, U+202A to U+202E, U+2060, U+2066 to U+2069 and U+E0000 to U+E007F (all of them are default-ignorable; the list stays as
  documentation and as a guard against an older Unicode table of the runtime) (astral: matched as one code point, not as two surrogate halves); (3) if the
  first character after the run is `=`, `+`, `-`, `@`, tab, CR, a fullwidth start (U+FF1D `＝`, U+FF0B `＋`, U+FF0D `－`,
  U+FF20 `＠`) or a small-form start (U+FE66 `﹦`, U+FE62 `﹢`, U+FE63 `﹣`, U+FE6B `﹫`), an apostrophe goes in front of the
  original value, which is otherwise unchanged; AC-2 quoting follows. Samples, as JavaScript string literals, each of which
  gets exactly one apostrophe in front: `' =1'`, `'  =1'`, `'\u00A0=1'`, `'\u200B=1'`, `'\uFEFF=1'`, `'\u2060+1'`,
  `'\u202E=1'`, `'\u2066-1'`, `'\u00AD@x'`, `'\u000B=1'`, `'\u061C=1'`, `'\u180E=1'`, `'\u034F=1'`, `'\u{E0000}=1'`, `'\u{E0041}+1'`,
  `'\u{E007F}@x'`, `'\u061C\u{E0041}\u034F=1'`, `'\u2061=1'`, `'\u2064+1'`, `'\u206A-1'`, `'\u206F@x'`, `'\uFE00=1'`, `'\uFE0F=1'`,
  `'\u{E0100}=1'`, `'\u{E01EF}+1'`, `'\u{E0080}=1'`, `'\u{E0FFF}@x'`, `'\u180B=1'`, `'\u180D=1'`, `'\u180F=1'`, `'\u17B4=1'`,
  `'\u17B5=1'`, `'\u115F=1'`, `'\u1160=1'`, `'\u3164=1'`, `'\uFFA0=1'`, `'\uFFF0=1'`, `'\uFFF8=1'`, `'\u{1BCA0}=1'`, `'\u{1BCA3}=1'`,
  `'\u{1D173}=1'`, `'\u{1D17A}=1'`, `'\uFE0F\u2061\u3164=1'`, `' \tx'`, `'＝1'`, `'＋1'`, `'－1'`, `'＠x'`, `'﹦1'`, `'﹢1'`,
  `'﹣1'`, `'﹫x'`, `' ＝1'`; `'\n=1'` becomes `"'` + `\n=1` + `"` (quoted by AC-2). Unchanged: `'−1'` (U+2212), `'–1'`
  (U+2013), `' a=1'`, `'\u061Ca=1'`, `'\uDB40=1'` and `'\uDC41=1'` (lone surrogate halves: not default-ignorable), `'\u{E1000}=1'` (first code point after the default-ignorable block
  U+E0000 to U+E0FFF, not in the run: it is the end of the run and no start), U+FFF9 followed by `=1` (first code point after U+FFF0 to
  U+FFF8), `'—=1'` (U+2014), U+FE00 followed by `a=1`, `'  '`, `'\u200B'`, `'\u061C'`, `'\u{E0041}'` and `'\u{E0100}'` (a run without a start after it), and the runs without a start U+FE00, U+2061 and U+2065 each alone (U+2065 is unassigned but default-ignorable). Headers follow the
  same rules. Test:
  `src/core/web/ui/csv-security.test.ts`

## Reuse and UX

- Existing components: `Button` (variant `outline`) for the button, `assert()` from `src/core/shared` for invalid
  input, `uiTexts` from `src/core/web/copy/ui.ts` for the default texts; in the example `DataTable`, `ListToolbar`
  and `Section`. No new token, no new variant, no raw elements in JSX; the download anchor is only created
  programmatically (`document.createElement('a')`) and never rendered.
- API (source `src/core/web/ui/csv.ts` and `src/core/web/ui/export-csv-button.tsx`):
  - `interface CsvColumn<Row> { readonly header: string; readonly value: (row: Row) => string }` — the value is always
    a string: the caller formats numbers, amounts and dates itself via `src/core/web/lib/format.ts` (import
    `#core/web/lib/format.ts`, R-CODE-07), so that the
    Dutch format (comma as the decimal separator) is in the file.
  - `toCsv<Row>(rows: readonly Row[], columns: readonly CsvColumn<Row>[]): string` — pure, without a DOM.
  - `ExportCsvButton<Row>` with props `rows`, `columns`, `filename`, optionally `label`, `doneLabel`, `errorLabel`,
    `disabled`.
- What is exported: exactly the passed `rows`, in that order. The component fetches nothing, adds no
  total, count or summary line and invents no rows that are not (yet) loaded. With "Meer laden" or a
  cursor the parent decides which rows it passes; the user doc says that an export of a partly loaded list
  holds only the loaded rows.
- States:
  - loading: n/a in the component; the parent sets `disabled` as long as the list loads or is `busy`.
  - empty: the button stays usable; the file holds only the header row (AC-4).
  - busy: n/a — building and downloading are synchronous in one click, there is no busy state.
  - succeeded: status "CSV-bestand aangemaakt." (AC-9).
  - error: alert "Exporteren is niet gelukt. Probeer het opnieuw." (AC-9).
  - stale: n/a — every click exports the rows of that moment; an old message stays until the next click.
- All visible text, literally:
  - default button label: "CSV exporteren" (`uiTexts.exportCsv`)
  - succeeded: "CSV-bestand aangemaakt." (`uiTexts.exportCsvDone`)
  - error: "Exporteren is niet gelukt. Probeer het opnieuw." (`uiTexts.exportCsvFailed`)
  - catalogue, DataTable section: a button with the default label, `filename="voorbeeldgegevens"`, and the existing
    column headers "Naam" and "Rol"; the catalogue instruction (`example-targets.ts`) becomes: "Zoek, filter, sorteer, selecteer en
    laad lokale rijen; exporteer de getoonde rijen als CSV."
- Focus order and keyboard: the button is one Tab stop, in the example directly after the ListToolbar and before the table.
  Enter and Space activate it (native button); the focus stays on the button after the export; the status and alert lines take
  no focus. No extra shortcut.

## Edge cases

| Situation | Behaviour | Error code |
| --- | --- | --- |
| Zero rows | Only BOM + header row | n/a |
| Zero columns, empty header or empty file name | `ExportCsvButton`: `assert()` throws during render (ErrorBoundary); `toCsv` called on its own: `assert()` throws to the caller | n/a |
| Cell starts with `=` `+` `-` `@` tab or CR | Apostrophe in front, then quoting if needed | n/a |
| Formula start (also fullwidth `＝＋－＠` and small forms `﹦﹢﹣﹫`), alone or behind leading whitespace or any default-ignorable character (zero-width, bidi, invisible operators, variation selectors, fillers, tag characters and so on) | Apostrophe in front of the original value (AC-13) | n/a |
| Negative number as text (`-5`) | Becomes `'-5` (text in Excel); safety above calculability | n/a |
| `value` throws or `createObjectURL` fails | Alert message, no download, no ErrorBoundary | n/a |
| Partly loaded list | Only the passed rows; no total | n/a |
| Double click | Every click is its own, complete download | n/a |

## Also affects

Build PR (functional UI in the template, R-WORK-18), exactly these files:

- source: `src/core/web/ui/csv.ts` (new: `CsvColumn`, `toCsv`), `src/core/web/ui/export-csv-button.tsx` (new:
  `ExportCsvButton`, `ExportCsvButtonProps`), `src/core/web/copy/ui.ts` (three new keys `exportCsv`,
  `exportCsvDone`, `exportCsvFailed`; existing keys unchanged);
- tests (new): `src/core/web/ui/csv.test.ts` and `src/core/web/ui/csv-security.test.ts` (AC-1 to AC-5, the latter from a separate tester; AC-13 there too),
  `src/core/web/ui/export-csv-button.test.tsx` (AC-6, AC-7, AC-9, AC-10), `src/web/features/design-system/csv-export-example.test.tsx` (AC-11), `e2e/csv-export.spec.ts`
  (AC-8, AC-10 for Enter and Space, AC-12);
- AC-13 extensions (open points #1365 and #1397, OV-7 and OV-8; separate follow-up PRs): `src/core/web/ui/csv.ts` (`RUN_END` and its comment),
  `src/core/web/ui/csv-security.test.ts` (new samples, red first), `docs/ui-data-display.md` (section "CSV export"),
  a changelog fragment in `docs/template-changelog.d/`;
- barrel: `src/web/ui/index.ts` (exports of AC-11);
- catalogue: `src/web/features/design-system/data-display-examples.tsx` (button in the DataTable section with the shown
  rows) and `src/web/features/design-system/example-targets.ts` (`ExportCsvButton` in the group `example-data-table`,
  text as above);
- user doc: `docs/ui-data-display.md` (section "CSV export": API, Excel format, formula neutralization, only
  loaded rows, formatting via `src/core/web/lib/format.ts`).

Checks this touches: `pnpm check:catalogus`, `src/web/copy/woordenlijst.test.ts` (new texts), the existing
index-to-example test, `check-docs` (AC traceability to tests) and `pnpm ui:check`. n/a: `check:migrations`,
`check:secdef`, `test:db`/policies, `test/security/resources.ts` and permission tests — no table, route or permission.

## Out of scope

Server-side export or an export route, fetching all pages before export, totals or summary lines,
XLSX or other formats, a choice of separator or encoding, column choice by the user, streaming or a
row limit, automatic number or date formatting in `toCsv`, and adding exports to existing screens
(accountbeheer). No new dependency, token, variant, gate or rule; existing tests change only as OV-6 names.

## Test plan

- Unit (`csv.test.ts`): exact strings of AC-1 to AC-4, including all examples from AC-2 and AC-3; the
  `TextEncoder` bytes of the output for AC-5.
- Unit (`csv-security.test.ts`, separate tester, risk work): every new sample of AC-13 that gets an apostrophe is red on the base; the unchanged samples are green on base and head. Invisible samples are
  written as `\u` escapes (`\u{…}` for the tag range), never as literal code points (lesson #1367). The `u` flag of the
  extended `RUN_END` must not change the other ranges: the existing samples stay green and unchanged.
- Component (`export-csv-button.test.tsx`, jsdom): `URL.createObjectURL`/`revokeObjectURL` and the anchor click spied on;
  Blob type and content, `download` name per AC-7 example, anchor gone from the document, revoke after timers, status and
  alert text, own labels, disabled, Enter/Space and focus retention, assert during render on an empty file name, empty
  columns or an empty header.
- E2e (`e2e/csv-export.spec.ts`, real local stack): Playwright download on `/design-system`, name and bytes, export
  before and after "Meer laden", `scanAxe` at 375 and 1280 px.
- Catalogue (`csv-export-example.test.tsx`): barrel exports and the example inside `#example-data-table` (AC-11).
- Process evidence (no AC): format, lint, typecheck, ratchet, `check:catalogus` and the existing tests unchanged and green.

## Data changes (with grants)

n/a — no table or migration; the export runs entirely in the browser (Routes and error codes).

## Open questions

- **OV-1 ✅ decided (recommendation followed; the owner can decide otherwise at the merge)** — Default texts of the button and messages: "CSV exporteren", "CSV-bestand aangemaakt." and
  "Exporteren is niet gelukt. Probeer het opnieuw." (infinitive per the word list; the browser reports the download
  itself, so "gedownload" could not be verified).
- **OV-2 ✅ decided** — A cell that starts with `-`, such as a negative number, becomes text in Excel: leave it so, as the
  owner asked; neutralizing formula injection weighs more than calculating with negative numbers in the export.
- **OV-3 ✅ decided (recommendation followed; the owner can decide otherwise at the merge)** — Behaviour at zero rows: the button stays usable and gives only the header row; a disabled button
  without explanation is less clear, and the parent can set `disabled` itself.
- **OV-4 ✅ decided** — Only passed/loaded rows, no fictitious totals; entirely in the browser, in
  `src/core/web/ui`, example with the DataTable examples (owner assignment 2026-11-13).
- **OV-5 ✅ decided** — Division of roles: neutralizing formula injection is security, so risk work (R-WORK-04);
  a separate tester writes the tests before the developer. Execution: the developer wrote the first tests themselves; a separate
  tester checked them afterwards against the spec and added `csv-security.test.ts` (owner decision, 2026-11-23).
- **OV-6 ✅ decided** — Look-alike and invisible characters before a formula start (open point of PR #929): neutralize them
  too (AC-13; owner decision 2026-12-08, #1345). At the spec review the owner added the bidi controls, U+00AD and the small
  forms (2026-12-09). Tests that pinned such a cell as unchanged under AC-3 change with it and move to AC-13 in
  `csv-security.test.ts`: `csv.test.ts` (` =1`), `csv-security.test.ts` (`\n=1`, `\n-1`, the list of not-named first
  characters, the header ` =Kop`).
- **OV-7 ✅ decided** — Invisible characters outside the AC-13 run (open point #1365, follow-up of #1345): U+061C (the
  only bidi mark missing), U+180E, U+034F and the tag range U+E0000 to U+E007F join the run, same reasoning as the bidi
  controls and OV-2 (neutralize when in doubt; whether Excel evaluates such cells is not proven). Owner decision
  2026-12-09: spec change, recommendation (all four) followed. `RUN_END` stays one unanchored search without a quantifier.
- **OV-8 ✅ decided** — Other default-ignorable characters before a formula start (open point #1397, follow-up of #1365): the run
  becomes JavaScript whitespace except tab and CR, plus the Unicode property `Default_Ignorable_Code_Point` (`\p{…}` with the `u`
  flag), plus the explicit list of OV-7 (all members of the property; kept as documentation and as a guard against an older Unicode
  table). Same reasoning as OV-2 and OV-7 (neutralize when in doubt; whether Excel evaluates such cells is not proven). Owner
  delegated the choice on 2026-12-10, recommendation (widen) followed. Consequence: the existing unchanged samples
  `'\u{E0080}=1'` (cell and header) are now run members and get an apostrophe; the new boundary samples are `'\u{E1000}=1'` and
  U+FFF9 followed by `=1`. `RUN_END` stays one unanchored search without a quantifier (linear).
