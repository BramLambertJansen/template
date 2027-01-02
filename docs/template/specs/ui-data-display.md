---
status: approved
namespace: ui-data-display
---

# DataTable, Tabs, Gallery, filter bar and Carousel

## Goal

The owner asked to take up all five UI extensions. This proposal makes the build concrete on branch
`codex/ui-data-display`, as a follow-up to [UI collections](ui-collections.md). No build rights before owner review and merge
of the spec and the exact mandate to main (ADR 0046). Order: DataTable, Tabs, Gallery, ListToolbar, Carousel, joint catalog.
The Carousel is withdrawn (ADR 0114); the paragraph about it stays as a record.

## Roles and who sees what

No new roles/rights. Components know no accounts. Examples with fictitious local data on the existing
admin route `/design-system`, behind the existing guard. All existing examples and exports keep working.

## Data changes (with grants)

n/a — no storage, migration, upload, provider or database change.

## Routes and error codes

n/a — no new route, API, permission or error code. Queries keep AsyncView for loading/error/empty.

## Integration

n/a — no external service; the components and examples use only local data.

## Copy the shape of

n/a — presentation components without a resource, route or form path of account management from `docs/golden-path.md`;
the basis is the existing kit under Reuse and UX.

## Reuse and UX

Existing Table primitives, Button, Checkbox, Combobox, Select, Input, Field, EmptyState, Dialog, ListToolbar and tokens
stay the basis. No new dependency, inline styles or tokens. Feature examples import exclusively the app barrel.
The filter bar becomes a compatible extension of ListToolbar, not a second FilterBar.

### DataTable

- Generic DataTable<Row>: readonly rows, getRowId, columns, mandatory label, optional caption/emptyContent/busy.
  Columns: unique non-empty id, string header, cell(row): ReactNode, optional sortable. Duplicate/empty row/column ids assert.
- Native existing Table/Header/Body/Row/Head/Cell; no grid keyboard engine. A named scroll region keeps wide content inside; on a phone the rows are cards (below).
- Optional controlled sort and onSortChange together: { columnId, direction: asc/desc } or null. A new column starts asc,
  then toggles asc/desc; aria-sort exclusively on the active header. The parent sorts the data: no automatic local reordering.
  An unknown/removed sort column gets no active header. A non-sortable column does not respond.
- Optional selection object: selectedIds, onSelectionChange, selectionLabel(row), selectAllLabel. Native Checkbox;
  select-all touches only visible rows and keeps ids of other pages. Without visible rows select-all is unchecked and disabled. Native indeterminate via an input ref when partly
  selected. No selection config: no selection column. The parent manages the selection reset on filters/sort.
- Optional rowActions(row) plus actionsLabel: standalone controls, no clickable row or nested buttons.
  Busy sets aria-busy and blocks sort/select/loadMore; the parent disables its own row actions.
- Empty rows: one cell with the right colspan and emptyContent. AsyncView manages query states outside the table.
- Optional loadMore object with hasMore/loading/onLoadMore/label/loadingLabel. Shown only with hasMore; loading/busy
  prevents a double action. No cursor state, page numbers or assumed totals. The parent shows the result status separately.

### Cards on the phone

Piece 13b of [the design track](../../plans/backlog/design-track.md). Route: full; the owner lands it. On a phone someone reads records without scrolling sideways, and can still sort, tick and use the
actions of a row. Chosen by the owner (2 January 2027): cards also for the account list and the sessions, sorting through a select, ticking through "Select". On a computer nothing changes.

```ts
// DataTable
readonly cards?: boolean; // default true; false keeps the table that scrolls sideways, for columns that people compare
// Table
readonly cards?: boolean; // default false; the account list and the sessions ask for it
// TableCell
readonly label?: string; // the column name, shown before the value on a card
// Skeleton, shape 'table'
readonly cards?: boolean; // default true, as DataTable
readonly values?: number; // values under the title of a card; default columns - 1
```

**One DOM, only CSS.** The same rows and cells; no second list, no `matchMedia`. In `src/core/web/styles/index.css` a custom variant `phone-cards`, `@media screen and (width < 48rem)` (below `md`, never on paper), and one utility `table-cards`
on the wrapper that `Table` already has; its rules reach the table, rows and cells inside it. Without `cards` the wrapper does not get the utility, so nothing changes there. No token, no dependency.

