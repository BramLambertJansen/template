---
status: approved
namespace: ui-data-display
---

# DataTable, Tabs, Gallery, filter bar and Carousel

## Goal

The owner asked to take up all five UI extensions. This proposal makes the build concrete on branch
`codex/ui-data-display`, as a follow-up to [UI collections](ui-collections.md). No build rights before owner review and merge
of the spec and the exact mandate to main (ADR 0046). Order: DataTable, Tabs, Gallery, ListToolbar, Carousel, joint catalogue.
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

n/a — presentation components without a resource, route or form path of account management from `docs/gouden-pad.md`;
the basis is the existing kit under Reuse and UX.

## Reuse and UX

Existing Table primitives, Button, Checkbox, Combobox, Select, Input, Field, EmptyState, Dialog, ListToolbar and tokens
stay the basis. No new dependency, inline styles or tokens. Feature examples import exclusively the app barrel.
The filter bar becomes a compatible extension of ListToolbar, not a second FilterBar.

### DataTable

- Generic DataTable<Row>: readonly rows, getRowId, columns, mandatory label, optional caption/emptyContent/busy.
  Columns: unique non-empty id, string header, cell(row): ReactNode, optional sortable. Duplicate/empty row/column ids assert.
- Native existing Table/Header/Body/Row/Head/Cell; no grid keyboard engine. A named scroll region keeps wide content inside.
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

Sections: “DataTable”, “Tabs”, “Gallery”, “ListToolbar”, “Carousel”. Text proposal: “Voorbeeldgegevens”, “Naam”, “Rol”,
“Status”, “Acties”, “Bekijken”, “Selecteer alle zichtbare rijen”, “Selecteer Anna de Vries”, “Meer laden”, “Bezig met laden…”,
“Geen resultaten.”, “Zoeken”, “Sorteren”, “Alle rollen”, “Gebruiker”, “Beheerder”, “Overzicht”, “Details”, “Uitgeschakeld”,
“Afbeelding niet beschikbaar.”, “Afbeelding bekijken”, “Sluiten”, “Vorige dia”, “Volgende dia”, “Actieve filters”,
“Verwijder”, “carrousel”, “dia”, “van”. Rows Anna de Vries/Bert Jansen; captions “Landschap”, “Architectuur”, “Detail”.
Core receives texts as props or uses the operating labels above; change no existing copy file.

Examples show DataTable basic/sort/select/actions/empty/busy/load more, Tabs default/controlled/disabled with preserved
input, Gallery empty/error/long caption/preview, Toolbar old Select mode plus Combobox/chips and a combination example,
Carousel empty/one/several with interactive content. Catalogue instructions describe this operation briefly in Dutch.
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
  page overflow; internal scrolling reachable. Usage documentation links ACs to substantive tests.
  Test: `e2e/ui-data-display.spec.ts`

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

## Out of scope

Carousel (and with it AC-7) was taken out of this tranche on 2026-10-15 at the owner's request, see `docs/ui-data-display.md`;
AC-7 is withdrawn by [ADR 0114](../adr/0114-carousel-uit-ui-data-display.md).
Server query management, page numbers, virtualization, column resize/reorder, bulk mutations, rebuilding the account page, upload,
external media, zoom/lightbox navigation, autoplay/animation, vertical tabs, router integration, new themes/API/DB.
No other roadmap item is completed or checked off with this delimited UI tranche; its own line (#156) follows from the
AC coverage (ADR 0104).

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

## Open questions

n/a — no open questions; the choices are under Reuse and UX, the Carousel choice under Out of scope.
