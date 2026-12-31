---
status: approved
namespace: table-pages
---

# A page of a table by number, with a total

## Goal

A table in an app asks for a page number and gets the rows of that page and the total, so that a user can page and see how much there is. Lists keep "Load more" with the cursor. Piece 9 of [the design track](../../plans/backlog/design-track.md): the contract, the helper on the server, the proof in the security suite and the text of R-CODE-09. No screen; piece 10 uses it. Route: ultra (a rule, and what a user can see). The owner merges.

## Roles and who sees what

| Who | What |
|---|---|
| A user of a table | the rows, and the total of the rows, that this user may see with this search and these filters; nothing says that other rows exist |
| Developer or agent in an app | `defineTableSearch` and `tablePageSchema` for the contract, `tablePage` for the handler |
| App | the number of rows per page, fixed in the contract |

No new role and no new permission. A table route has the permission of its resource, as a list has.

## Data changes (with grants)

n/a — no migration, table or grant. RLS stays the floor: `tablePage` runs in the `tx` of `withUser()`, as the role of the user, for the rows and for the count.

## Routes and error codes

No route in this piece; the only table routes are those of the probe in the suite. Every later table route has this shape:

| Method | Path | Permission | Error codes |
|---|---|---|---|
| GET | `/api/<resource>?q=&<filter>=&sort=&page=` → `{ items, page, pageSize, total: { count, more } }` | that of the resource | `VALIDATION`, plus those of every route |

- No new error code, and no change in the error order: the input is parsed where it is today.
- No path parameter.
- `page`: a whole number from 1 to 10,000, default 1. Anything else is `VALIDATION`: 0, negative, a fraction, text, empty, above 10,000. A page within that range that does not exist gives the last one that does. A repeated `page` in the query: the first one counts and is checked, as for every query field today (`src/core/api/http/create-app.ts:107`).
- `limit`: as on a list, a whole number from 1 to the `pageSize` of the contract, default `pageSize`. It is not in the web schema ("Choices").

## Integration

n/a — no external service.

## Copy the shape of

- `src/core/shared/list-search.ts` — one definition with a strict `api` schema and a forgiving `web` schema, and refusing a wrong config when the contract loads
- `src/core/api/db/audit.ts` — a file in the database folder that only uses the `tx` it gets, opens nothing, and may be imported from outside
- `src/core/shared/cursor.ts` — `pageSchema`, the answer of a list as a strict schema
- `src/core/api/account/accounts.ts` — conditions as a list of SQL parts, and `parse` of each row
- `test/security/suite-contract.int.test.ts` — variants of the probe list, and recording what the suite sends
- `test/security/fixtures.ts` — `openProbeDb` with `templateStatements`: a table with the RLS of the generator, in a transaction that rolls back
- `src/core/api/integrations/client.test.ts` — a type error as a test, with `@ts-expect-error` and its reason

## Design

### 1. The contract: a second function beside `defineListSearch`

New file `src/core/shared/table-search.ts`.

- `defineTableSearch({ sorts, filters, pageSize })` gives `{ api, web, defaultSort, pageSize }`. `pageSize` is required, a whole number from 1 to `MAX_PAGE_SIZE`, and stands in `limits.ts` of the app as today. There is no `cursorKeys` and no `encodeCursor`: a table has no cursor.
- `api` (strict): `q`, the filters and `sort` exactly as a list has them, plus `page` and `limit`. `cursor` is an unknown field, so `VALIDATION`.
- `web`: `q`, the filters and `sort` as a list, plus `page`. Page 1 is not in the address; an invalid `page` is dropped, so it opens page 1. A number and its text (`3` and `"3"`) are the same page.
- A filter named `q`, `sort`, `cursor`, `limit` or `page` throws when the contract loads.
- `tablePageSchema(item)` gives the strict answer `{ items, page, pageSize, total }`. `total` is `{ count, more }`: `count` a whole number from 0 to 10,000, `more` true when there are more than those. "More than 10,000" is `{ count: 10000, more: true }`.
- `total` and the list `items` each have a type of their own (a zod brand on input and output) that only `tablePage` makes. A handler that fills in its own `total`, or gives `items` after a `filter`, a `map` or a spread, does not compile.
- `page` and `total` are each one schema object for all tables, so that the suite recognises them.
- `src/core/shared/list-search.ts` lends its parts for `q`, filters, `sort` and `limit` to the new file. What `defineListSearch` accepts, refuses and gives back stays the same, also a list with a filter named `page`; its existing tests stay green unchanged.
- `src/core/shared/limits.ts` gets `MAX_TABLE_ROWS = 10_000`: the highest count, the last row one can page to, and the highest `page`.

