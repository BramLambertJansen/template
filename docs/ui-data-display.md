# Data display and navigation

These components belong to [the spec](template/specs/ui-data-display.md) and are on the existing admin page
`/design-system` with working examples. Import components and types from the app barrel `src/web/ui/index.ts`.
No new dependency, network layer, token or authorisation is needed.
The local example images are in `src/web/public/`, under the Vite root (`vite.config.ts:95`). As a result they load
via the same origin in development and in the production build, without extra configuration.

## IDs and input

Use non-empty, unique IDs for the rows and columns of `DataTable` and for the items of `Tabs` and `Gallery`.
The row ID comes from `getRowId`; columns and items have their own `id`. A `DataTable` needs at least one column.
The components refuse input that does not meet this; an empty list of rows or items is allowed.

## DataTable

Give rows, getRowId, columns and a label. A column has id, header and cell(row); sortable makes the header operable
when sort/onSortChange are given too. DataTable does not sort data itself: the parent handles sorting locally or
in the query. Without sort props the table stays static. Use AsyncView outside the table for loading/error/empty with
queries, with `skeleton={<Skeleton shape="table" columns={…} />}`: `columns` counts every column, also the one for
`selection` and the one for `rowActions`. The skeleton uses the parts of `Table`, so it follows the `--table-*` and
`--card-*` tokens (`src/core/web/ui/skeleton.tsx`). On a phone it is cards with `values` lines under the title (default
`columns - 1`): give `values` when the table has actions or ticks, and `cards={false}` before a table that stays one.

`selection` is optional and managed by the parent. Pass `selectedIds`, `onSelectionChange`,
`selectionLabel` and `selectAllLabel` in it: the last two name the checkboxes for screen readers.
`selectedIds` holds stable ids, also from other pages. Select-all touches exclusively the supplied rows;
with no rows it is disabled and when partly selected it is native indeterminate. The parent decides when the selection
resets on filtering. `rowActions` with `actionsLabel` stays a separate column; make your own actions disabled when
`busy`.
`busy` blocks sorting, selecting and loading more and sets aria-busy. The table example uses local data.

`loadMore` receives hasMore/loading/onLoadMore/label/loadingLabel; the parent manages cursor/data and loading state.
A list with "Meer laden" is always `DataTable` with `loadMore` inside `AsyncView` with `refresh`, with rows via
`uniqueById` (`docs/golden-path.md`, step 9; spec `resource-generator`).
A "Load more" list makes up no page numbers or totals. A table with pages uses `PagedView` (below). Set loading as soon
as loading starts, to block repeated actions.
The named Table region stays reachable with the keyboard; where the table is not cards, it scrolls internally.

### Cards on the phone

Below `md`, on a screen and never on paper, every row is a card (`src/core/web/styles/index.css:361`, variant
`phone-cards`, utility `table-cards`). The same rows and cells: no second list. The first column is the title and has no
name, so put the column that names the record first; every other value stands under it as "Name: value", and the row
actions at the top right. A value of `null` takes no room: give words where a missing value matters, such as "Unknown".

- `cards` on `DataTable` is `true` by default; `cards={false}` keeps the table that scrolls sideways, for columns that
  people compare.
- Above the cards stand, only on a phone: a select "Sort" with each sortable column in both directions, and a button
  "Select" that shows the tick boxes and then reads "Cancel" (`src/core/web/ui/data-table.tsx:82`). "Cancel" clears the
  ticks of all pages with one `onSelectionChange([])`. Ticked ids show the boxes without "Select".
- A screen that sorts through `ListToolbar` makes no column sortable, or it has two sorts.
- A table of your own: `cards` on `Table` (default `false`) and `label` on every `TableCell` but the title and the
  actions. A cell in the middle without `label` lands at the place of the actions.
- A value that is a block (a checkbox, an image) stands below its name. A wide part of your own that cannot wrap sticks
  out: make it wrap or use `cards={false}`.
- A skeleton has no controls, so with sorting or ticks the cards move down once by that row.

The exact props and how they fit together are in [DataTableProps](../src/core/web/ui/data-table.tsx).

## PagedView

Spec [page-buttons](template/specs/page-buttons.md). `PagedView` goes around a table, or around the same rows as blocks
(a data gallery), and shows below it the range ("1 to 25 of 180") and the page numbers
(`src/core/web/ui/paged-view.tsx`). Example: the PagedView section on `/design-system`
(`src/web/features/design-system/paged-view-example.tsx`).

- Props: `label` (what is paged), `result` (`page`, `pageSize` and `total` of the table answer), `busy`
  (`query.isPlaceholderData`) and the content as children. The query is
  `useQuery(useTablePage({ search, queryKey, fetchPage }))` in `queries.ts` (`src/core/web/lib/table-page.ts`).
  `queryKey` holds the whole search, so also the page: without it every page would show the rows of the first.
- `DataTable` marks its old rows with `aria-busy` through `busy`; around blocks the screen sets `aria-busy` itself.
- The page is in the address (`setPage` of `useListSearch`); another search, filter or sort order drops it. A page that
  no longer exists gets the address of the page that came.