**Roles.** `Table` and its parts write their own role out: `table`, `rowgroup`, `row`, `columnheader` (`rowheader` with `scope="row"`), `cell`; a `role` of the caller wins. Measured in Chromium 159: with another `display` it keeps
table, row and cell by itself but loses the column heading; with the roles written out all are there and axe finds nothing. Safari has long dropped the whole table meaning without written roles; no Safari was here to measure, so that is checked by hand.

**The card**

- Each body row is a card: background, `--card-radius`, `--card-shadow` and `--card-border-width` of `surface`, padding `p-3` with 16px at both sides, 8px between cards (`gap-2`), as the rows of the trial screen (`ActionRow`, `Stack gap="sm"`).
  The wrapper has no surface, border or `overflow` of its own then; it stays the region with its name, Tab stop and focus ring, because screens put the focus on it. Inside another `surface` or a dialog (the sessions) a card has a 1px border and no shadow.
  With `--list-look: lines` (spec [app-thema](app-thema.md), part F) a card has no surface, rounding, shadow or side edges, 4px at both sides, a line of 1px below and no gap to the next; the order and the controls stay. The room to press a tick box then reaches past the row, into the padding of the page; the box itself stands in the row.
- The place of a cell: with `label` it is a **value**; without one, the first is the **title** and a later one holds the **actions**. `DataTable` gives every column but the first its `header` as `label`, and marks the cells with a tick box (`data-tick`).
- The title is `text-base font-semibold` (a `Text` in it keeps its own weight, as the device of a session does), at the left, in a row at least as high as a control; the actions stand at the top right beside it. A value stands on a line of its own below, `text-sm`, `gap-y-1`: the name in `--muted-foreground`, a colon, the value.
- The name is drawn by `::before` from `data-label`, so the text of a cell stays the value alone, for tests and for copying. It is heard with the value, once: the headings are not displayed. A `label` of `''` draws nothing.
- An empty cell (`:empty`; today an empty field in the table) takes no room on a card: a name without a value says nothing. To show that a value is missing, the cell gives words, as "Unknown" in the account list.
- Everything starts at the left and wraps, also inside a word; `wrap` and `whitespace-nowrap` of a cell do not count. With `large-text` the padding is `p-2` and the actions stand below the values, where they may wrap: `table-cards` sets `flex-wrap` on what stands directly in that cell, and `RowActions` itself does not change, as it would then stack its buttons in a table too.
- A cell with `colspan` (the empty text) is one plain line, not a title. A caption stands above the cards. The tint under the pointer stays.
- Tab goes title, values, actions, as in the source; the actions stand higher than the values. That is accepted: it is within one card, and values seldom hold a control.

**Controls**, one row above the region, only in `phone-cards` and only what the table has; not with `cards={false}`. Without rows there is no control and no "select all", except "Cancel" while ids are ticked; that button then goes when pressed, so the focus goes to the region. That "select all" is only hidden by CSS on a card; in the table it stays, disabled.

- **Sorting**: a `Select` in a `Field` named "Sort", when `onSortChange` and a sortable column are there. One control, as the sorting of `ListToolbar`: per sortable column "Name, ascending" and "Name, descending". It calls the same `onSortChange`.
  With `sort` null or an unknown column it shows "Not sorted", an option that cannot be chosen; otherwise that option is not there. While `busy` it is not `disabled`, because sorting itself makes the table busy and the focus would be lost: `aria-disabled`, and a choice calls nothing.
  A screen that sorts through `ListToolbar` makes no column sortable, so it never has two; only the DataTable example of the catalogue shows both.
- **Ticking**: an outline `Button` "Select". It shows the tick boxes at the left of the title and, as first line in the region, the same "select all" as on a computer, with its text. The button then reads "Cancel" (existing text); that clears every tick, also of other pages, with one `onSelectionChange([])`, and hides the boxes.
  Once shown, through "Select" or because `selectedIds` is not empty (whatever page the ids are on), the boxes stay until "Cancel", also when the last tick goes: nothing is ticked and out of sight, and no box goes from under the focus. After "Cancel" they go as soon as `selectedIds` is empty, also when the parent empties it later, and do not come back by themselves. When the parent refuses, a tick or untick by hand after it makes them stay again. While `busy` the button is `busy`.
  Not "Done": that word promises to keep what was ticked. The text of a tick box is for screen readers only on a card, since the title says it; its label stays 44 by 44 px.