### 2. The server: one helper that gives rows and total

New file `src/core/api/db/table-page.ts`. It builds SQL, and `src/core/api/route` may not import Drizzle (`.dependency-cruiser.mjs:64`). Like `audit.ts` it only uses the `tx` it gets: no pool, no connection. A route may import from that folder only the files that the rule `db-only-via-index` and R-LAYER-06 name, so `table-page.ts` joins that list ("Choices").

```ts
interface OrderColumn {
  readonly by: AnyColumn | SQL;
  readonly direction: 'asc' | 'desc';
}

tablePage(tx, {
  input,    // the parsed input of the contract: sort, page, limit
  from,     // a table, a view or a subquery (a join goes in the subquery)
  select,   // the columns of a row
  where,    // readonly (SQL | undefined)[]: one list of conditions, search and filters
  orderBy,  // Readonly<Record<Sort, readonly [OrderColumn, ...OrderColumn[]]>>, Sort from the contract
  key,      // the unique column that ends every order
  item,     // (row) => Item: what the answer shows of one row
}) // → { items, page, pageSize, total }, which the handler returns as it is
```

- **One `from` and one `where`.** They go into the rows and into the count, by the helper. There is no second place to give a condition, and no option for a count of one's own. A join that drops or doubles rows stands in `from`, so it counts too.
- **One statement**, so rows and total come from the same moment and it costs one round trip (R-ARCH-06):
  - the count: `count(*)` over `select 1 from <from> where <where> limit 10001`;
  - the rows, inside: `<from>` and `<where>` in the order, with as limit the number `least(page * limit, 10000)`, filled in as a value, so that the planner knows it. One level above, each row gets its number in that same order (`row_number()`): numbered below the limit, page 1 without a matching index would sort every row that matches. The number follows the order in which that subquery gives its rows. SQL does not promise that, PostgreSQL does it: the limit keeps it a subquery of its own, and nothing between it and the numbering joins, groups or sorts. Ordering a second time costs up to 0.8 ms on a page near the last row;
  - the rows, outside: ordered again on that number, with the offset and the limit of the page, because the join with the count stands in between;
  - the offset follows from the count, in the statement itself: the page asked for, or the last page that exists.
- No rows means that nothing matches: page 1, `{ count: 0, more: false }`.
- The last page stops at row 10,000, also when `limit` does not divide 10,000.
- **The order.** A sort order names each column with its direction; the helper adds `key` as last, in the direction of the last column named. `created_at desc` thus becomes `created_at desc, id desc`, which one plain index can follow. A sort order that names `key` itself gets it once. Empty values keep the place PostgreSQL gives them, which is also that of a plain index: last with `asc`, first with `desc`. There is no option for another place.
- **`key`** is, on a table, its primary key of one column (`column.primary`); anything else fails on `assert` before the query is sent (`INTERNAL_ERROR`, at the first request, so in the first test). A unique column that is no primary key fails too: the generated schema does not tell what is unique (`src/api/db/schema.ts`, `storageKey`). A table without such a key goes in as a subquery with a unique column. For a view or a subquery nothing tells whether `key` is unique; there the suite and the reviewer look. "A table" is a table object of Drizzle; everything else, raw SQL included, counts as a view or subquery.
- **`item`** turns one row into one item, so it can hide a field and not a row. That is the only place to shape items: the result goes into the answer unchanged.
- `pageSize` in the answer is the number of rows used, so that a screen with an older contract in memory still shows the right range.

