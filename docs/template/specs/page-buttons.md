---
status: approved
namespace: page-buttons
---

# Page through a table and a data gallery

## Goal

Under a table, or under the same data as blocks (a data gallery), a user sees how much there is and goes to another page. The account list, the file list and what `pnpm new:resource` makes use it. Piece 10 of [the design track](../../plans/backlog/design-track.md), on top of [table-pages](table-pages.md) (contract and helper).

Route: **ultra** (it changes how account and file rows are fetched and counted). Three PRs, stacked in this order, each complete by itself; the owner merges each:

| PR | Holds | Design | Criteria |
|---|---|---|---|
| 1 | the page buttons, and new tables from the generator | 1 to 5 | AC-1 to AC-21, AC-40 to AC-45 |
| 2 | the account list, API and page | 6 | AC-22 to AC-33, AC-46 to AC-48 |
| 3 | the file list, API and page | 7 | AC-34 to AC-39, AC-49, AC-50 |

## Roles and who sees what

| Who | What |
|---|---|
| Admin with MFA | the accounts per page, and how many match the search and filters |
| User with `files:read` | the own files that are ready, per page, and how many there are |
| User of a generated table | the own rows, as `table-pages` lays down |
| Developer or agent in an app | `PagedView` around a table or blocks, `useTablePage` in the query, and `useListSearch` |

No new role or permission. An address with a page gives nobody more than their own rights allow. The total on the account list is new, but the same admin can already page through all accounts.

## Data changes (with grants)

No migration in any of the three PRs, no grant, no lock, no change to existing rows. Per sort order:

| List | Sort orders | Index | Verdict |
|---|---|---|---|
| Files | newest | `files_owner_created_idx (owner_id, created_at desc, id desc)`, exists (`db/migrations/20261127120000_files.sql:30`) | is exactly this order |
| Accounts | newest, oldest, name A–Z, name Z–A | none | none added, see below |
| A new resource | newest, oldest | `(owner_id, created_at desc, id desc)`, in the migration that creates the table | one index serves both: `oldest` reads it backwards |

- **Accounts.** The list reads the view `app.accounts`, a join with a `security_barrier`, so an index on `better_auth."user"` does not simply give its order. Today every page already sorts all matching accounts; the total adds one count. Decision OV-4 of [lijstpagina](lijstpagina.md) stands: no index until a list is shown to be slow. PR 2 measures it with 10,000 accounts (Test plan). A later index there would go in its own migration with `create index concurrently`, because a plain `create index` stops every write to the account table, sign-in included, until it is built.
- **Generated migration.** `__table___owner_created_idx` replaces `__table___owner_id_idx`; `owner_id` stays first, which the policies, the cascade and `db/tests/invariants.sql:134` need. The table is new and empty, so nothing is locked. The longest allowed name (40) gives 58 characters, below the 63 of PostgreSQL. A comment in the template asks for one index per sort order that the spec adds.

## Routes and error codes

| PR | Method | Path | Permission | Error codes |
|---|---|---|---|---|
| 2 | GET | `/api/accounts?q=&role=&status=&sort=&page=&limit=` → `{ items, page, pageSize, total: { count, more } }` | `accounts:read` | `VALIDATION`, `FORBIDDEN`, `MFA_REQUIRED` |
| 3 | GET | `/api/files?q=&sort=&page=&limit=` → the same shape | `files:read` | `VALIDATION`, `STORAGE_UNAVAILABLE`, `RATE_LIMITED` |
| 1 | GET | `/api/<resource>?q=&sort=&page=&limit=` in the generated contract | `<resource>:read` | as today |

- `cursor` leaves the first two routes, so it is an unknown field: `VALIDATION`. `nextCursor` leaves the answer. No alias.
- `page` and `limit` are checked as `table-pages` says. The fields of an item, the filters, the sort orders and the rate limit stay as they are.
- No path parameter and no new error code. The error order stays: session, rate limit, contract, role, permission, MFA, handler.
- Only reading, so no `ctx.audit`.

## Integration

n/a — no external service.

## Copy the shape of

- `src/core/web/ui/nav-link.tsx` — a real link inside the kit that follows the router, with `followInternalLink`
- `src/core/web/ui/async-view.tsx` — a view around content that a screen hands in as children
- `src/core/web/lib/list-search.ts` — every change of the address in one place
- `src/core/api/db/table-page.ts` — the helper that both routes call
- `test/data-path/table-page.int.test.ts` — counting the rows that a query reads
- `e2e/list-page-sort.spec.ts` — a browser test with more accounts than fit on one page

## Design

### 1. `PagedView` (PR 1)

New file `src/core/web/ui/paged-view.tsx`, exported by `src/web/ui/kit.ts`.

```tsx
interface PagedViewProps {
  readonly label: string; // what is paged, as the table is called
  readonly result: Pick<TableAnswer, 'page' | 'pageSize' | 'total'>; // the answer of the API
  readonly busy: boolean; // the rows still belong to the previous address: query.isPlaceholderData
  readonly children: ReactNode; // the table or the blocks
}
```

`TableAnswer` is the output type of `tablePageSchema`, exported from `src/core/shared/table-search.ts`. A screen writes:

```tsx
<AsyncView query={query} isEmpty={(data) => data.items.length === 0} emptyText={…}>
  {(data) => (
    <PagedView label={title} result={data} busy={query.isPlaceholderData}>
      <DataTable … />
    </PagedView>
  )}
</AsyncView>
```

**What it shows**, below the children:

- Left the range, a `role="status"` with `tabIndex={-1}`, so that it can take the focus: "1 to 25 of 180". It comes from `page`, `pageSize` and `total` of the answer. With `total.more` it ends in "more than 10,000". With `busy` it says "Loading…", so that the new range is always read out, also when it is the same text. Without any row it is empty.
- Right a `nav` with a list: previous, the numbers, next. Its name is "Pages of {label}". With one page there is no `nav`.
- The numbers: the first and the last page, the current one and its neighbours, in order and each once. Where numbers are missing in between stands one "…", hidden from screen readers. The last page follows from `total.count`, so at most page 10,000 / `pageSize`.
- Under `sm` the `nav` takes the full width below the range: previous, "Page 2 of 12", next. The numbers are not displayed there. Only classes decide, so the page and the address are the same on every width.

**Links that look like buttons.** Previous, next and each number is an `<a href>` inside `Button asChild`, so shape, focus ring, 44 px and disabled look come from the recipe:

| Part | `Button` | Name |
|---|---|---|
| number | `variant="ghost" size="icon"` | "Page 3" |
| current number | `variant="primary" size="icon"`, `aria-current="page"` | "Page 3" |
| previous, next | `variant="outline" size="icon"`, chevron icon | "Previous page", "Next page" |

- The `href` is the present address with only `page` changed (`router.buildLocation`). A plain click goes through `followInternalLink` to `setPage`; with a modifier or the middle button the browser opens the link itself.
- Previous on the first page and next on the last are `disabled` on `Button asChild`: the link stays in place with `aria-disabled`, keeps the focus, and refuses click, middle click and Enter (`src/core/web/ui/button.tsx`). Its `href` is that of the current page.
- The buttons follow the answer, not the address, so while a page loads they agree with the rows. A second click on next then asks the same page again.

**After choosing a page** the top of the children scrolls to the top of the window (`scrollIntoView`, block `start`, without animation), clear of a fixed top bar through the existing `scroll-padding-top`. The focus stays on the chosen button.

**A focused button that disappears.** Whenever the button with the focus is taken away, the focus goes to the range (not when only the width hides it, see "Edge cases"). That holds for the answer after choosing (the page no longer exists, or one page is left) and just as well for a later refetch with fewer pages. A focus that the user put elsewhere stays there. The numbers have their page as key, so a number that remains keeps its element and the focus.

**A page that no longer exists.** When `busy` is false and the `page` in the address is not that of the answer, the address gets the page of the answer, in place of the present history entry and without scrolling. That also cleans `?page=abc`. `useTablePage` (design 3) makes sure that the new address shows the same answer at once and asks nothing.

The links read `useRouter`, and so does the correction of the address, but the latter does nothing when there is no router. So a screen test with one page needs no router. The correction waits until the router is at rest, so that the address and `busy` belong to the same navigation.

### 2. The address: `useListSearch` (PR 1)

`src/core/web/lib/list-search.ts` gets:

- `setPage(page, { replace })`: sets `page`, leaves it out for page 1, keeps everything else, does not scroll. Choosing is a new history entry (`replace: false`), so Back gives the previous page.
- `withPage(params, page)`, exported: the same change without navigating, for the `href`.
- `setQuery`, `setFilter` and `setSort` drop `page` when it is a number, `clear` drops it as it does all but `sort`. A text under `page` is a filter of that name on a "Load more" list (`table-pages/AC-4`) and stays.

### 3. The query: `useTablePage` (PR 1)

An answer can hold another page than was asked. Without care the query cache keeps it under the key of the page that was asked, and keeps an older answer under the key of the page that came. New file `src/core/web/lib/table-page.ts`, used by the accounts, the files and every generated list:

```ts
export function useTablePage<Search extends { readonly page?: number | undefined }, Answer extends TableAnswer>(options: {
  readonly search: Search;
  readonly queryKey: (search: Search) => QueryKey;
  readonly fetchPage: (search: Search) => Promise<Answer>;
}): UseQueryOptions<Answer>;

// queries.ts
export function useAccounts(search: AccountsSearch) {
  return useQuery(
    useTablePage({ search, queryKey: accountKeys.list, fetchPage: (asked) => api.call('GET /accounts', asked) }),
  );
}
```

It gives the options of the query, with `placeholderData: keepPreviousData`. `useQuery` stays in `queries.ts` (R-WEB-02). It does three things:

1. **An answer with another page is also stored under the key of that page**, before the query itself gets it. That key is the same search with the other `page`, left out for page 1. So the corrected address finds this very answer, fresh: no request, no older total, and the same rows, so a menu button keeps the focus.
2. **An answer with another page leaves the cache when its key is left** (another page, search, filter or sort order, or the screen closes). It is removed, not only marked old: choosing that page again then has nothing cached, and goes the normal way of a page that was never opened, with "Loading…", and with the error view when it fails. "Left" means that the hash of the key changed or the screen closed: `queryKey(search)` is a new array on every render, and a cleanup on that would remove the answer in use and ask it again without end.
3. **A request for a page the user has left is dropped.** The query function reads the `signal` of TanStack Query, which makes the library cancel it when nobody looks at that key any more, and it stores nothing once the signal is aborted. So a late answer cannot bring back what 1 and 2 cleared up. In development StrictMode mounts twice, so there each first load asks twice; a build does not.

An answer with the page that was asked is cached as always (`staleTime` 30 s, `src/core/web/lib/query.ts`). `busy` stays `query.isPlaceholderData`, so a screen has no second condition to remember.

### 4. Texts (PR 1)

In `src/core/web/copy/ui.en.ts` and `ui.nl.ts`. Numbers go through `useFormat().number`, so 10,000 is "10.000" in Dutch.

| Key | English | Dutch |
|---|---|---|
| `pageRange(from, to, total)` | "1 to 25 of 180" | "1 tot 25 van 180" |
| `moreThan(count)` | "more than 10,000" | "meer dan 10.000" |
| `pagesOf(label)` | "Pages of Accounts" | "Pagina’s van Accounts" |
| `page(number)` | "Page 3" | "Pagina 3" |
| `pageOf(page, pages)` | "Page 2 of 12" | "Pagina 2 van 12" |
| `previousPage` | "Previous page" | "Vorige pagina" |
| `nextPage` | "Next page" | "Volgende pagina" |

The existing `loading` is used for "Loading…".

### 5. Ticked rows, export, catalogue and generator (PR 1)

**Ticked rows.** Nothing to build. `DataTable` leaves ids of other pages alone (`selectVisible`), "select all" touches only the visible rows, and `BulkActions` gets its count from the screen. The screen holds the ids above `PagedView`.

**Export.** Nothing to build. `ExportCsvButton` writes exactly the `rows` it gets and has `label`. A screen with pages gives `data.items` and the label "Export this page"; `docs/ui-data-display.md` says so.

**Catalogue.** New `src/web/features/design-system/paged-view-example.tsx`, section "PagedView" in the tab Data display: 30 local rows, 4 per page, the page in the address, a switch between table and blocks (`Card` in a grid), ticking with `BulkActions`, and the export button. The example "DataTable" keeps "Load more" and all its tests; its description gets the sentence "A table with pages uses PagedView." The example "Failed next page" stays. The route `src/web/routes/_app/design-system.tsx` gets `page` in its own `validateSearch` (`z.number().optional().catch(undefined)`); the example cleans it again with its own search. Another tab goes through `setFilter` and the search of the component list through `setQuery`, so both drop `page`.