| Key in `src/core/web/copy/ui.en.ts` and `ui.nl.ts` | English | Dutch |
|---|---|---|
| `sort` | Sort | Sorteren |
| `sortAscending(column)` | (column), ascending | (column), oplopend |
| `sortDescending(column)` | (column), descending | (column), aflopend |
| `notSorted` | Not sorted | Niet gesorteerd |
| `select` | Select | Selecteren |

**Skeleton.** The table shape uses the same `table-cards`: a title, `values` lines one text line high, the other cells hidden. Accounts `columns={6} values={4}`, files `columns={columns.length + 1} values={columns.length - 1}`; the code of `pnpm new:resource` stays, but its one column, the date, is then a title without a name until the app puts its own first column before it. It draws no controls: see Edge cases.

**Print**: the table with its headings, without the controls, also from a phone.

| Part | Origin |
|---|---|
| `DataTable`, `Table`, `TableCell`, `Skeleton` | adjusted |
| `Select`, `Field`, `Button`, `Checkbox`, `RowActions`, `BulkActions`, `PagedView` | reused |
| A list of cards beside the table (`List`, `ActionRow`) | not used: it would double ids, focus and dialogs |

### Tabs

- Items with a unique non-empty id, label, content, optional disabled; mandatory tablist label. Controlled value/onValueChange
  or defaultValue. Without an explicit value the first enabled tab starts. An invalid explicit value chooses no replacement.
- Horizontal tablist; manual activation. Left/Right moves focus with wrapping over enabled tabs; Home/End to
  first/last. Enter/Space/pointer activates. Up/Down stay native. Roving tabIndex: one reachable enabled tab.
- Native Buttons with role tab, aria-selected/controls; panels with role tabpanel with aria-labelledby and unique ids per instance.
  Inactive panels stay mounted but hidden, without Tab focus. The panel container is focusable if the content has no focus point.
- With an unknown active id the first enabled trigger stays reachable; all disabled/empty has no active tab.
  If the parent hides focused content, restore focus to the new active or first enabled tab. Never to a disabled tab.
  The mobile tab strip scrolls internally; focus stays visible. No URL/router linking.
  If the active uncontrolled tab disappears or becomes disabled, activate the first enabled tab; this is a structural recovery without
  an onValueChange callback. A removed focused trigger recovers to an enabled trigger, or to the focusable tab container if all
  tabs are disabled/empty. Recover only when focus is lost from this instance; steal no focus from elsewhere.

### Gallery

- A named Gallery with readonly items: unique non-empty id, src, alt, optional caption/description. Native list and
  figure/figcaption. One column on mobile, two at sm, three at lg; fixed aspect ratio, object-fit cover, lazy and bounded width.
- Long captions wrap. Empty shows emptyContent. An image error shows unavailableText without a fallback request/retry loop;
  a new src tries again. The caption stays visible. Alt is the caller's responsibility; decorative alt='' is allowed.
- Optional preview config with previewLabel(item) and closeLabel. A separate Button opens the existing Dialog with the whole
  image/caption/alt. Escape/close restores opener focus. A removed item closes the preview and focuses the gallery container.
  No nested action controls, zoom, upload or next/previous lightbox. The Dialog title is the caption if not empty,
  otherwise previewLabel(item), also with a decorative alt. Preview content scrolls vertically within the existing Dialog bounds.
- Examples use existing local assets or small new repo-owned SVGs; no external media requests.

### Filter bar: extending ListToolbar

- Existing props, Select filters, sorting, the 300ms search debounce and clear focus stay compatible. ListToolbarFilter gets
  an optional searchable: true that uses the existing Combobox. The existing empty Select option is filtered out;
  its label becomes the placeholder. Clearing is available via clearable/clearLabel and calls onChange('').
  ListToolbarFilter options may additionally contain disabled, effective exclusively with searchable; the existing
  Select contract does not change. Non-empty values/labels stay the same. Filter ids are unique/non-empty and get
  their own id prefix so that ids “zoeken” and “sorteren” also do not clash with the search/sort field.
- Optional showActiveFilters shows a named list “Actieve filters”: chip buttons for the committed search term and non-empty
  filters. Text `<label>: <optionlabel>`, an unknown value shows itself. Name `Verwijder <label>: <waarde>`.
  Sorting gets no remove chip. No new badge primitive.