### 3. What is counted, and what it costs

- Counted are the rows that RLS lets this user see and that match search and filters. The count stops at row 10,001.
- The offset is never above 9,999. No page number makes a query heavier than page 10,000 with one row per page.
- **What the limit does not bound:** rows that are looked at and do not match. A search that hits little reads every row this user may see, as on a cursor list today. For own rows that is the size of one user's data. For a role that sees a whole large table, `%text%` needs an index of another kind (`pg_trgm`, an extension, so an ADR per app). `statement_timeout` of 5 seconds ends what is left (`db/init/01-roles.sql:24`).
- A large table needs, per sort order, an index in that order, for example `(owner_id, created_at desc, id desc)`. The golden path says so; the generator makes only `owner_id` today, and piece 10 looks at that.
- Per request one statement, in the rate limit `read`.
- Measured on PostgreSQL 16 with the statement of the helper, 50,000 own rows under RLS and such an index: 10,026 rows read for page 1 (2.8 ms) and 20,001 for page 10,000 (10.4 ms), 25 per page. With an index on the owner only: 13.3 and 24.1 ms; that page 1 then sorts only up to the page is measured here and not held by a test. AC-12 repeats it with the helper on the version of the repo.

### 4. The security suite

New file `test/security/table-checks.ts`, called by `ownerApiProblems` in `test/security/checks.ts` for the route with action `list`.

**Which kind of list.** The contract decides, before the first request:

| Contract of the list route | What the suite does |
|---|---|
| input has `limit` and no `page`, output has no `total` | the cursor list, as today |
| input has the `page` of the kit and a `limit`, output has the `total` of the kit | the table check below |
| neither `limit` nor `page` | the problem of today, with its text unchanged |
| `page` or `total` that is not of the kit, only one of the two, `cursor` beside `page`, or an input field other than `q`, `sort`, `page`, `limit` and optional choice filters | a problem that names the route and the field |

"Of the kit" is a comparison with the one schema object of the kit for `page` and for `total`, not with their shape. `limit` differs per table, so it is tested as today: it takes the value 1 (`test/security/checks.ts:500`). `ContractRoute` therefore also gets the `output`.

**A cursor list may not hide a total.** Its answer must hold exactly `items` and `nextCursor`; another field is a problem ("Choices").

**The whole registry.** `tableContractProblems(routes, classification)` looks at every route, also those that are not a list of an owner. A route counts as a table when one of these holds:

- its input has the `page` of the kit;
- its output has the `total` of the kit;
- its output has `items` beside a `total`, and its input has a `page`, `cursor` or `limit`.

Such a route must have `page` and `total`, both of the kit, and must be classified as `owner` with action `list`, or as `admin`. Any other class is a problem ("Choices"). A `GET` with a `page`, `cursor` or `limit` in its input whose answer cannot be read (a union, a nullable or a transformed object, or an object that lets unknown fields through) is a problem too: it could hide a total. Every other route is left alone: an invoice with its own `total` in cents, an order with its lines as `items` beside a `total`, a `page` that means something else, a change with a field `limit`, or a `GET` that answers a bare array. For `admin` the proof of who sees what is the pgTAP test of its view or policy, as today; rows and total cannot differ there, as only `tablePage` makes the two.

**The table check.** With A and B, two different rows each, and `limit: 1`. A walk asks page 1, 2, … until the answer gives another page than asked, or no items; it does not trust the total to stop, and has the ceiling of today (`MAX_PAGES`). On every walk: each page has at most one row, no row comes twice, the total is the same on every page, `more` is false, and `total.count` equals the number of rows of the walk. Then:

| Walk | Must hold |
|---|---|
| A and B, without search, in every sort order | exactly the own two rows, so total 2 |
| B, with `q` equal to a value of A | no row of A |
| A, with that `q` | finds the row of A, otherwise the walk proves nothing (as today) |
| A, with `q` = `%` and `_` | exactly the second row, so total 1; a count that skips the search says 2 |
| B, per filter and per value | rows and total equal; of each filter at least one value leaves out a row and at least one finds a row, otherwise a problem that asks for other samples |
| B, page 10,000 | the last page of B: the same answer as asking that page |

The checks on read, update, delete and spoofing run as today, with the rows of A read through this walk.

**Many resources.** Today A and B are the same two accounts for every resource (`test/security/fixtures.ts:510`), so their requests add up in the rate limit. Writing runs out first: a resource with an update route costs A about 11 writes over the two checks (create, spoof and their baselines), and one person may do 60 per minute, so the sixth resource within a minute can already turn red, also without any table. Reading comes later: about 20 per person for a table, half of that for a cursor list, of 300. `test/security/ownership.int.test.ts` therefore makes its fixtures anew per resource.

**The probe.** `test/security/probe-owner.ts` gets a table variant of the probe list, made with `defineTableSearch` and `tablePage` as an app would, with search and one filter with two values, on the existing table. Beside it the planted faults of AC-15 to AC-19 and AC-23 to AC-25. Those use the contract of the kit and get past the type with `unsafeCast`: the leak an agent could really write.

### 5. The rule and the texts

R-CODE-09 becomes, verbatim:

> - **R-CODE-09** Pagination: a list with "Load more" has the cursor contract `{ items, nextCursor }`, the cursor only in the query; a table or data gallery (the same data as blocks) has page numbers, `{ items, page, pageSize, total }` through `defineTableSearch` and `tablePage`, the page in the URL, counted to at most 10,000 rows (fw)

It stands only in `docs/framework.md`; no rules file and no file of the starter repeats it. An app reads it as a step in its golden path, so both golden paths get the same choice in words: which of the two, the functions, one list of conditions, `item` for the shape of a row and the result unchanged into the answer (a row that may not show is left out by a condition, never afterwards), search and filter only on what the answer shows this role, and the index per sort order.

R-LAYER-06 gets, after `readIntegrationSwitch()` from integration-switch.ts, "and `tablePage()` from table-page.ts", and in its explanation "respectively only reading with the `tx` it gets". The same words go in its copy in `.claude/rules/database.md` and in the comment of `db-only-via-index`.

## Threats

| Threat | Stopped by |
|---|---|
| The count has another condition than the rows, so the total tells about rows of others | one `from` and one `where`; `total` only from `tablePage` (type, AC-5); AC-15 |
| The count skips search or a filter | the same; AC-16 and AC-17 |
| Rows are dropped after the helper, and the total still counts them, on any route, also an admin one | `items` only from `tablePage` and `item` cannot drop a row, so it does not compile (AC-5); on a list of an owner also the walk (AC-23) |
| Rows of one call beside the total of another, a spread of `total` with another `count`, or `items` changed in place (`splice`) | these compile; on a list of an owner the walk sees it, on an admin route the reviewer, who sees two calls or a result that is not returned as it is |
| A handler without an owner condition | RLS, for both halves; AC-11 |
| Searching on a field the answer does not show turns the total into a yes or no about that field | the sentence in both golden paths and the reviewer; no check sees it. A cursor list has the same risk today |
| Page number as a way to make the server work hard | `page` up to 10,000, offset below 10,000, count to 10,001; AC-1 and AC-12 |
| Text of the user in SQL | `page` and `limit` are numbers after parsing and go in as parameters; `sort` only picks a key of `orderBy`; `q` through `containsPattern` as today |
| A table that the suite takes for something else | the kind follows from the contract, and what fits no kind is red; AC-20 to AC-22 |
| Somebody makes `items` or `total` by hand with `unsafeCast` | on a list of an owner the walk sees a wrong total; on an admin route the reviewer sees the `unsafeCast` with its reason |

