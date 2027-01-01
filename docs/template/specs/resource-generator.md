---
status: approved
namespace: resource-generator
---

# Resource generator: UUID id, anchor per list, one list pattern

Work package WP7 from the review of 1 December 2026, findings
`generator-id-geen-uuid`, `generator-anker-laatste-lijst`, `kopieer-vorm-alleen-accounts`, `two-list-table-patterns` and the
template part of `infinite-list-error-wipes-table`. On 1 December 2026 the owner left decision B6 (DataTable as the default list) to
the main session ("doe wat het beste is voor de template, stabiliteit eerst"); the merge of this PR is the decision.

## Goal

Every new resource inherits what `pnpm new:resource` creates. Therefore the output validates `:id` as a UUID, the generator always puts
the menu item and the texts in the right list, the templates point to the example for updating and deleting an own row, and
the generated list has one pattern that survives a failed "Meer laden".

Changed by [page-buttons](page-buttons.md), design 5: the generated list is a table with page numbers (`PagedView` around
`DataTable`), no longer `loadMore` with `refresh`. What this spec says about the generated list and its texts, outside
AC-5, is the earlier form, which resources generated then keep.

## Roles and who sees what

No new role or permission. The generator still creates `<naam>:read` and `<naam>:write` for the roles from `--rollen`
(`permissionAndApp` in `scripts/kit/new-resource.mjs`). Only the main session runs the generator (`docs/golden-path.md:20-21`).

Risk work (R-WORK-04, spec review): the diff fixes the validation of path parameters before the database in every generated resource.
The separate tester therefore writes the tests first. It is not critical work: the owner merges, because `docs/template/**` and `src/core/**`
are protected.

## Data changes (with grants)

n/a — no table or migration.

## Routes and error codes

No new route in the template. The contract that the generator creates does change (`scripts/kit/templates/contract.ts.tmpl`):

| Method | Path | Permission | Error codes |
|---|---|---|---|
| PATCH | /api/<naam>/:id | <naam>:write | UNAUTHENTICATED, FORBIDDEN, MFA_REQUIRED, VALIDATION, NOT_FOUND |
| DELETE | /api/<naam>/:id | <naam>:write | UNAUTHENTICATED, FORBIDDEN, MFA_REQUIRED, VALIDATION, NOT_FOUND |

Path parameter `:id`: form UUID (the column is `id uuid`, `scripts/kit/templates/migration.sql.tmpl`). Contract schema:
`z.uuid().pipe(<Naam>Id)`. `z.uuid()` checks the form; the pipe to the branded id from `src/shared/ids.ts` keeps the type
`<Naam>Id` in the handler. The schema is in the contract once, as `<nameCamel>IdParam`, and the input of PATCH and DELETE uses it.
An invalid form gives `VALIDATION` before the handler, so before the database. Now `abc` reaches Postgres. Postgres then answers with
22P02, and `translateDatabaseError` does not translate that code (`src/core/api/errors.ts:76-81`), so the client gets a 500. `brandedId` from `src/core/shared/ids.ts` checks only the length and stays
unchanged. The item and the output of POST keep `<Naam>Id`: they come from the database, not from the client.

## Integration

n/a — no external service.

## Copy the shape of

- `src/web/features/files/files-page.tsx` — `DataTable` inside `AsyncView` (when this was built with `loadMore`, the list
  pattern that the template then adopted; since [page-buttons](page-buttons.md) both have page numbers)
- `src/api/routes/files.ts` — delete an own row under RLS with `.returning()`, 0 rows is `NOT_FOUND` (the pointer the templates get)
- `src/shared/contracts/files.ts` — `id: z.uuid()` for a UUID path parameter. The template deliberately adds `.pipe(<Naam>Id)` to it,
  so that the type keeps the brand. A "Load more" list passes its rows through `uniqueById`,
  because `DataTable` throws an error on duplicate ids (`src/core/web/ui/data-table.tsx:114`).

## Reuse and UX

- Existing components: `AsyncView` (with the existing option `refresh`), `DataTable` with `loadMore`, `ListToolbar`, `PageHeader`,
  `Text`. No new component; `src/core` does not change.
- States per screen (generated list):
  - loading: the rows of a table as a `Skeleton`, with the text from AsyncView for a screen reader (spec [loading-and-messages](loading-and-messages.md));
  - empty: `empty` or `emptyFiltered`;
  - error on the first page: the error view of AsyncView;
  - loading more: the DataTable button shows `loadingMore` and has `aria-busy`;
  - stale: a server error (5xx) or a network error (no `ApiError`) on "Meer laden" or on a repeated fetch keeps the
    loaded rows, with the
    notice `stale` and "Opnieuw proberen" (AsyncView `refresh`, `src/core/web/ui/async-view.tsx:36-66`);
  - during a fetch `refreshing` is in a `role="status"` (from AsyncView). On a search change `loading` is also
    in the page's existing `aria-live` line; the button itself only changes its label (`loadingMore`). We deliberately accept two
    announcements on a search change: bundling them belongs to AsyncView (WP14), not to the template.
- All visible text verbatim, in the copy block that the generator creates (the app replaces them with those from the spec):
  - `loadingMore`: "Meer laden…"
  - `refreshing`: "Lijst bijwerken…"
  - `stale`: "De lijst is mogelijk niet bijgewerkt."
  - the existing texts stay: `more`: "Meer laden", `loading`: "Bezig met laden…", `created`: "Aangemaakt".
- Focus order and keyboard: search field, sort, table, "Meer laden". On an error on "Meer laden" the table and
  the button stay.