- A filter chip calls only its own onChange('') and focuses the matching field. The search chip cancels the pending debounce, empties
  the search input and calls onQueryChange('') exactly once; focus back to the search field. No late callback that restores the search text.
  The existing “Filters wissen” cancels the timer, calls onClear and focuses the search field; the parent also resets sorting.
- No own router/query management. Controls and chips wrap at 375 px. A combined example filters/sorts a local table
  and gallery; the selection resets on a filter change so that the example applies no hidden selection.

### Carousel

- A named Carousel with items { id, label, content ReactNode }, unique non-empty ids; controlled value/onValueChange or
  defaultValue. Without an explicit value the first slide; an unknown explicit id shows no arbitrary replacement and
  offers navigation to the first slide. Empty: emptyContent; one slide: no superfluous navigation with a valid active value;
  with an invalid value the first choice button stays reachable as a recovery control, also with one item.
- A named region with aria-roledescription “carrousel”; slides group/“dia”, name `<n> van <totaal>: <label>`.
  One visible, the others mounted/hidden without Tab focus. Buttons “Vorige dia”/“Volgende dia”, no wrapping, disabled at the edges.
  Choice buttons `Toon dia <n>: <label>` with aria-current on the active slide.
- Touch/pointer swipe via Pointer Events: only a non-interactive background; a horizontal delta of at least 50 CSS pixels
  and larger than the vertical delta gives one step on pointerup. Pointercancel does nothing; vertical scroll via touch-action
  pan-y keeps working. Links/buttons/inputs keep click/selection; no swipe start from interactive content.
- Native buttons provide keyboard operation; no general arrows that intercept text fields. A user change announces the
  position via aria-live polite, the initial render does not. If the parent programs another slide while focus is in disappearing content,
  focus goes to the active choice button, or to the container without an active slide. A navigation click keeps focus where possible.
- No autoplay, timers, animation, drag effect, matchMedia or gesture dependency. Reduced motion is respected by default.

### Examples and texts

Sections: “DataTable”, “Tabs”, “Gallery”, “ListToolbar”, “Carousel”. Text proposal: “Sample data”, “Name”, “Role”,
“Status”, “Actions”, “View”, “Select all visible rows”, “Select Anna Vaughan”, “Load more”, “Loading…”,
“No results.”, “Search”, “Sort”, “All roles”, “User”, “Administrator”, “Overview”, “Details”, “Disabled”,
“Image not available.”, “View image”, “Close”, “Previous slide”, “Next slide”, “Active filters”,
“Remove”, “carousel”, “slide”, “of”. Rows Anna Vaughan/Bert Johnson; captions “Landscape”, “Architecture”, “Detail”.
Core receives texts as props or uses the operating labels above; change no existing copy file.

Examples show DataTable basic/sort/select/actions/empty/busy/load more, Tabs default/controlled/disabled with preserved
input, Gallery empty/error/long caption/preview, Toolbar old Select mode plus Combobox/chips and a combination example,
Carousel empty/one/several with interactive content. Catalog instructions describe this operation briefly in Dutch.
No artificial network layer in core; query states via the existing AsyncView pattern.

## Acceptance criteria

- **ui-data-display/AC-1** — Public components/types via the app barrel; existing imports/default behavior keep working;
  no new dependencies, tokens or gates. Test: `src/web/ui/data-display-barrel.test.tsx`
- **ui-data-display/AC-2** — DataTable has native semantics, stable ids, controlled sort/aria-sort; the parent decides the row order. Test: `e2e/ui-data-display.spec.ts`
- **ui-data-display/AC-3** — Select-all/indeterminate/keeping other page ids, independent actions, busy and loadMore work;
  no double actions or fictitious cursor/totals, an empty cell with the right colspan.
  Test: `src/core/web/ui/data-table.test.tsx`
- **ui-data-display/AC-4** — Tabs keyboard/manual activation, roving focus, disabled, controlled/default and unique relations
  work; hidden content keeps its state without hidden focus. Test: `e2e/ui-data-display.spec.ts`
- **ui-data-display/AC-5** — Gallery has responsive semantics, alt/captions, empty/error/src recovery and a Dialog preview with
  Escape/focus recovery, also for a removed item. Test: `src/core/web/ui/gallery.test.tsx`
- **ui-data-display/AC-6** — ListToolbar stays compatible, supports Combobox/chips, clearing one/all with focus;
  a cleared search term does not return through a pending debounce. Test: `src/core/web/ui/list-toolbar-filters.test.tsx`