Not covered, on a route that is no list of an owner: a count under another name; `items` beside a handmade `total` without `page`, `cursor` or `limit` in the input; a paged list whose rows have another name than `items`; a paged `POST` whose answer cannot be read. The suite cannot tell what a number means. On every route: that a sort order gives the order its name promises; that is for the tests of the app.

## Choices

| Question | Taken | Why |
|---|---|---|
| One option on `defineListSearch`, or a second function | a second function, on the same parts | A list must have `cursorKeys` and gives `encodeCursor`. With an option both would be there for a table and mean nothing, or every type would get a condition, in the file whose behaviour must not change. Now a cursor on a table does not compile. It costs one small file. |
| How the count gets the same conditions | the helper builds both | A convention, or a check that compares two queries, can be forgotten or misread. |
| One statement, or first the count and then the rows | one | A row deleted in between cannot give an empty last page, and R-ARCH-06 asks for no queries after each other. |
| Page above the last one | the last one, from the database | Decided by the owner. The highest `page` does not depend on `pageSize`, so that a saved link stays valid when an app changes `pageSize`. |
| The row limit as a value in the inner query | yes | With a limit that is only known while running, the planner guesses a tenth of the table and may sort all of it. |
| A choice of rows per page for the user, later | possible without a rebuild | The API has `limit` and the answer says `pageSize`. A later choice adds `limit` to the web schema and changes no route. |
| May the API take a smaller number of rows (`limit`), while no screen and no link can | yes, as the lists do | The owner decided that the app sets the number, never the user; a link still shows everyone the same page. Who calls the API by hand gets fewer rows, never more, and only their own. Without it the suite needs 26 rows per person for a second page, which runs into the write limit and unique fields. Taken as recommended; the owner can turn it back at this PR. |
| May the suite refuse two things that can be harmless: an extra field in the answer of a "Load more" list, and a table classified as `own-account` (such as own sessions) | yes, both | No total can then slip into a list unseen. Neither exists in the template; an app that needs one gets a clear message and adds a test for it. Taken as recommended; the owner can turn it back at this PR. |
| When a `total` in an answer makes a route a table | only with `items` and a way to page in the input, or with an object of the kit | An order with its lines as `items` and a `total` in cents is no table. |
| Where the helper stands | `src/core/api/db/table-page.ts`, one name more on the list of R-LAYER-06 | No place leaves every rule as it is and is also right. Of the folders that may build SQL, `account`, `jobs` and `privacy` are about something else, and `index.ts` opens the database when it is loaded. The file opens no connection, as `audit.ts` and `integration-switch.ts`, which are on the list for the same reason; AC-26 proves that the rest stays closed. Not decided by the owner: chosen while building, and the owner can turn it back at this PR. |
| A lint rule against `offset` in a route | no | The type and the suite already cover it. |
| An ADR | no | No provider, auth model, money or integration. |

## Reuse and UX

- Existing: `containsPattern`, `unsafeCast`, `assert`, the schema parts of `list-search.ts`, the probe and the walk of the suite.
- States per screen, focus and text: n/a — no screen. Piece 10 shows "more than" and the range.
- No new hook in `queries.ts`; `useListSearch` does not know the table yet (piece 10).

## Acceptance criteria

The contract:

