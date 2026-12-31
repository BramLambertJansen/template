---
kind: added
---

- Page numbers under a table or blocks (spec `docs/template/specs/page-buttons.md`): `PagedView`
  (`src/core/web/ui/paged-view.tsx`) around the content, `useTablePage` (`src/core/web/lib/table-page.ts`) for the
  query, and `setPage` in `useListSearch`, which now drops a numeric `page` when the search, a filter or the sort order
  changes. The default look gets the component `paged-view.tsx`, with the values of the button recipe.
- `pnpm new:resource` makes a table with page numbers: the contract, the screen, the query, the comment in the handler,
  the spec skeleton and an index on `(owner_id, created_at desc, id desc)` in the migration.

### When updating

- Nothing has to change. Resources generated earlier keep their contract, route, screen and index and stay green:
  `loadMore`, `uniqueById`, `defineListSearch` and the cursor check of the security suite stay. To change one over:
  contract, route, query, screen, and an index in a new migration with `concurrently`.