- **ui-data-display/AC-7** — Withdrawn by ADR 0114 (Carousel out of this tranche). Was: Carousel buttons/direct
  choosing/swipes respect the edges, vertical scroll and interactive content; no autoplay, hidden focus or incorrect
  position broadcasts.
- **ui-data-display/AC-8** — Multiple instances/dynamically removed items keep valid ids/focus; duplicate/empty ids assert;
  unknown controlled values cause no replacing choice or callback.
  Test: `src/core/web/ui/tabs-empty-recovery.test.tsx`
- **ui-data-display/AC-9** — All source index components and finite variants have reachable working examples;
  check:catalogus and the existing index-to-example test stay green without exceptions.
  Test: `e2e/design-system-coverage.spec.ts`
- **ui-data-display/AC-10** — Examples work at 375/1280 px, touch, light/dark, CSP, reduced motion and axe without
  page overflow; internal scrolling reachable with the keyboard, at 375 px in the example "Compared data" (`cards={false}`). Usage documentation links ACs to substantive tests.
  Test: `e2e/ui-data-display.spec.ts`

**Cards on the phone.** `e2e/ui-data-display.spec.ts`, `e2e/ui-paged-view.spec.ts` and the unit tests also run in an app; `e2e/table-cards-template.spec.ts` only in the template.