- **table-pages/AC-1** — Given `defineTableSearch` with `pageSize: 25`, when the API input is checked, then `page` is taken as a number or text from 1 to 10,000 and is 1 when missing, `limit` from 1 to 25 and is 25 when missing; `0`, `-1`, `1.5`, `10001`, `1e309`, the empty text and `abc` as `page` are refused, and so are `cursor` and any other unknown field. Test: `src/core/shared/table-search.test.ts`
- **table-pages/AC-2** — Given a `pageSize` that is missing, 0, a fraction, a text or above `MAX_PAGE_SIZE`, or a filter named `q`, `sort`, `cursor`, `limit` or `page`, when `defineTableSearch` is called, then it throws with a message that names the cause. Test: `src/core/shared/table-search.test.ts`
- **table-pages/AC-3** — Given the web schema of a table, then `page` 3 and `"3"` both give 3, page 1 and every value that AC-1 refuses leave `page` out without an error, `q`, filters and `sort` do what they do on a list, and `limit` is never in the result. Test: `src/core/shared/table-search.test.ts`
- **table-pages/AC-4** — Given `defineListSearch`, then `page` is still an unknown field for the API and a filter named `page` still works. Test: `src/core/shared/list-search-page-field.test.ts`
- **table-pages/AC-5** — Given a route with `tablePageSchema` as output, then a handler that returns the result of `tablePage` unchanged compiles, and each of these is a type error: `total` as a number, `total` as its own `{ count, more }`, and `items` after `filter`, after `map` and as a new list. A sort order of the contract that `orderBy` leaves out is a type error too. Test: `src/core/api/db/table-page-types.test.ts`
- **table-pages/AC-26** — Given the layer rules, then a file in `src/api` and one in `src/core/api/account` may import `src/core/api/db/table-page.ts`, and every other file of that folder that was refused still is; the test reads those files from the folder, not from a list. Test: `test/rails/depcruise.test.ts`

The helper, on the real database. The test makes its own tables with `openProbeDb` and `templateStatements` (`test/security/fixtures.ts`): an `owner_id` on every row with the RLS of the generator, plus the columns the test needs (a text, a sort column that may be empty, a kind), in a transaction that rolls back.

- **table-pages/AC-6** — Given rows of which some share the value in the sort column and some have none, when every page is asked in turn, ascending and descending, then each row comes exactly once, in the order asked with `key` last in the same direction, the empty values last when ascending and first when descending, and every page has the same total. Each direction has its own test. Test: `test/data-path/table-page.int.test.ts`
- **table-pages/AC-7** — Given 5 rows and 2 per page, then page 3 gives the last row, page 4 and page 10,000 give that same answer with `page: 3`, and without any match every page gives no items, `page: 1` and `{ count: 0, more: false }`. Test: `test/data-path/table-page.int.test.ts`
- **table-pages/AC-8** — Given exactly 10,000 matching rows, then the total is `{ count: 10000, more: false }`; given one more, `{ count: 10000, more: true }`; with 30 per page the last page is 334 and holds the rows 9,991 to 10,000, and no page gives a later row. Test: `test/data-path/table-page.int.test.ts`
- **table-pages/AC-9** — Given a search and a filter that each leave out rows, and a `from` with a join that leaves out rows, then the total equals the number of rows over all pages, for each of the three apart and together. Test: `test/data-path/table-page.int.test.ts`
- **table-pages/AC-10** — Given a `from` that is a table and a `key` that is not its primary key of one column, a unique column included, when the helper is called, then it fails before a query is sent. Test: `test/data-path/table-page.int.test.ts`
- **table-pages/AC-11** — Given a handler without any owner condition and rows of two users under RLS, then each user gets a total of only the own rows. Test: `test/data-path/table-page.int.test.ts`
- **table-pages/AC-12** — Given a table with 50,000 rows of one user and none of others, an index on owner, sort column and `key`, `analyze` after the insert, and parallel workers off for the transaction, then the rows read by one call (the difference before and after it of `seq_tup_read` plus `idx_tup_fetch` in `pg_stat_xact_user_tables`) are at most 10,026 for page 1 with 25 per page (10,001 for the count, 25 for the page) and at most 20,001 for page 10,000. Test: `test/data-path/table-page.int.test.ts`

The route and the suite:

