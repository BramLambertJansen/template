---
kind: changed
---

- The name of the app is a link to the start screen in every menu: the side column, its narrow bar (now also with the
  name), the top bar and the menu sheet. Another address: the optional prop `homeHref` of `SidebarShell` and
  `TopbarShell` (spec `schillen`, `src/core/web/ui/shell-menu.tsx`). New text `homeLink`.
- `ListToolbar` aligns its parts at the top from `md`, so a hint or error below the search field no longer moves the
  filters and "Clear filters". New optional prop `searchError` (`src/core/web/ui/list-toolbar.tsx`).
- The options of `RadioGroup` follow each other without a gap (`src/core/web/ui/radio-group.tsx`).

### When updating

- The name of the app stands more than once in the page and is a link: an own test that looks it up by its text, or
  counts the links in the menu sheet, may need a change (look inside the `nav` of the sheet for the menu items; a menu
  item looked up by name may need `exact: true`).
- The narrow bar of `SidebarShell` keeps room for the name: with wide actions of your own (`topbarActions`) it can take
  two rows on a small phone.
- A language set of the app that replaces the core texts as a whole needs `homeLink`.
- A start screen at another address than `/`: pass `homeHref` to the shell in your `AppLayout`.