- **ui-data-display/AC-11** — Given the DataTable example at 375 px, then each record is a card with the name at the top, "Role: User" below it and "View" at the right of the name, the headings are not visible, and the region does not scroll sideways. Test: `e2e/ui-data-display.spec.ts`
- **ui-data-display/AC-12** — Given the account list, the sessions and the DataTable example at 768 and at 1280 px, then table, rows and cells have the `display` of a table, the headings show, and no name before a value and no control above the table shows. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-13** — Given the account list at 375 px, then each account is a card with its name as title and email address, role, status and last sign-in each with its column name; when a dialog from its menu is cancelled, the focus is on the dots of that card. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-14** — Given the sessions at 375 px, then each is a card with the device as title and both times with their names, and "End" stands beside the title, except on the card of this device. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-15** — Given a wide `DataTable` with `cards={false}` and two row actions at 375 px, with text at 100 % and at 200 %, then it is a table that scrolls inside its region, without controls above it, and the two buttons stand side by side. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-16** — Given a wide `Table` without `cards` at 375 px, then it is a table that scrolls inside its region. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-17** — Given accounts, sessions, files and a harness table with "Sort", "Select", a value of 80 letters without a space, a sentence in a `wrap` cell, a `Checkbox` and an `Image` as values and three row actions, at 320 px with text at 100 % and at 200 %, then nothing sticks out of its card or of the row of controls, neither card nor page scrolls sideways, and at 200 % the actions stand below the values. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-18** — Given a cell whose value is null at 375 px, then the card shows neither its name nor an empty line, and a row without actions keeps the same height of the title row. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-19** — Given the accessibility tree of Chromium at 375 px, then it holds table, row group, rows and cells, a cell of a value is named "Role: User", and no column heading is there while no boxes show. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-20** — Given `Table` and its parts, then each element has its role written out, `TableHead scope="row"` is a `rowheader`, and a `role` of the caller wins. Test: `src/core/web/ui/table.test.tsx`
- **ui-data-display/AC-21** — Given an empty DataTable at 375 px, then one card shows the empty text in normal weight. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-22** — Given `--list-look: cards` (the default) and an app that sets `--card-radius`, `--card-shadow` and `--card-border-width`, then every card follows, also the last; inside a `Card` and inside a dialog each has a 1px border and no shadow. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-23** — Given high contrast mode at 375 px and `--list-look: cards`, then every card has a border of at least 1px (with `lines`: app-thema/AC-111). Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-24** — Given the DataTable example at 375 px, when "Name, descending" is chosen in the select that has it, then the order of the cards turns around and the focus is still on the select; Tab reaches no sort button of a heading. Test: `e2e/ui-data-display.spec.ts`
- **ui-data-display/AC-25** — Given two sortable columns and one that is not, then the select has four options in the order of the columns and passes `{ columnId, direction }` of the chosen one; without a sortable column, without `onSortChange` or with `cards={false}` there is no select. Test: `src/core/web/ui/data-table-cards.test.tsx`
- **ui-data-display/AC-26** — Given `sort` null or an unknown column, then the select shows "Not sorted" as a disabled option; with a known column that option is absent. Test: `src/core/web/ui/data-table-cards.test.tsx`
- **ui-data-display/AC-27** — Given `busy`, then the select is not `disabled`, and a choice calls nothing and leaves the shown value. Test: `src/core/web/ui/data-table-cards.test.tsx`
- **ui-data-display/AC-28** — Given the DataTable example at 375 px, then no tick box shows; when "Select" is pressed, every card and "Select all visible rows" have one and the button with the focus reads "Cancel"; when that is pressed without a tick, the boxes are gone. Test: `e2e/ui-data-display.spec.ts`
- **ui-data-display/AC-29** — Given the PagedView example at 375 px with a row ticked on page 1, when the user goes to page 2, then the boxes still show; when "Cancel" is pressed there, then "0 selected" shows, the boxes are gone and the row on page 1 is not ticked. Test: `e2e/ui-paged-view.spec.ts`
- **ui-data-display/AC-30** — Given a DataTable that starts with a ticked id at 375 px, also one of a row that is not on this page, then the boxes show without pressing "Select", and again after the window went to 1280 px and back. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-31** — Given a DataTable that starts with one ticked id at 375 px, when that box is unticked, then the boxes still show and the focus is on that box; when instead "Clear selection" of `BulkActions` is pressed, then nothing is ticked and the boxes still show. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-32** — Given `busy`, when "Select" or, with a ticked id, "Cancel" is pressed, then it keeps the focus and its text, and `onSelectionChange` is not called. Test: `src/core/web/ui/data-table-cards.test.tsx`
- **ui-data-display/AC-33** — Given the boxes at 375 px, then each can be pressed over at least 44 by 44 px and has the name of `selectionLabel`, whose text is not visible. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-34** — Given twelve cards, ticks, `BulkActions` at the bottom and the bottom menu at 375 by 812 px, when Tab goes through all boxes, then each lies wholly in view, above both bars. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-35** — Given only the keyboard at 375 px, then Tab goes sort, "Cancel", region, select all, and per card box and actions, each with a visible focus. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-36** — Given a table skeleton with six columns at 375 px, then each card has a title and five lines, with `values={4}` four, and with `cards={false}` it is a table. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-37** — Given a caption and "Load more" at 375 px, then the caption stands above the first card, and pressing the button adds cards below the others. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-38** — Given 375 px and media `print`, then the DataTable example is a table with its headings, and "Sort" and "Select" are not displayed. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-39** — Given a file that is deleted from its card at 375 px while others stay, then the focus is on the region "Files" with a visible ring. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-40** — Given the DataTable example with its boxes shown, at 320 and 375 px, light and dark, then `scanAxe` finds nothing. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-41** — Given sorting and ticks without rows, then there is no "Sort", "Select" or "select all"; with a ticked id only "Cancel" is there, and when it is pressed the focus is on the region. Test: `e2e/table-cards-template.spec.ts`
- **ui-data-display/AC-42** — Given a parent that empties `selectedIds` only some time after "Cancel", then the button reads "Cancel" until then and "Select" after it. Test: `src/core/web/ui/data-table-cards.test.tsx`

## Edge cases

| Situation | Behavior | Error code |
| --- | --- | --- |
| Empty data, all tabs disabled | No fictitious choice; empty content or no active panel | n/a |
| Selection from another page | Kept on select-all of visible rows | n/a |
| Unknown controlled id | No automatic choice; the recovery control stays reachable | n/a |
| Active content removed | No hidden focus, recovery to control/container | n/a |
| Image error, src changed | Placeholder, try the new source again without a loop | n/a |
| Clearing the search chip during debounce | Timer stopped; the old term does not return | n/a |
| Swipe on a control/vertical/cancel | Ordinary interaction/scroll, no slide change | n/a |
| Busy/loading | No double sort/select/load action | n/a |
| A computer with a window below 48rem, zoomed in or with very large text | Cards, as the bottom menu there; in an ordinary window nothing changes | n/a |
| A value that is a block (a checkbox, an image), or a component that draws nothing | It stands on the line below its name; the name of the second stands alone, as its cell is not empty: give `null` instead | n/a |
| A table with sorting or ticks while it loads on a phone | Its skeleton has no controls, so the cards move down once by that row. No screen of the kit has one; the limit stands in the docs | n/a |
| A value that breaks over two lines, or an empty one | The card is higher or lower than its skeleton | n/a |
| A raw `Table cards` with a cell in the middle without `label` | It lands at the place of the actions; the docs say to name every value | n/a |
| A cell with a wide part of the app's own that cannot wrap | It sticks out and `checkScreen` reports it; make it wrap or use `cards={false}` | n/a |
| The page is translated by the browser | The names before the values may stay in the language of the app | n/a |

