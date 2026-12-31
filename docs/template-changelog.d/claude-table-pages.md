---
kind: added
---

- A table by page number with a total (spec `docs/template/specs/table-pages.md`): `defineTableSearch` and
  `tablePageSchema` (`src/core/shared/table-search.ts`) for the contract, `tablePage`
  (`src/core/api/db/table-page.ts`) for the handler, counted to at most 10,000 rows. The security suite checks such a
  route. R-CODE-09 now asks page numbers for a table or data gallery; a list with "Load more" keeps the cursor.

### When updating

- The security suite (`pnpm test:db`) turns red on a "Load more" list whose answer holds a field beside `items` and
  `nextCursor`, and on a paged list with a `total` of the app's own, on any route. Make it a table with
  `defineTableSearch` and `tablePage`, or remove the field. It also refuses a `GET` with a `page`, `cursor` or `limit`
  whose answer is a union, a nullable or a transformed object, or an object that lets unknown fields through: answer
  with a plain object.
- `MAX_TABLE_ROWS` is now a limit of the kit: an app with that name in its own `limits.ts` turns red. Rename it.