- Ticked rows: the screen holds `selectedIds` above `PagedView`, so they stay when the user pages; select-all touches
  only the visible page, and the screen gives `BulkActions` its count.
- Export: `ExportCsvButton` writes only the rows it gets. With pages give `data.items` and a `label` that says so, such
  as "Export this page".
- One paged table per screen: the address has one `page`.

What an app changes, each in one place outside `src/core`:

| What | Where |
|---|---|
| Shape, border, shadow, weight and colors | the `--button-*` values and colors in `src/web/styles/theme.css`; they change all buttons together |
| The texts, for example "1–25 of 180" | a set made with `overrideTexts` in `src/web/copy`, which `src/web/main.tsx` passes on |
| Rows per page of an own table | `src/shared/limits.ts`, one value per table |
| Other page buttons on its own screens | an own component in `src/web/ui` |

An own component uses the same answer, `useTablePage` and `setPage`, and does itself what `PagedView` does: correct the
address of a page that no longer exists, scroll to the top after a choice, keep the focus when a button disappears, and
speak the range.

## CSV export

Spec [csv-export](template/specs/csv-export.md). `ExportCsvButton` downloads the rows you pass as a CSV file,
entirely in the browser: no route, permission or dependency. Example: the DataTable section on `/design-system`.

- API: `rows`, `columns` (`CsvColumn<Row>`: `header` and `value(row)`), `filename` (trimmed, `.csv` appended when
  missing), optionally `label`, `doneLabel`, `errorLabel` and `disabled`. `toCsv(rows, columns)` returns the same text
  without a download (`src/core/web/ui/csv.ts`).
- Excel format: UTF-8 with BOM, semicolon as separator and CRLF between lines, so Dutch Excel opens the file
  correctly right away. A cell with `;`, `"` or a line break goes between quotes.
- Formula neutralisation: a cell or header that starts with `=`, `+`, `-`, `@`, tab or CR gets a leading apostrophe,
  so Excel does not run it as a formula. A negative number therefore becomes text. The same holds when such a start, or
  a fullwidth or small-form look-alike (`＝＋－＠`, `﹦﹢﹣﹫`), comes after leading whitespace or any default-ignorable
  character (Unicode property `Default_Ignorable_Code_Point`: soft hyphen, zero-width, word joiner, bidi marks including
  the Arabic letter mark, invisible operators, variation selectors, Mongolian selectors, Hangul fillers, combining grapheme
  joiner, tag characters and so on); the apostrophe goes in front of the value as it is (csv-export/AC-13).
- Loaded rows only: the button exports exactly the passed `rows`, in that order. With "Meer laden" or a cursor,
  an export of a partly loaded list holds only the loaded rows; no total or count line is added.
- Formatting: `value` always returns a string. Format numbers, amounts and dates yourself with
  `useFormat()` (`src/core/web/ui/ui-language.tsx:38`), so the file has the format of the language of the app.
- Set `disabled` while the list is loading. An empty `filename`, empty `columns` or an empty header throws during render
  (ErrorBoundary); an error while building or downloading shows the error line below the button.

## Tabs

Tabs receives a label and items with id/label/content/disabled. Use value/onValueChange for controlled behaviour or
optionally defaultValue. Left/Right/Home/End move focus; Enter/Space activates. Inactive panels stay mounted
but hidden, so input is kept. A panel with focusable content of its own gets no extra Tab stop.
Unknown explicit values are not replaced; the first enabled tab stays reachable. If an active
uncontrolled tab disappears, the first enabled tab takes over without a change callback. Focus recovery steals no
external focus.
Also when tabs are loaded later or come back after an empty or fully disabled state in between, the first enabled
tab becomes active. That choice is then kept when reordering. An unknown explicit value is not replaced then either
(`src/core/web/ui/tabs-empty-recovery.test.tsx`).
After deliberately leaving a visible, reachable field, a blur without a next focus target is respected too
(`src/core/web/ui/tabs.tsx:98`); a later change by the parent then does not pull focus back.

Look: words on a line of 1px with a thick line under the chosen tab, which slides (utility `tabs-line`,
`src/core/web/styles/index.css:662`). The row is as wide as its words, at least `min(100%, --tabs-row-width)`, and
scrolls when it does not fit. Change it in `theme.css` with `--tabs-indicator-width`, `--tabs-indicator-color`,
`--tabs-radius` (the focus ring) and `--tabs-row-width` (`100%` spreads the tabs, `0px` keeps them as wide as their
words). A browser without anchor positioning draws the line on the chosen tab, without sliding. `Tabs` takes the width of its parent, not
of its words: in a parent that shrinks to its content (`w-fit`, a flex item without `flex-1`) give it a width.

## RowActions

The actions of one table row (`src/core/web/ui/row-actions.tsx:64`), for `rowActions` of `DataTable`. `shown` holds the
most used action as an icon with its `label` as name and tip; `menu` stands behind three dots, delete too. `label` is
the accessible name of the dots: start it with the core text `rowActions` ("Actions for Anna"), which is also their tip,
so that someone who says what they see reaches the button. Two actions of a row never share a label.
`busy` makes the whole row busy, `busy` on one action only its icon; buttons stay focusable. An item of the menu puts
the focus on the dots before it runs, so a dialog it opens gives the focus back there; `menuButtonRef` points to that
button. Without any action nothing is rendered.