## Also affects

Exact proposed protected source code mandate for `codex/ui-data-display`:

- `src/core/web/ui/data-table.tsx`
- `src/core/web/ui/tabs.tsx`
- `src/core/web/ui/gallery.tsx`
- `src/core/web/ui/list-toolbar.tsx`
- `src/core/web/ui/carousel.tsx` (withdrawn)

Further: app barrel `src/web/ui/index.ts`, examples/targets under `src/web/features/design-system/`, possibly local
SVGs under public/, `docs/ui-data-display.md`, new component tests and `e2e/ui-data-display.spec.ts`.
ListToolbar regressions in a new test file; change or skip no existing tests. No mandate for other core paths,
copy, tokens, fixtures, configuration, dependencies, scripts, generated files or roadmap statuses.
If a shared extension point is missing, report that concretely before a scope change; no detour via app code.

**Cards on the phone** (the limits above are of the first build, not of this part)

- **Code**: `data-table.tsx`, `table.tsx`, `skeleton.tsx`, `styles/index.css`, `copy/ui.en.ts` and `ui.nl.ts`, `account-row.tsx`, `accounts-page.tsx` and `sessions-section.tsx` in `src/core/web`; `src/web/features/files/files-page.tsx` (only `values`).
- **Catalogue**: in `data-display-examples.tsx` a DataTable "Compared data" with `cards={false}`, wider than a phone. A new inner component goes in `example-targets.ts`.
- **Generator**: no change; `cards` and `values` have the right default. **Starter**: `e2e/table-cards-template.spec.ts` and `e2e/fixtures/table-cards-harness.js`, in the shape of `tabs-row-actions-harness.js`, go in the `exclude` of `e2e` in `.kit/starter.json`.
- **Existing tests that change**, because a phone now shows cards:
  - also in an app, replaced by the update: `e2e/ui-data-display.spec.ts` (at 375 px first "Select", sorting through the select, and scrolling and focus on "Compared data"; headings, `aria-sort` and the disabled heading button only at 1280) and `e2e/ui-ux-patterns.spec.ts` (at 375 px first "Select");
  - owned by the app: `e2e/screens.ts`, entry `/account`: `.getByRole('row').filter({ has: page.getByRole('button') })` for `.getByRole('row').nth(2)`, because the row of headings does not count on a phone; only another session has a button, so it still proves the second one;
  - template only: `e2e/loading-and-messages-template.spec.ts` (AC-3 and AC-4: height of the heading only at 1280), `e2e/bottom-menu-template.spec.ts` (AC-55: `.first()` for `.nth(1)`),
    `e2e/fixtures/tabs-row-actions-harness.js` (`wide` gives `cards: false`, as AC-30 at 320 px is about a table that scrolls), `test/ui/fixtures/default-look.txt` (recorded anew; the reviewer reads the diff).
- **Existing tests that stay green unchanged**: every unit test with rows, cells and headings (no CSS there, and "select all" stays one element); browser tests that read rows at 1280 (`account*`, `files`, `own-account-part2`, `mail-outbox`, `rate-limit`, `list-page-sort`, `login-user-switch`);
  `e2e/ui-paged-view.spec.ts` AC-12, which reads the cells by place at 375; `app-theme*`, `owner-look-template`, `design-system*` and `ui-display-basics`, which read a raw `Table` without `cards`; tabs-and-row-actions/AC-32 at 320. `e2e/screens.spec.ts` runs `checkScreen` on the cards, also in an app.
- **Living specs, changed with this one**: [loading-and-messages](loading-and-messages.md) (the table shape, AC-3, AC-4).
- **Docs**: `docs/ui-data-display.md` (cards, `cards`, `label`, `values`, the evidence table, the line on internal scrolling), `docs/offline-and-print.md` (a phone prints the table), `docs/golden-path.md` and `starter/docs/golden-path.md` (`values` with actions or ticks; no sortable column beside the sorting of `ListToolbar`; and: "On a phone a table is cards, with the first column as the title, without its name: put the column that names the record first, also before the date that `pnpm new:resource` makes."),
  the design track (the sentence on scrolling until piece 13b; the choices "Cancel" and `cards={false}`).