## Acceptance criteria

- **resource-generator/AC-1** — Given `pnpm new:resource notities`, when the generated `notitiesUpdateInput` and the input of
  `notitiesDeleteContract` parse `{ id: 'abc' }` or `{ id: '..%2F..%2Fx' }`, then the parse fails. A valid UUID
  (`'3f2c1a9e-8b7d-4c6e-9f1a-2b3c4d5e6f70'`) succeeds for both. Test: `test/rails/new-resource-id.test.ts`
- **resource-generator/AC-2** — Given a `src/web/lib/nav.ts` with a second exported list after `navItems` (`export const
  portalItems = [ … ];`, as the golden path prescribes for a second shell), when the generator makes the plan, then the
  resource's menu item is in `navItems`, and `portalItems` is literally unchanged. Test: `test/rails/new-resource-anchor.test.ts`
- **resource-generator/AC-3** — Given a `src/web/copy/ui.ts` with, after the object `copy`, another top-level object that ends
  with `\n} as const;`, when the generator makes the plan, then the resource's text block is in `copy`, and the other object is
  literally unchanged. Test: `test/rails/new-resource-anchor.test.ts`
- **resource-generator/AC-4** — Given a `nav.ts` without `export const navItems` or a `ui.ts` without `export const copy = {`,
  when the generator makes the plan, then it throws `NewResourceError` with the path and the declaration it looked for in the message, and
  it writes nothing. Test: `test/rails/new-resource-anchor.test.ts`
- **resource-generator/AC-5** — Given `pnpm new:resource notities`, then the page renders the list with `PagedView` around
  `DataTable`: `rows` is `data.items` and `busy` is `query.isPlaceholderData`. It has no `loadMore`, `uniqueById`, own
  status line or `refresh`, imports no `Table`, `TableRow` or `Button`, and the copy block has no texts for loading more
  or refreshing. Test: `test/rails/new-resource-list-form.test.ts`
- **resource-generator/AC-6** — Given `AsyncView` with `refresh` and a `useInfiniteQuery` whose first page is loaded,
  when `fetchNextPage` fails with HTTP 500, then the rows of the first page are still there and a `role="alert"` shows the notice
  `stale` with "Opnieuw proberen". This is a protection test of existing behavior that the template now relies on.
  Test: `src/core/web/ui/async-view-load-more.test.tsx`
- **resource-generator/AC-7** — Given `pnpm new:resource notities` without a spec, then the spec skeleton names under "Kopieer de vorm
  van" `src/api/routes/files.ts` with `.returning()` and `NOT_FOUND`, and under "Hergebruik en UX" `DataTable`. Under "Routes en
  foutcodes" it says that the contract checks the UUID form, and no longer that only the length is checked. With an
  approved spec the generated route names `src/api/routes/files.ts` above the update and delete route.
  Test: `test/rails/new-resource-list-form.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| `PATCH /api/<naam>/abc` on a generated, built route | the contract refuses before the handler | `VALIDATION` |
| Uppercase UUID | `z.uuid()` accepts it; so does Postgres | — |
| Error on "Meer laden" with 4xx (e.g. 429) | AsyncView keeps the loaded rows and shows the error with "Opnieuw proberen", which fetches only that page (spec web-kit-correctheid) | — |
| `nav.ts` with several lists before `navItems` | the anchor searches only from `export const navItems`: no effect | — |

## Also affects

- `pnpm check:new-resource` (CI) creates a resource from the new templates and proves that the output passes `gate:fast`
  (`scripts/kit/check-new-resource.mjs`).
- `docs/golden-path.md`:
  - step 9 gets the sentence about the list pattern;
  - the generator part names `src/api/routes/files.ts` for the shape of a route and for an own row;
  - the sentence that `brandedId` checks only the length stays: it is about core.
- Existing tests stay unchanged. `test/rails/new-resource-list.test.ts` reads the copy block and the page (`uniqueById`), and
  both still hold. No migration, permission or security declaration: `check:migrations`, `test/security/resources.ts` and the
  permission tests are not affected.

## Out of scope

- AsyncView itself (`isFetchNextPageError`, retry with `fetchNextPage` next to the button, 4xx on the next page): WP14, core.
- Rebuilding `src/core/web/account/accounts/accounts-page.tsx` to DataTable: it stays a working example with selection. The golden path
  points to DataTable for a new list.
- TextLink (the second half of B6), and `busy` or native `disabled` on the DataTable button "Meer laden"
  (`src/core/web/ui/data-table.tsx:167`, finding `busy-pattern-inconsistent`): WP15.

## Test plan

- Rail tests (unit), which the tester writes first:
  - `test/rails/new-resource-id.test.ts` really loads the generated contract, as `test/rails/new-resource-list.test.ts` does (AC-1);
  - `test/rails/new-resource-anchor.test.ts` with its own fixtures for `nav.ts` and `ui.ts` (AC-2 to AC-4);
  - `test/rails/new-resource-list-form.test.ts` on the generated text (AC-5, AC-7).
- Component test `src/core/web/ui/async-view-load-more.test.tsx` in the project `web` (AC-6).
- `pnpm check:new-resource` in CI: the output compiles, lints and passes unit.

## Open questions

- **OV-1 ✅ decided** — B6: does DataTable with `loadMore` become the default list pattern? The owner left the choice to the main session,
  with stability first. Decision: yes. One pattern with the kit's safeguards (unique ids, colspan, busy), and a fix in the kit then
  applies to every list.