## Gallery

Gallery items hold id/src/alt and optionally caption/description. Name the list with label and give unavailableText.
Images load lazily. An error shows a placeholder; a different src is tried again. For decorative images
alt may be empty. For the preview, pass `preview.previewLabel` and `preview.closeLabel`; both belong to the
optional `preview` object ([GalleryProps](../src/core/web/ui/gallery.tsx)). A caption becomes the
Dialog title, otherwise the preview label. The existing Dialog guards focus/Escape; removing the open card closes the
preview and focuses the gallery container. The preview content has internal vertical scrolling. No remote example
media.
Preview buttons wrap long labels inside the card (`src/core/web/ui/gallery.tsx:87`), so they do not widen the page.

## ListToolbar

Existing Select filters and props stay usable. `searchable` on a filter uses Combobox; an empty Select option
becomes the placeholder and is not passed to Combobox. The clear action picks the empty value. Disabled options are
only active in searchable mode; the Select contract does not change.

`showActiveFilters` shows removable chips for the committed search term and filter values. Clearing a filter chip
changes one filter and focuses that field; clearing the search chip or everything cancels the pending search debounce.
The parent manages URL/query/sorting.
Filter IDs get their own prefix, also when their value is search or sort. No chips for sorting.
A running search debounce uses the current `onQueryChange` when it ends, also if the parent changes a filter or the
sorting in the meantime. A new callback alone does not restart the wait and sends no extra search.

`searchError` shows what is wrong with the search term below the field, marks the field invalid and links it beside
`searchHint` (`src/core/web/ui/list-toolbar.tsx:89`). From `md` the parts of a row are aligned at the top; the clear
button gets the room of a label above it (`src/core/web/ui/list-toolbar.tsx:96`).

## Carousel

Withdrawn from this batch at the request of the owner (2026-10-15): the touch regression (tap on a slide action after a
swipe) kept failing in `gate:slow`. Component, example and tests were removed; AC-7 is withdrawn by
[ADR 0114](template/adr/0114-carousel-uit-ui-data-display.md). A Carousel only comes back with a new spec.

## Acceptance evidence

| Criterion | Tests |
| --- | --- |
| AC-1 exports/types/default compatibility | `src/web/ui/data-display-barrel.test.tsx`, typecheck, check:catalog |
| AC-2 table/sorting/ids | `src/core/web/ui/data-table.test.tsx`, `e2e/ui-data-display.spec.ts` |
| AC-3 selection/busy/empty/load more | `src/core/web/ui/data-table.test.tsx`, `e2e/ui-data-display.spec.ts` |
| AC-4 tabs/keyboard/state/focus | `src/core/web/ui/tabs.test.tsx`, `src/core/web/ui/tabs-blur.test.tsx`, `src/core/web/ui/tabs-empty-recovery.test.tsx`, `e2e/ui-data-display.spec.ts` |
| AC-5 gallery/error/preview | `src/core/web/ui/gallery.test.tsx`, `e2e/ui-data-display.spec.ts` |
| AC-6 toolbar/adaptation/chips/debounce | `src/core/web/ui/list-toolbar-filters.test.tsx`, `e2e/ui-data-display.spec.ts` |
| AC-7 carousel/controlled/swipe | withdrawn by [ADR 0114](template/adr/0114-carousel-uit-ui-data-display.md) |
| AC-8 structural changes/id errors | `src/core/web/ui/data-table.test.tsx`, `src/core/web/ui/tabs.test.tsx`, `src/core/web/ui/tabs-empty-recovery.test.tsx`, `src/core/web/ui/gallery.test.tsx`, `src/core/web/ui/list-toolbar-filters.test.tsx` |
| AC-9 source index and examples | `e2e/design-system-coverage.spec.ts`, `e2e/ui-data-display.spec.ts`, check:catalog |
| AC-10 responsive/touch/axe/CSP/theme/reduced motion | `e2e/ui-data-display.spec.ts` |
| AC-11, 24, 28 cards, sorting and "Select" of the example | `e2e/ui-data-display.spec.ts` |
| AC-12 to 19, 21 to 23, 30, 31, 33 to 41 cards in the browser | `e2e/table-cards-template.spec.ts` (template only) |
| AC-20 roles of `Table` | `src/core/web/ui/table.test.tsx` |
| AC-25, 26, 27, 32, 42 controls | `src/core/web/ui/data-table-cards.test.tsx` |
| AC-29 ticks over pages | `e2e/ui-paged-view.spec.ts` |

Every test file names the criterion as `ui-data-display/AC-n` above the test that checks it.

Test files are next to the core components; the browser flows use real login/API at 375 and 1280 px. Existing tests
only got the AC comment; no gate, timeout or runner setting is changed. The table/filter/gallery combination has
exclusively local data.