- **Bundle**: `DataTable` and `Table` are in no start bundle; only the five texts in two languages are (179.10 of 180 kB before). The PR names the new figures. Above a limit: first shorten within this design, else stop and ask the owner; the builder raises none.
- **Changelog** `docs/template-changelog.d/claude-table-cards.md`, kind `changed`, with under "When updating":
  - every `DataTable` is a list of cards on a phone: look at each, put the column that names the record first, and give `cards={false}` where people compare columns;
  - your own `e2e/screens.ts`, entry `/account`: the change above; otherwise `checkScreen` says that what the screen must show is gone;
  - `<Skeleton shape="table">` is cards too: give `values` when the table has actions or ticks (your `files-page.tsx`: `values={columns.length - 1}`), and `cards={false}` before a raw `Table` or a `DataTable` that stays a table;
  - an own browser test below 768 px, and every entry of your `e2e/screens.ts`, must change when it reads headings or `aria-sort`, ticks without pressing "Select", finds or counts rows with the row of headings (`.nth(1)`, `toHaveCount(n + 1)`: use the text of the row), or finds a value by the name of its cell (`{ name: 'User', exact: true }` is now "Role: User": use its text); an own unit test finds one more select ("Sort") with a sortable column and one more button ("Select", or "Cancel" with ticks);
  - `Table` and its parts write out their role: a `Table` you gave another role, such as `grid`, needs the matching role on its rows and cells;
  - your own `Table` stays as it is; `cards` on it and `label` on its cells turn it into cards.
- **Checks**: `check:catalog`, `ui:check`, `ratchet`, lint rail `classes-kit`, the word lists. No migration, policy or permission check.

## Out of scope

Carousel (and with it AC-7) was taken out of this tranche on 2026-10-15 at the owner's request, see `docs/ui-data-display.md`;
AC-7 is withdrawn by [ADR 0114](../adr/0114-carousel-uit-ui-data-display.md).
Server query management, page numbers, virtualization, column resize/reorder, bulk mutations, rebuilding the account page, upload,
external media, zoom/lightbox navigation, autoplay/animation, vertical tabs, router integration, new themes/API/DB.
No other roadmap item is completed or checked off with this delimited UI tranche; its own line (#156) follows from the
AC coverage (ADR 0104).

Of the cards: swiping a card, a whole card as one button, folding values away, choosing per column what a card shows or in which order, a skeleton with controls or for the sessions, another width for the change, and the catalogue's own two reference tables.

## Test plan

- New component tests per AC: generic types, controlled/default, sort/select/loadMore, id errors, focus/hidden content,
  Tabs keyboard, gallery error/src change/preview, toolbar compatibility/chips/debounce and carousel edges/swipes.
- New real-stack e2e 375/1280: filters/sort/select/load more, Tabs keyboard, preview/Escape, carousel touch with
  interactive content, axe light/dark, CSP, reduced motion, page overflow. The existing index check stays active.
- Existing Toolbar/Table/Dialog tests unchanged and green. Format/lint/typecheck/ratchet with the docs check/check:catalogus and
  Also test an empty select-all, ids such as “__proto__”/“constructor” and filter id clashes, removed/disabled tab focus,
  a preview without caption/alt, a tall preview on mobile and focus recovery after a swipe out of interactive slide content.
  Other gate:fast checks; full gate:slow including ui:check/snapshot and mandatory CI on the right SHA.
- Spec status only via the evidence-bound helper after completion, not as substantive self-approval.
- Cards: unit tests first, then `table.tsx` with the utility, then the controls, then the browser tests. Text at 200 % through `Page.setFontSizes`; AC-19 through `Accessibility.getFullAXTree`, because `getByRole` computes roles itself and would pass without them. AC-12 and AC-16 can pass before the build: they hold what must not change.
- By hand, by the owner or the main session, reported in the PR: a real iPhone with VoiceOver (is a card read as name, then "Role: User"; does "Select" say that it became "Cancel") and a real Android phone; not done before the PR is ready: the PR says so at the top. The PR also tells the owner that "Cancel" clears the ticks of all pages, and that every `DataTable` of an app becomes cards by default.

## Open questions

n/a — no open questions; the choices are under Reuse and UX, the Carousel choice under Out of scope.