- **table-pages/AC-13** — Given the table route of the probe, when it is called with each `page` that AC-1 refuses, then the answer is 400 `VALIDATION`; with `?page=2&page=abc` it is page 2, and with `?page=abc&page=2` it is `VALIDATION`. Test: `test/security/table-suite.int.test.ts`
- **table-pages/AC-14** — Given the correct table route of the probe, then the suite reports no problem, and it has sent `limit: 1`, a second page, every sort order, every filter value, `q` and page 10,000, with at most 30 list requests per person for two sort orders and one filter of two values. Test: `test/security/table-suite.int.test.ts`
- **table-pages/AC-15** — Given a table route whose rows are only the own ones but whose own count, without the condition on the owner and under a policy that lets those rows through, also counts a row of someone else, then the suite reports the total. Test: `test/security/table-suite.int.test.ts`
- **table-pages/AC-23** — Given a table route that drops the rows of someone else from `items` after `tablePage`, past the type with `unsafeCast`, under that same policy, then the suite reports the total. Test: `test/security/table-suite.int.test.ts`
- **table-pages/AC-16** — Given a table route whose count skips the search, then the suite reports it. Test: `test/security/table-suite.int.test.ts`
- **table-pages/AC-17** — Given a table route whose count skips the filter, then the suite reports it and names the filter. Test: `test/security/table-suite.int.test.ts`
- **table-pages/AC-24** — Given a table route with a filter of which no value leaves out a row, or no value finds one, then the suite reports that this filter was not proven. Test: `test/security/table-suite.int.test.ts`
- **table-pages/AC-18** — Given a table route that shows a row of someone else on a later page only, then the suite reports it. Test: `test/security/table-suite.int.test.ts`
- **table-pages/AC-25** — Given a table route that always gives the rows of page 1, with the page asked for as `page` in the answer, then the suite reports the repeated row. Test: `test/security/table-suite.int.test.ts`
- **table-pages/AC-19** — Given a table route that answers a page after the last one with no items, then the suite reports it. Test: `test/security/table-suite.int.test.ts`
- **table-pages/AC-20** — Given a list contract from the last row of the table "Which kind of list", then each of its forms gives a problem with the name of the route and the field, before any request, each form with a test of its own; a contract with neither `limit` nor `page` keeps the text of `suitecontract/AC-5`. Test: `test/security/table-suite.int.test.ts`
- **table-pages/AC-21** — Given a cursor list whose answer holds a field beside `items` and `nextCursor`, then the suite reports that field. Test: `test/security/table-suite.int.test.ts`
- **table-pages/AC-22** — Given `tableContractProblems` on a registry with a table of the kit classified as `owner` with `list` and one as `admin`, then there is no problem; nor for a detail route with its own `total` in cents, one with `items` beside that `total`, a route with a `page` of its own and no `total`, a change with a field `limit` that answers nothing, or a `GET` with a `limit` that answers a bare array. A paged list with a `total` made by hand, a paged `GET` whose answer cannot be read, a table of the kit without the other half, and one classified as `own-account` or as another action each give one problem with the label of the route, each with a test of its own; and the real registry gives none. Test: `test/security/table-suite.int.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A row is added while the user pages | it may shift, and a row may show on two pages; accepted by the owner | n/a |
| Rows are deleted while the user pages | the last page that exists | n/a |
| More than 10,000 matches | total "more than", no page after row 10,000; the user searches narrower | n/a |
| An app changes `pageSize` | saved links stay valid and may show other rows | n/a |
| Empty values in a sort column | PostgreSQL puts them last ascending and first descending; no row is lost, unlike with a cursor | n/a |
| A small app with 3 rows | one page, total 3; no index needed | n/a |
| A search that takes longer than 5 seconds | ends as every slow query does today | as today |
| A table and a "Load more" list on the same resource | two routes; the suite takes one list per resource and reports two, as today | n/a |

## Also affects

- `docs/framework.md`: R-CODE-09, with the text of design 5. The only place with the old text: `git grep -n -F -e 'R-CODE-09'` gives that line and the design track.
- R-LAYER-06 in `docs/framework.md` and its copy in `.claude/rules/database.md`, and one name in the list of `db-only-via-index` in `.dependency-cruiser.mjs` (which goes to the apps with the next update): a layer rule, so a safeguard, that the owner lands. Its copy `starter/.dependency-cruiser.mjs` is made again by its own command (`scripts/kit/starter-overlays.mjs`), not edited. With it a fixture in `test/rails/fixtures/depcruise/`.
- `docs/golden-path.md` and `starter/docs/golden-path.md`: the steps on contract, route and screen; "a plain `Table` only for a fixed table without pagination" stays true until piece 10.
- `.claude/rules/api.md`: one line under "How (not a norm)" on `tablePage`. An owner path, and an agent instruction.
- `src/core/shared/limits.ts`: `MAX_TABLE_ROWS`; an app that already has that name in its `limits.ts` goes red (`invalidAppLimits`), so the changelog says it.
- `test/security/checks.ts`, `test/security/probe-owner.ts`: gate paths, changed in the test step by the tester. `test/security/ownership.int.test.ts` calls `tableContractProblems` on the real registry beside the classification.
- No existing test changes its expectation. The living specs `suite-volgt-contract` (AC-5, AC-6, AC-18), `lijstpagina` and `security-suite` stay true.
- Lint rail `list-query` (`eslint.config.js:475`): unchanged. The new helper lies outside its folders, and `containsPattern` stays the only way to escape.
- Starter manifest `.kit/starter.json`: unchanged. `src/core/**`, `test/security/**` and `test/data-path/**` go along and have the class `kit`; `test/scripts/starter-manifest.test.ts` proves it.
- Changelog fragment `docs/template-changelog.d/claude-table-pages.md`, kind `added`, with under "When updating": a cursor list with a field beside `items` and `nextCursor` makes the suite red, a paged list with a `total` of the app's own does too, on any route, and the name `MAX_TABLE_ROWS`.
- `check:migrations`, `check:secdef`, pgTAP, permission tests, `ctx.audit`: n/a — no migration, function, permission or change of data.
- Until piece 10 the account list, the file list and the output of `pnpm new:resource` still have "Load more" on a table, against the new text. No release goes to the starter in between (design track, "Releases to the starter").

## Out of scope

- The account list, the file list, the output of `new:resource`, and every screen, component and hook: piece 10.
- A choice of rows per page for the user, a jump to a row, an estimated total above 10,000, a total on a cursor list.
- Filters that are no fixed choice, such as a date from and to. The suite is red on them until it knows how to test them.
- An index in the template of the generator, and `pg_trgm`.

## Test plan

1. The developer first adds the new modules with their final signatures and no behaviour, so that tests compile and fail on an assertion.
2. The tester writes the unit and layer tests (AC-1 to AC-5, AC-26), the integration tests of the helper (AC-6 to AC-12) and the suite with probe and planted faults (AC-13 to AC-25), each planted fault first seen red without its check. AC-8 and AC-12 make their rows with `generate_series` in the transaction that rolls back.
3. `src/core/shared/list-search*.test.ts`, `src/core/api/route/list-query.test.ts`, `src/core/api/account/accounts-*.test.ts` and `test/security/suite-contract.int.test.ts` run unchanged and green: the proof that lists did not change.
4. `pnpm test:db`, `pnpm typecheck`, `pnpm lint`, `pnpm ratchet`, and in the PR the output of `explain (analyze)` of page 1 and page 10,000 on the 50,000 rows of AC-12.

## Open questions

None. Three choices were made without the owner, who can turn them back at this PR: `limit` in the API, the two refusals of the suite, and the place of the helper with one name more in R-LAYER-06 (all under "Choices").