**Generator** (`scripts/kit/templates/`):

| Template | Becomes |
|---|---|
| `contract.ts.tmpl` | `defineTableSearch` with `sorts`, `filters`, `pageSize`, and `tablePageSchema(item)`; no `cursorKeys` |
| `queries.ts.tmpl` | `useQuery` with `useTablePage`, and the whole search in the key and in the call |
| `page.tsx.tmpl` | `AsyncView`, `PagedView`, `DataTable`; no `loadMore`, `uniqueById`, own status line or `refresh` (without it `AsyncView` already keeps the rows and shows a notice when a refresh fails) |
| `copy.en.ts.tmpl`, `copy.nl.ts.tmpl` | without `more`, `loadingMore`, `loading`, `refreshing`, `stale`, `shown` |
| `route.ts.tmpl` | still 501; the comment describes `tablePage` with one `where`, `orderBy` per sort order, `key`, `item`, and `containsPattern` for `q`; it keeps the words `input.limit` (`suitecontract/AC-3`): the number of rows per page, which `tablePage` applies |
| `migration.sql.tmpl` | the index of "Data changes" |
| `spec.md.tmpl` | table instead of cursor: `?q=&sort=&page=`, page numbers, an index per sort order, `PagedView`; the sentence on `%`, `_` and `\` stays |

**The example that the generator points to.** Today `spec.md.tmpl`, its starter copy and the comment in `page.tsx.tmpl` name `src/web/features/files/files-page.tsx`, which has "Load more" until PR 3, and in an app from before PR 3 for good, because that file belongs to the app. So:

| PR | They name |
|---|---|
| 1 | `src/web/features/design-system/paged-view-example.tsx`, for `PagedView` around `DataTable` |
| 2 | the same; the comment in `page.tsx.tmpl` also names `src/core/web/account/accounts/accounts-page.tsx`, for `PagedView` inside `AsyncView` |
| 3 | the same: both files come with the kit, so they are right in every app |

The spec skeletons and both golden paths (`docs/golden-path.md`, `starter/docs/golden-path.md`) name only the example of the catalogue where they show a table: they never point to the accounts screen (`account-module/AC-102`), and the skeleton names only paths of the golden path. In PR 1 they call the file list an example of "Load more"; in PR 3 that remark goes.

`starter/scripts/kit/templates/spec.md.tmpl` changes along. `web-route.tsx.tmpl` and `scripts/kit/new-resource.mjs` do not change, except the comment at the generated limit if it names a cursor.

### 6. The account list (PR 2)

- **Contract** (`src/core/shared/account/contracts.ts`): `accountsSearch` from `defineTableSearch` with the same sorts and filters and `pageSize: ACCOUNTS_PAGE_SIZE`; `accountsListContract` answers `tablePageSchema(accountItem)`.
- **Route** (`src/core/api/account/accounts.ts`): `listAccounts` returns `tablePage(tx, …)` unchanged, with `from: appAccounts`, `key: appAccounts.id`, the present conditions as `where`, and `orderBy` `newest`/`oldest` on `created_at` and `name-asc`/`name-desc` on `lower(name)`. `item` parses the row and gives the item. Computed columns get `.as(…)`.
- **Query** `useAccounts(search)`: `useQuery` with `useTablePage`, key `accountKeys.list(search)` with the page in it. Every mutation keeps invalidating `accountKeys.all`; the visible page is fetched again, the others when they are opened.
- **Page** (`accounts-page.tsx`): `PagedView` around the present `AccountsTable`; the status line above the table and "Load more" go. `accounts.more`, `accounts.shown` and `accounts.loading` leave the account texts, because nothing uses them any more.
- `isEmpty` and the focus read `data.items` only, so an app's own test that answers `{ items: [] }` for every address stays green.

**The row behind a dialog**, when the page is fetched again:

| Action | The page | The focus |
|---|---|---|
| Block, deactivate, and the row stays | the same page and address | the menu button of the row, as today |
| Block, deactivate, unblock, revoke, and the row leaves the page (filter, or another row pushed it on) | the same page, or the last one that exists | the region "Accounts", as today; with no rows left "Invite account" |
| Delete | the same page, or the last one that exists | the message "{name} has been deleted.", as today |
| Invite | the same page; the new account stands where the sort order puts it, so often on page 1 | "Invite account", as today |

`useFocusAfterRowChange` keeps its rules; it reads `data.items` instead of all loaded pages. It acts on the first answer after the action. When the address is then corrected, the same answer stands under the new key, so rows, table and region stay mounted and the focus stays.

### 7. The file list (PR 3)

- **Contract** (`src/shared/contracts/files.ts`): `filesSearch` from `defineTableSearch` with `pageSize: FILE_LIMITS.pageSize`, and `tablePageSchema(fileItem)`.
- **Route** (`src/api/routes/files.ts`): `ensureAvailable()` first, then `tablePage` with `from: files`, `key: files.id`, and in `where` the owner, `status = 'ready'` and the search.
- **Query** `useFiles(page)`: `useQuery` with `useTablePage`, `api.call('GET /files', { page })`; `fileKeys.list` gets the page. Only the page goes along: the screen has no search field, so `?q=` in the address must not hide files without saying so.
- **Page**: `validateSearch: filesSearch.web` on `src/web/routes/_app/bestanden.tsx`, `PagedView` around the `DataTable`. `copy.files.more` and `copy.files.loadingMore` go.
- After deleting, the focus goes to the table, or to the empty state, as today (`useDeleteFile` waits for the new page).
- While a chosen page loads, the buttons in the rows are busy. A download that fails gives its message also when its row has left the page.
- After an upload the user stays on the page; the new file is on page 1, as with inviting an account (design 6).

## Choices

| Question | Taken | Why |
|---|---|---|
| The Dutch range | "1 tot 25 van 180" | These are the words of the owner's design and of the plan the owner agreed to. |
| Name and place | `PagedView` in `src/core/web/ui` | It is a view around content, as `AsyncView`. An agent that searches "pagination" finds it by its `@purpose` line. |
| A prop on `DataTable`, or placed by the screen | neither: it goes around the table | It needs the top of what is paged to scroll there, and it must fit blocks and the plain `Table` of the account list too. A prop on `DataTable` covers one of the three, and a loose bar needs a ref from every screen. |
| Links or buttons | links in the look of `Button` | They change the address, so opening in a new tab and copying the address work. The rule on raw elements allows `<a>` in this folder. A disabled link keeps the focus; a natively disabled button loses it. |
| The `Link` of the router | no | `NavLink` and `TextLink` already follow the router without it, so it would add weight for nothing. |
| "…" where only one number is missing | also "…" | It is what was agreed, and one rule is simpler. |
| Focus after choosing | stays on the button, only the window moves | Who pages with the keyboard can press Enter again; the range is read out. |
| Buttons follow the address or the answer while loading | the answer | Then rows, range and buttons never contradict each other. |
| One request more when a page no longer exists | not needed: the answer is stored under its own page | It would also show the older answer of that page first, with a wrong total, and could lose the focus. |
| An answer with another page than asked: remove it, or keep it with `staleTime` 0 and a wider `busy` | remove it when its key is left | Kept, it is still there when the new request fails or waits for the network. Then nothing is being fetched, and the address jumps away from a page that does exist. Each screen would also have to know the second condition of `busy`. |
| One place, or in each `queries.ts` | `useTablePage` in `src/core/web/lib` | Three uses at once and one per new table; nobody sees it when it is forgotten. |
| `useTablePage` calls `useQuery` itself | no, it gives the options | R-WEB-02 and its lint rule keep `useQuery` in `queries.ts`; no exception is needed. |
| An answer for a page the user has left | dropped, so opening that page asks again | One request more at times, against an old answer that comes back. |
| No rows left at all | `PagedView` is gone with the table; `?page=3` stays until there is a row again | It harms nothing: the first row brings `PagedView` back and corrects the address. For the focus see "Edge cases". |
| A page that fails to load | the normal error view with "Try again" replaces the table; the address keeps the page | The rows of another page under this address would be wrong. |
| A new option on `ExportCsvButton` | no | `label` does it. |
| More paged tables on one screen | not supported | The address has one `page`, as it has one `q` and one `sort`. |
| Remove "Load more" from the kit | no | `DataTable.loadMore`, `defineListSearch`, `decodeListCursor`, `uniqueById` and the text `loadMoreFailed` are used by lists of apps. Only account texts without any use go. |
| Tests of the cursor on accounts | no test file is removed | They get a sample list in the test, or the counterpart for pages, so the proof of the cursor stays in the kit. |

**What an app changes, each in one place**

| What | Where |
|---|---|
| Shape, border, shadow, weight and colors | the `--button-*` values and colors in `src/web/styles/theme.css`; they change all buttons together, so the page buttons keep fitting in |
| The seven texts, for example "1–25 of 180" | a set made with `overrideTexts` in `src/web/copy` (R-WEB-05), which `src/web/main.tsx` passes on |
| Rows per page of an own table and of the files | `src/shared/limits.ts`, one value per table |
| Other page buttons altogether, on its own screens | an own component in `src/web/ui`; the answer, `useTablePage` and `setPage` do not depend on `PagedView`. That component then does itself what `PagedView` does: correct the address, scroll to the top, keep the focus when a button disappears, and speak the range |

**Fixed on purpose:** 44 px and the focus ring, the names for a screen reader, what happens to focus and address, which numbers show, and the change at `sm`. These are what the owner chose or what keeps it accessible. The account list always has the buttons of the kit and 25 rows per page, because its page and its API come with the kit. No option is added for that: no app has asked, and one on `createAccountContracts` can come later without breaking anything.

## Reuse and UX

- Hooks: `useTablePage` (design 3); `useListSearch()` gains `setPage(page: number, options: { replace: boolean }): void`; `useAccounts(search: AccountsSearch)` and `useFiles(page: number | undefined)` give a `UseQueryResult` of the table answer; the generated `use<Name>(search)` the same.
- States: loading for the first time and error through `AsyncView`; empty through its `emptyText`; busy: old rows with `aria-busy` and "Loading…"; stale: rows stay with the notice of `AsyncView`.
- Keyboard: toolbar, table, then previous, the numbers, next. Enter follows a link.
- Text: section 4 of the design. New in an app: nothing it must write, except the label of an export button.

### Parts

PR 1, the page buttons:

| Part | Source | Component, file |
|---|---|---|
| Range and page buttons around the content | new | `PagedView`, `src/core/web/ui/paged-view.tsx`. Nearest: `DataTable` with `loadMore` (only adds rows, only a table) and `Wizard` (steps of a form, not in the address) |
| One button | reused | `Button asChild`, `src/core/web/ui/button.tsx` |
| Click on a link | reused | `followInternalLink`, `src/core/web/ui/internal-link.ts` |
| What the cache keeps of a page | new | `useTablePage`, `src/core/web/lib/table-page.ts`; no component. Nearest: `useListSearch` (only the address) |
| Table and ticked rows | reused | `DataTable`, `BulkActions` |
| Blocks in the example | reused | `Card` in a grid |
| Export in the example | reused | `ExportCsvButton` with `label` |
| Generated screen | reused | `PageHeader`, `ListToolbar`, `AsyncView`, `DataTable`, `PagedView` |

PR 2, the account list:

| Part | Source | Component, file |
|---|---|---|
| Title, invite button, message | reused | `PageHeader`, `Button`, `Notice` |
| Search, filters, sorting | reused | `ListToolbar` |
| Table with row menu | reused | `Table`, `AccountRow` in `src/core/web/account/accounts/` |
| Range and page buttons | reused | `PagedView`; replaces the status line and "Load more" |
| Dialogs | reused | their hosts, unchanged |

PR 3, the file list:

| Part | Source | Component, file |
|---|---|---|
| Title and upload button | reused | `PageHeader`, `Button` |
| Table with row buttons | reused | `DataTable` |
| Range and page buttons | reused | `PagedView`; replaces `loadMore` |
| Empty state, dialogs, toasts | reused | `EmptyState`, `Dialog`, `ConfirmDialog`, `useToast` |

## Acceptance criteria

### PR 1

- **page-buttons/AC-1** — Given 290 rows and 25 per page, then the numbers are, on page 1: 1 2 … 12; on page 3: 1 2 3 4 … 12; on page 5: 1 … 4 5 6 … 12; on page 12: 1 … 11 12; only the current one has `aria-current="page"`, the range on page 5 is "101 to 125 of 290" and on page 12 "276 to 290 of 290". Test: `src/core/web/ui/paged-view.test.tsx`
- **page-buttons/AC-2** — Given as many rows as fit on one page, or fewer, then only the range shows and there is no `nav`; without any row the range is empty. Test: `src/core/web/ui/paged-view.test.tsx`
- **page-buttons/AC-3** — Given `{ count: 10000, more: true }` and 30 per page, then the range on page 1 is "1 to 30 of more than 10,000", the last number is 334, and there the range is "9,991 to 10,000 of more than 10,000". Test: `src/core/web/ui/paged-view.test.tsx`
- **page-buttons/AC-4** — Given the Dutch set, then the texts are those of the Dutch column of design 4, with "10.000". Test: `src/core/web/ui/paged-view.test.tsx`
- **page-buttons/AC-5** — Given the address `?q=ada&sort=name-asc&page=3`, then the link of page 4 is that address with only `page=4`, that of page 1 has no `page`; a click with Ctrl, Meta or Shift is left to the browser, and a plain click changes the address without a reload, as a new history entry. Test: `src/core/web/ui/paged-view.test.tsx`
- **page-buttons/AC-6** — Given the first page, then previous has `aria-disabled="true"` and click, middle click and Enter on it change nothing; the same for next on the last page. A next that becomes disabled by its own click keeps the focus. Test: `src/core/web/ui/paged-view.test.tsx`
- **page-buttons/AC-7** — Given a chosen page, then the top of the children is asked to scroll into view once; a search, a filter, a sort order, Back, and a corrected address do not ask it. Test: `src/core/web/ui/paged-view.test.tsx`
- **page-buttons/AC-8** — Given a chosen button that is no longer there in the answer, once because the page is gone and once because one page is left, then the focus is on the range; the same when a later refetch takes the focused button away without a choice. A focused number that is still there keeps the focus, and a focus elsewhere stays there. Test: `src/core/web/ui/paged-view.test.tsx`
- **page-buttons/AC-9** — Given `page=9` in the address and an answer with page 3, then the address gets `page=3` with every other parameter unchanged and the history has the same length; `page=abc` with an answer of page 1 leaves the address without `page`; `page=1` stays; as long as `busy` is true nothing changes. Test: `src/core/web/ui/paged-view.test.tsx`
- **page-buttons/AC-10** — Given `busy`, then the range says "Loading…", the buttons are those of the last answer and still work, and the focused one keeps the focus. Test: `src/core/web/ui/paged-view.test.tsx`
- **page-buttons/AC-11** — Given a numeric `page` in the address, when the search, a filter or the sort order changes or the filters are cleared, then `page` is gone; a text under `page` survives another filter, the search and the sort order. `setPage(1)` leaves `page` out. Test: `src/core/web/lib/list-search-page.test.tsx`
- **page-buttons/AC-12** — Given the example at 375 px, then previous, "Page 2 of 8" and next stand on one line over the full width and no number is visible; at 1280 px the numbers are visible and that text is not; the address and the rows are the same after changing the width. Test: `e2e/ui-paged-view.spec.ts`
- **page-buttons/AC-13** — Given the example and only the keyboard, when the user goes with Enter on next to the last page, then the focus is on next all the time, the top of the table is in the window after each choice, and Back and a reload show the page of the address. Test: `e2e/ui-paged-view.spec.ts`
- **page-buttons/AC-14** — Given a ticked row on page 1 and one on page 2, then the bar counts 2 on both pages and the row on page 1 is still ticked after coming back; ticking all on page 2 leaves page 1 alone. Test: `e2e/ui-paged-view.spec.ts`
- **page-buttons/AC-15** — Given page 2 of the example, when the user chooses "Export this page", then the file holds the heading and exactly the rows of page 2. Test: `e2e/ui-paged-view.spec.ts`
- **page-buttons/AC-16** — Given page 2 as a table, when the user switches to blocks, then the same rows, range and address show, and choosing page 3 there works the same. Test: `e2e/ui-paged-view.spec.ts`
- **page-buttons/AC-17** — Given the example at 375 and 1280 px, light and dark, then there are no axe violations and no overflow of the page, and every page button is at least 44 by 44 px. Test: `e2e/ui-paged-view.spec.ts`
- **page-buttons/AC-18** — Given `pnpm new:resource notities`, when its contract is loaded, then the list takes `page` 1 to 10,000 and `limit` up to the page size, refuses `cursor`, and its answer is that of `tablePageSchema`. Test: `test/rails/new-resource-pages.test.ts`
- **page-buttons/AC-19** — Given the same, then the page has `PagedView` around `DataTable`, `busy` from `isPlaceholderData`, and no `loadMore`, `uniqueById` or `fetchNextPage`; the query uses `useQuery` with `useTablePage` and the search in key and call; the comment in the page and the spec skeleton name the example of design 5 and not `files-page.tsx`; the route, the page, the query and the texts name no cursor and no "Load more". Test: `test/rails/new-resource-pages.test.ts`
- **page-buttons/AC-20** — Given the same, then the migration makes exactly one index, on `(owner_id, created_at desc, id desc)`, with a name of at most 63 characters for a resource name of 40; the comment in the route names `tablePage`, `input.limit` and `containsPattern`, and the spec skeleton names `?q=&sort=&page=`, `PagedView` and an index per sort order. Test: `test/rails/new-resource-pages.test.ts`
- **page-buttons/AC-21** — Given 50,000 rows of one user and only the index of AC-20, when page 1 with 25 rows is asked with `newest` and with `oldest`, then each reads at most 10,026 rows. Test: `test/data-path/table-page-index.int.test.ts`
- **page-buttons/AC-40** — Given the query client of the app, and page 2 that was answered with page 1, after which the address was corrected, when page 2 exists again and is chosen within 30 seconds, then page 2 is asked, "Loading…" shows until the answer, and page 2 and `page=2` stay. When that request fails instead, the error view shows and `page=2` stays. Test: `src/core/web/lib/table-page.test.tsx`
- **page-buttons/AC-41** — Given page 1 in the cache with a total of 26 and marked as old, and page 2 that is now answered with page 1 and a total of 25, then the address is corrected, no request for page 1 is made, and "of 26" never shows from that answer on. Test: `src/core/web/lib/table-page.test.tsx`
- **page-buttons/AC-42** — Given a request for page 2 that is held back while the user goes on to page 3, when its answer comes, then page 3 stays, also when that answer holds page 3 with older rows, and choosing page 2 later asks it again. Test: `src/core/web/lib/table-page.test.tsx`
- **page-buttons/AC-43** — Given page 1 of 5, when next is clicked twice before the answer, then page 2 shows, the address has `page=2`, and one Back gives page 1. Test: `src/core/web/lib/table-page.test.tsx`
- **page-buttons/AC-44** — Given `?page=3` and a list without rows, then the empty text shows, the address stays and page 3 is asked exactly once; when a refetch brings the first row, then it shows and `page` is out of the address. Test: `src/core/web/lib/table-page.test.tsx`
- **page-buttons/AC-45** — Given page 2 of the example, when the user opens another tab of the catalogue, then `page` is out of the address, and the example is on page 1 on coming back through the tab. Test: `e2e/ui-paged-view.spec.ts`

### PR 2

- **page-buttons/AC-22** — Given 30 accounts, of which two were made within the same millisecond and two share a name, when an admin with MFA asks every page in each of the four sort orders, then each account comes exactly once, in that order with the id last, with 25 per page and the same total on both pages. Test: `test/api/accounts-pages.int.test.ts`
- **page-buttons/AC-23** — Given a search, a filter on role and one on status that each leave out accounts, then the total equals the number of accounts found, for each apart and together. Test: `test/api/accounts-pages.int.test.ts`
- **page-buttons/AC-24** — Given a `page` that is not a whole number from 1 to 10,000 (0, 10001, 1.5, `abc`), or a `limit` of 0 or 26, or any `cursor`, then `/api/accounts` answers `VALIDATION`; page 10,000 gives the last page that exists. Test: `test/api/accounts-pages.int.test.ts`
- **page-buttons/AC-25** — Given a `user`, then `?page=2` gives `FORBIDDEN`, and an admin without MFA gets `MFA_REQUIRED`, both without a total in the answer; with `?page=0` both get `VALIDATION`. Test: `test/api/accounts-pages.int.test.ts`
- **page-buttons/AC-26** — Given 30 accounts found by a search in the order Name A–Z, when the admin chooses page 2, then the last five show with "26 to 30 of 30" and `page=2` in the address; Back gives page 1, the address in a new tab gives page 2, and another sort order gives page 1. Test: `e2e/account-pages.spec.ts`
- **page-buttons/AC-27** — Given 26 found accounts and page 2, reached from page 1, when the admin deletes the only one there, then the first 25 show with "1 to 25 of 25", there are no page buttons, `page` is out of the address, and the focus is on the message. Test: `e2e/account-pages.spec.ts`
- **page-buttons/AC-28** — Given a status filter and page 2 with one account, and page 1 already opened, its next answer held back, when an action makes the account leave the filter, then page 1 shows, the old total never does after that, and the focus is on the region "Accounts". Test: `src/core/web/account/accounts/accounts-pages.test.tsx`
- **page-buttons/AC-29** — Given page 2, when an account there is blocked and stays, then page and address stay and the focus is on its menu button. Test: `src/core/web/account/accounts/accounts-pages.test.tsx`
- **page-buttons/AC-30** — Given page 2, when the admin invites someone, then page and address stay, the total is one higher and the focus is on "Invite account". Test: `src/core/web/account/accounts/accounts-pages.test.tsx`
- **page-buttons/AC-31** — Given that page 2 cannot be loaded, then the error with "Try again" shows and the address keeps `page=2`; after "Try again" page 2 shows. Test: `src/core/web/account/accounts/accounts-pages.test.tsx`
- **page-buttons/AC-32** — Given a page that shows, when fetching the same page again fails with a server error, then its rows, range and buttons stay. Test: `src/web/refresh-failure.test.tsx`
- **page-buttons/AC-33** — Given page 2 of 30 accounts, then the screen passes the screen check at every width, in light and dark and with text at 200 %. Test: `e2e/account-pages.spec.ts`
- **page-buttons/AC-46** — Given 26 accounts and page 1 already opened, its next answer held back, when the admin deletes the only account on page 2, then "1 to 25 of 25" shows, "of 26" and page buttons never do after that, and the focus is on the message. Test: `src/core/web/account/accounts/accounts-pages.test.tsx`
- **page-buttons/AC-47** — Given the end of AC-46, when the admin invites someone and chooses page 2, then the 26th account shows with "26 to 26 of 26" and `page=2` stays. Test: `src/core/web/account/accounts/accounts-pages.test.tsx`
- **page-buttons/AC-48** — Given page 2 in the cache without account X, and page 3 with only X, when X is blocked and the answer is page 2 with X as its last row, because someone else removed an account, then the address has `page=2`, X stays in view and the focus is and stays on its menu button. Test: `src/core/web/account/accounts/accounts-pages.test.tsx`

### PR 3

- **page-buttons/AC-34** — Given five ready files, one pending file and files of someone else, when the owner asks every page with `limit=2`, then the five come once each, newest first, and every page says total 5. Test: `test/api/files.int.test.ts`
- **page-buttons/AC-35** — Given a search in the file name, then the total equals the number of files found; any `cursor` and `page=0` give `VALIDATION`. Test: `test/api/files.int.test.ts`
- **page-buttons/AC-36** — Given no storage adapter, then `?page=2` gives `STORAGE_UNAVAILABLE`, and `?page=0` gives `VALIDATION`. Test: `test/api/files.int.test.ts`
- **page-buttons/AC-37** — Given 26 files, when the user goes to page 2 and deletes the only file there, then the first 25 show, `page` is out of the address, there are no page buttons and the focus is on the table. Test: `e2e/files.spec.ts`
- **page-buttons/AC-38** — Given `/bestanden?q=x&page=2`, then the screen asks page 2 without `q`. Test: `src/web/features/files/files-page.test.tsx`
- **page-buttons/AC-39** — Given one file that is deleted, then the empty state shows and has the focus. Test: `src/web/features/files/files-page.test.tsx`
- **page-buttons/AC-49** — Given a download that is still running, when the user goes to page 2 and the download then fails, then its message shows; when another user signed in meanwhile, no message shows. Test: `src/web/features/files/files-page.test.tsx`
- **page-buttons/AC-50** — Given page 2 that is loading, then "Download" and the menu button in the old rows are busy, not disabled, and a click on them does nothing; when page 2 is there, they work. Test: `src/web/features/files/files-page.test.tsx`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Rows are added while the user pages | a row may show on two pages; accepted in `table-pages` | n/a |
| The page shrinks while the user is on the last one | after the next fetch the last page that exists, and the address follows | n/a |
| A shared link to a page that the receiver does not have | the last page of what the receiver may see, and the address follows | n/a |
| Two quick clicks on next | one page further, one step in the history: the buttons follow the answer (AC-43) | n/a |
| A late answer of a page the user already left | not shown and not kept (AC-42) | n/a |
| A page that was opened before a change and is opened again | its old rows and total show until the new answer, as with every cached list today | n/a |
| All rows are gone while a page button has the focus | the empty text takes the place of table and buttons, and the focus falls to the page itself; accepted, as it takes a removal by someone else at that moment. After the user's own action the screen places the focus (design 6 and 7) | n/a |
| A page number has the focus and the window narrows below `sm` | the number is hidden by a class, not taken away, and the focus falls to the page itself; accepted, as the width is decided by classes only | n/a |
| Page 1 with `?page=1` typed by hand | page 1; the address stays | n/a |
| A page that fails to load | the alert is read out; the chosen button is gone with the table, and Tab goes on to "Try again" | as today |
| The reset link dialog is open and a refetch moves its row to the next page | the dialog closes and nothing was sent, as today for the last loaded row | n/a |
| Ticked rows and another search or filter | the screen decides, as today (`docs/ui-data-display.md`) | n/a |
| A browser tab from before the update | shows the first 25 accounts or files; "Load more" is gone until a reload | n/a |
| Text at 200 % between 640 and 1000 px | the numbers wrap to a second line | n/a |

## Also affects

**Older criteria that change** (R-TEST-02: the reason in the PR is this spec). The main session or architect updates their text in the same PR; no other criterion gets untrue.

| PR | Criterion | Becomes | Test that changes |
|---|---|---|---|
| 1 | lijstpagina/AC-8 | the generated list has search, sorting and page in the search params | `test/rails/new-resource-list.test.ts` |
| 1 | lijstpagina/AC-16 | the generated contract uses `defineTableSearch` and has no `cursorKeys` | `test/rails/contract-template-cursor-keys.test.ts` |
| 1 | lijstpagina/AC-23 | the generated route names `tablePage` and `containsPattern`; the skeleton keeps the sentence on `%`, `_` and `\` | `test/rails/new-resource-list.test.ts` |
| 1 | resource-generator/AC-5 | `PagedView` around `DataTable`, as AC-19 here | `test/rails/new-resource-list-form.test.ts` |
| 1 | suitecontract/AC-3 | unchanged text: the route still names `input.limit`; `limit` now comes from `defineTableSearch` | `test/rails/new-resource-contract-limit.test.ts` (names `defineListSearch`) |
| 1 | migration-safety/AC-25 | unchanged text; the test expects the new index name | `test/rails/migration-safety.test.ts` |
| 1 | kit-names/AC-36 | unchanged text; the test expects the new index name | `test/rails/kit-names-check.test.ts` |
| 1 | designsystem-toolbox/AC-5 | unchanged text; the description of the "DataTable" example names `PagedView` | `src/web/features/design-system/toolbox.test.tsx` |
| 2 | lijstpagina/AC-3 | pages follow the sort order without duplicate or missing rows, by page number | `test/api/accounts-sort.int.test.ts`, `e2e/list-page-sort.spec.ts` |
| 2 | lijstpagina/AC-7 | a cursor is refused on the account list; that a cursor belongs to one sort order stays proven by AC-19 there | `test/api/accounts-english-sorts.int.test.ts` |
| 2 | lijstpagina/AC-9, and the accounts part of AC-13 and AC-15 | about a sample list sorted by name, made in the test | `src/shared/contracts/accounts-cursor.test.ts`, `src/core/shared/account/accounts-cursor-keys.test.ts` |
| 2 | lijstpagina/AC-22 | the route imports `containsPattern` and uses `tablePage` | `src/core/api/account/accounts-list-query.test.ts`, `src/core/api/account/accounts-cursor.test.ts` |
| 2 | lijstpagina/AC-24 | without the part on a cursor with an old sort name: any cursor is refused. The edge case and the test plan line on it (OV-10) change along | `test/api/accounts-english-sorts.int.test.ts` |
| 2, 3 | lijstpagina/AC-25 | the cursor part is proven on the helper; both routes refuse any cursor, and NUL in `q` | `test/api/accounts-cursor-validation.int.test.ts` (2), `test/api/files.int.test.ts` (3) |
| 2 | typografie-en-layout/AC-9 | the range is a `role="status"` with "Loading…" or "1 to 2 of 2" | `src/web/accounts-status-line.test.tsx`, `test/ui/typography-and-layout.test.ts` (asks for `PagedView`) |
| 3 | account-module/AC-95 | the files screen is on the list too, for AC-49 | `test/starter/account-classes.test.ts` |
| 3 | web-kit-correctheid/AC-8 | about a "Load more" list instead of `/bestanden` | moves to `src/core/web/ui/async-view-next-page.test.tsx` |

Also without a criterion of their own:

- **PR 2:** `test/api/accounts.int.test.ts` (paging and the broken cursor), `src/core/shared/account/accounts.test.ts`, `src/core/web/copy/account.test.ts`, the "Load more" cases of `accounts-busy.test.tsx` and `accounts-focus.test.tsx` (now on choosing a page), `async-view-load-more.test.tsx` and `async-view-next-page.test.tsx` (the label came from the account texts), `accounts-texts.test.tsx` (expects `accounts.shown(1, false)`, becomes the range "1 to 1 of 1"), and the mocked answers `{ items, nextCursor }` in the other tests of `src/core/web/account/accounts/`, `src/web/refresh-failure.test.tsx`, `src/web/session-switch-unfinished.test.tsx` and `src/web/ui-language-nl.test.tsx`. The range is a second `role="status"` on the screen, so a test that asks for the status now names the message it means: `e2e/account-blocking.spec.ts`, `e2e/account-lifecycle.spec.ts`, `e2e/account-reset-link.spec.ts`, `e2e/account-revoke.spec.ts`, `e2e/accounts.spec.ts` and `e2e/mail-outbox.spec.ts`.
- **PR 3:** the paging and cursor cases of `test/api/files.int.test.ts` and `test/api/files-english-sort.int.test.ts`, and the mocked answers in `src/web/features/files/`, `src/web/files-refresh-failure.test.tsx`, `src/web/routes.test.tsx` and `src/web/session-switch-messages.test.tsx`.
- **Spec texts:** the route and text tables of `accountbeheer` and the accounts part of `lijstpagina` (PR 2), the route table and the texts of `bestandsopslag` (PR 3), the design of `resource-generator` (PR 1). `suitecontract/AC-10` stays: its probe is now the form of a resource made before this piece, and `table-pages/AC-14` proves the new form.
- **Not changed here:** no `english-conversion-*` spec has a criterion on a sort name in a cursor; that stands only in `lijstpagina`. `beheeroverzichten` (approved, not built) still describes three tables with "Load more", against R-CODE-09. It changes when that piece is built, which then starts from `PagedView` and `tablePage`; nothing here depends on it.

**Docs and checks**

- PR 1: `docs/golden-path.md` and `starter/docs/golden-path.md` (step 9: `PagedView` and `useTablePage`; the sentence that `useListSearch` does not know the page goes; step 7 and the generator part: the index), `docs/ui-data-display.md` (`PagedView`, ticked rows, the export label, and the table of what an app changes), `docs/design-system-catalogue.md`. Which file they show as the example: design 5.
- `src/web/ui/kit.ts`, `example-targets.ts`, `check:catalog`; the record `test/ui/fixtures/default-look.txt` is made again, with the component named in the changelog. `test/ui/contrast.test.ts` needs no row: no new variant.
- `test/security/app/resources.ts` and `test/security/resources.ts` do not change: `GET /files` keeps `owner` with `list`, `GET /accounts` keeps `admin`. The suite recognises the table by its contract. `tableContractProblems` must stay empty.
- `check:migrations`, `check:secdef`, pgTAP, permission tests per forbidden role: no migration, function or permission; AC-25 repeats the refusals for a page.
- The file `src/core/web/ui/paged-view.tsx` and the changes in `src/core/**` and `scripts/**` are gate and owner paths.

**First load.** Budget 180 kB (`src/web/bundle-budget.ts`), now about 173. In the first load come the seven texts in two languages and `defineTableSearch`, less the cursor code when no contract uses it; `PagedView` and `useTablePage` go into the chunks of the screens. Expected: less than 1 kB more. A new app with one own list is the tightest case, and `pnpm check:new-resource` measures it. Over the budget: stop and ask, do not raise it.

**An app on an older version of the kit**

| PR | What the update brings | What the app does |
|---|---|---|
| 1 | `PagedView`, `useTablePage`, `useListSearch` with the page, new templates | Nothing. Resources it generated earlier keep their contract, route, screen and index, and stay green: `loadMore`, `uniqueById`, `defineListSearch` and the cursor check of the suite stay. To change one over: contract, route, query, screen, and an index in a new migration with `concurrently`. |
| 2 | the account list with pages, API and screen together | Who calls `GET /api/accounts` itself: ask `page` instead of `cursor`, read `total` instead of `nextCursor`. Who overrides `accounts.more`, `accounts.shown` or `accounts.loading`: remove those keys, the type check names them. Whose own test answers `/api/accounts` with rows: add `page`, `pageSize` and `total`, or the screen fails on it; an answer without rows may stay. Who uses `accountsSearch.encodeCursor` or `accountsSearch.cursorKeys`: they leave the type, without a replacement. |
| 3 | nothing: the file feature belongs to the app | Keeps "Load more". Taking it over is a choice. |

One changelog fragment per PR in `docs/template-changelog.d/` with these rows under "When updating"; the one of PR 2 says plainly that the answer of `GET /api/accounts` changed.

## Out of scope

- A choice of rows per page, a field to type a page number, more paged tables on one screen.
- A table as cards on the phone, and sorting there (piece 13). The photo gallery and lists keep "Load more".
- Search on the file screen. An index or `pg_trgm` for accounts. Built handlers from the generator.
- Rebuilding the account table as `DataTable`; the sessions list and the overviews of `beheeroverzichten`.
- An ADR: n/a, no provider, auth model, money or integration.

## Test plan

Per PR: the developer first adds the new modules with their final signatures and without behaviour; the tester writes the tests and sees them fail on an assertion; then the build.

| PR | Files built or changed | Tests | Size, about |
|---|---|---|---|
| 1 | `paged-view.tsx` (new), `table-page.ts` (new), `list-search.ts`, `table-search.ts` (type), `ui.en.ts`, `ui.nl.ts`, `kit.ts`, the catalogue example (new) with its registration and route, seven templates and the starter copy of one, five docs | unit AC-1 to AC-11, AC-18 to AC-20 and AC-40 to AC-44, int AC-21, e2e AC-12 to AC-17 and AC-45 | 500 lines of code, 850 of tests |
| 2 | `contracts.ts`, `accounts.ts`, `queries.ts`, `accounts-page.tsx`, `account.en.ts`, `account.nl.ts` | int AC-22 to AC-25, unit AC-28 to AC-32 and AC-46 to AC-48, e2e AC-26, AC-27, AC-33 | 200 lines of code, 800 of tests, mostly changed answers |
| 3 | `contracts/files.ts`, `routes/files.ts`, `queries.ts`, `files-page.tsx`, `bestanden.tsx`, `src/web/copy/ui.en.ts`, `ui.nl.ts`, two golden paths | int AC-34 to AC-36, unit AC-38, AC-39, AC-49 and AC-50, e2e AC-37 | 120 lines of code, 300 of tests |

- `(new)` behind an existing test file means that its test does not name the criterion yet.
- Unchanged and green in every PR, as proof that "Load more" still works: `src/core/web/ui/data-table*.test.tsx`, `src/core/shared/list-search*.test.ts`, `src/core/shared/cursor-budget.test.ts`, `src/core/api/route/list-query.test.ts`, `src/core/web/lib/list-search.test.tsx`, `test/security/suite-contract.int.test.ts`, `e2e/csv-export.spec.ts`, `e2e/ui-data-display.spec.ts`.
- AC-40 to AC-44 and AC-46 to AC-48 use `createQueryClient` of `src/core/web/lib/query.ts` with its real `staleTime`, and only the API is a stub that can hold back an answer. A client of their own with other defaults would not show the fault.
- `test/security/ownership.int.test.ts` goes over `GET /files` as a table in PR 3; its output goes in the PR.
- The 26 files of AC-37 cost 52 writes of the 60 per minute for one person: make them through the API and in one go, no more.
- PR 2, in the body: `explain (analyze)` of page 1 and the last page with 10,000 accounts, newest and Name A–Z, next to the query of today. If a page takes longer than 200 ms: stop and ask the owner about an index.
- PR 1, in the body: the size of the first load before and after, and the output of `pnpm check:new-resource`.
- Pictures of the example, the account list and the file list at 375 and 1280 px, light and dark, looked at beside the design of the owner.

## Open questions

None.
