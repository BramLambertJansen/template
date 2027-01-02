---
kind: changed
---

- On a phone (below `md`, on a screen, never on paper) a list of records is cards: every `DataTable` by default, and the
  account list and the sessions. Sorting goes through a select "Sort", ticking through a button "Select" that then reads
  "Cancel" and clears the ticks of all pages (spec `docs/template/specs/ui-data-display.md`, "Cards on the phone"). On a
  computer nothing changes in a normal window; one as narrow as a phone, zoomed in or with very large text, shows cards
  too.
- `DataTable` and `Skeleton` have `cards` (default `true`), `Skeleton` also `values`; `Table` has `cards` (default
  `false`) and `TableCell` `label`. The default look record gains the utility `table-cards`.
- The parts of `Table` write out their role (`table`, `rowgroup`, `row`, `columnheader`, `rowheader`, `cell`).

### When updating

- Every `DataTable` is a list of cards on a phone: look at each, put the column that names the record first, and give
  `cards={false}` where people compare columns.
- Your own `e2e/screens.ts`, entry `/account`: use
  `.getByRole('row').filter({ has: page.getByRole('button') })` instead of `.getByRole('row').nth(2)`; otherwise
  `checkScreen` says that what the screen must show is gone.
- `<Skeleton shape="table">` is cards too: give `values` when the table has actions or ticks (your `files-page.tsx`:
  `values={columns.length - 1}`), and `cards={false}` before a raw `Table` or a `DataTable` that stays a table.
- An own browser test below 768 px, and every entry of your `e2e/screens.ts`, must change when it reads headings or
  `aria-sort`, ticks without pressing "Select", finds or counts rows with the row of headings (`.nth(1)`,
  `toHaveCount(n + 1)`: use the text of the row), or finds a value by the name of its cell
  (`{ name: 'User', exact: true }` is now "Role: User": use its text). An own unit test finds one more select ("Sort")
  with a sortable column and one more button ("Select", or "Cancel" with ticks).
- `Table` and its parts write out their role: a `Table` you gave another role, such as `grid`, needs the matching role on
  its rows and cells.
- Your own `Table` stays as it is; `cards` on it and `label` on its cells turn it into cards.
