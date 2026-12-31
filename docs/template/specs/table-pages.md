---
status: proposed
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
- `limit`: as on a list, a whole number from 1 to the `pageSize` of the contract, default `pageSize`. It is not in the web schema (OV-1).

## Integration

n/a — no external service.

## Copy the shape of

- `src/core/shared/list-search.ts` — one definition with a strict `api` schema and a forgiving `web` schema, and refusing a wrong config when the contract loads
- `src/core/api/route/list-query.ts` — a helper for list routes in core, with `AppError`
- `src/core/shared/cursor.ts` — `pageSchema`, the answer of a list as a strict schema
- `src/core/api/account/accounts.ts` — conditions as a list of SQL parts, and `parse` of each row
- `test/security/suite-contract.int.test.ts` — variants of the probe list, and recording what the suite sends
- `src/core/api/route/audit.int.test.ts` — an integration test beside a helper in core

## Design

### 1. The contract: a second function beside `defineListSearch`

New file `src/core/shared/table-search.ts`.

- `defineTableSearch({ sorts, filters, pageSize })` gives `{ api, web, defaultSort, pageSize }`. `pageSize` is required, a whole number from 1 to `MAX_PAGE_SIZE`, and stands in `limits.ts` of the app as today. There is no `cursorKeys` and no `encodeCursor`: a table has no cursor.
- `api` (strict): `q`, the filters and `sort` exactly as a list has them, plus `page` and `limit`. `cursor` is an unknown field, so `VALIDATION`.
- `web`: `q`, the filters and `sort` as a list, plus `page`. Page 1 is not in the address; an invalid `page` is dropped, so it opens page 1. A number and its text (`3` and `"3"`) are the same page.
- A filter named `q`, `sort`, `cursor`, `limit` or `page` throws when the contract loads.
- `tablePageSchema(item)` gives the strict answer `{ items, page, pageSize, total }`. `total` is `{ count, more }`: `count` a whole number from 0 to 10,000, `more` true when there are more than those. "More than 10,000" is `{ count: 10000, more: true }`.
- `total` has a type of its own (a zod brand on input and output) that only `tablePage` makes. A handler that fills in a number, or its own `{ count, more }`, does not compile.
- `src/core/shared/list-search.ts` lends its parts for `q`, filters, `sort` and `limit` to the new file. What `defineListSearch` accepts, refuses and gives back stays the same, also a list with a filter named `page`; its existing tests stay green unchanged.
- `src/core/shared/limits.ts` gets `MAX_TABLE_ROWS = 10_000`: the highest count, the last row one can page to, and the highest `page`.

### 2. The server: one helper that gives rows and total

New file `src/core/api/route/table-page.ts`.

```ts
tablePage(tx, {
  input,    // the parsed input of the contract: sort, page, limit
  from,     // a table, a view or a subquery (a join goes in the subquery)
  select,   // the columns of a row
  where,    // one list of conditions: search and filters
  orderBy,  // per sort order of the contract its columns; a missing one does not compile
  key,      // the unique column that ends every order
}) // → { items, page, pageSize, total }
```

- **One `from` and one `where`.** They go into the rows and into the count, by the helper. There is no second place to give a condition, and no option for a count of one's own. A join that drops or doubles rows stands in `from`, so it counts too.
- **One statement**, so rows and total come from the same moment and it costs one round trip (R-ARCH-06):
  - the count: `count(*)` over `select 1 from <from> where <where> limit 10001`;
  - the rows: `<from>` and `<where>` in the order, with as limit the number `least(page * limit, 10000)`, filled in as a value, so that the planner knows it; around it the offset and the limit of the page;
  - the offset follows from the count, in the statement itself: the page asked for, or the last page that exists.
- No rows means that nothing matches: page 1, `{ count: 0, more: false }`.
- The last page stops at row 10,000, also when `limit` does not divide 10,000.
- `key` always goes last in the order. On a table it must be a primary key or a unique column, otherwise `assert` fails (`INTERNAL_ERROR`, at the first request, so in the first test). On a view or subquery the database does not tell; there the suite and the reviewer look.
- `pageSize` in the answer is the number of rows used, so that a screen with an older contract in memory still shows the right range.
- The handler turns rows into items (`items.map(…)`) and passes the rest on. Dropping items after the helper is wrong: the total would still count them. The suite sees it.

### 3. What is counted, and what it costs

- Counted are the rows that RLS lets this user see and that match search and filters. The count stops at row 10,001.
- The offset is never above 9,999. No page number makes a query heavier than page 10,000 with one row per page.
- **What the limit does not bound:** rows that are looked at and do not match. A search that hits little reads every row this user may see, as on a cursor list today. For own rows that is the size of one user's data. For a role that sees a whole large table, `%text%` needs an index of another kind (`pg_trgm`, an extension, so an ADR per app). `statement_timeout` of 5 seconds ends what is left (`db/init/01-roles.sql:24`).
- A large table needs, per sort order, an index in that order, for example `(owner_id, created_at desc, id desc)`. The golden path says so; the generator makes only `owner_id` today, and piece 10 looks at that.
- Per request one statement, in the rate limit `read`.

### 4. The security suite

New file `test/security/table-checks.ts`, called by `ownerApiProblems` in `test/security/checks.ts` for the route with action `list`.

**Which kind of list.** The contract decides, before the first request:

| Contract of the list route | What the suite does |
|---|---|
| input has `limit` and no `page`, output has no `total` | the cursor list, as today |
| input has `page` and `limit` of `defineTableSearch`, output has `total` of `tablePageSchema` | the table check below |
| neither | the problem of today, with its text unchanged |
| `page` or `total` that is not of the kit, only one of the two, `cursor` beside `page`, or an input field other than `q`, `sort`, `page`, `limit` and optional choice filters | a problem that names the route and the field |

"Of the kit" is a comparison with the schema objects of the kit, not with their shape. `ContractRoute` therefore also gets the `output`.

**A cursor list may not hide a total.** Its answer must hold exactly `items` and `nextCursor`; another field is a problem (OV-2).

**The whole registry.** `tableContractProblems(routes, classification)` looks at every route, also those that are not a list of an owner: a contract with `page` or `total` must have both, of the kit, and must be classified as `owner` with action `list`, or as `admin`. Any other class is a problem (OV-2). For `admin` the proof of who sees what is the pgTAP test of its view or policy, as today; the total cannot differ there as only `tablePage` makes it.

**The table check.** With A and B, two different rows each, and `limit: 1`. A walk asks page 1, 2, … until the answer gives another page than asked, or no items; it does not trust the total to stop, and has the ceiling of today (`MAX_PAGES`). On every walk: each page has at most one row, no row comes twice, the total is the same on every page, `more` is false, and `total.count` equals the number of rows of the walk. Then:

| Walk | Must hold |
|---|---|
| A and B, without search, in every sort order | exactly the own two rows, so total 2 |
| B, with `q` equal to a value of A | no row of A |
| A, with that `q` | finds the row of A, otherwise the walk proves nothing (as today) |
| A, with `q` = `%` and `_` | exactly the second row, so total 1; a count that skips the search says 2 |
| B, per filter and per value | rows and total equal; at least one value of each filter leaves out a row, otherwise a problem that asks for other samples |
| B, page 10,000 | the last page of B: the same answer as asking that page |

The checks on read, update, delete and spoofing run as today, with the rows of A read through this walk.

**Many tables.** A table costs A and B about 20 reads each, a cursor list about half of that, and one person may do 300 per minute. Today A and B are the same two accounts for every resource (`test/security/fixtures.ts:510`), so an app with a dozen tables could turn red on the rate limit. `test/security/ownership.int.test.ts` therefore makes its fixtures anew per resource.

**The probe.** `test/security/probe-owner.ts` gets a table variant of the probe list, made with `defineTableSearch` and `tablePage` as an app would, with search and one filter with two values, on the existing table. Beside it the planted faults of AC-15 to AC-19. Those use the contract of the kit and get past the type with `unsafeCast`: the leak an agent could really write.

### 5. The rule and the texts

R-CODE-09 becomes, verbatim:

> - **R-CODE-09** Pagination: a list with "Load more" has the cursor contract `{ items, nextCursor }`, the cursor only in the query; a table or data gallery (the same data as blocks) has page numbers, `{ items, page, pageSize, total }` through `defineTableSearch` and `tablePage`, the page in the URL, counted to at most 10,000 rows (fw)

It stands only in `docs/framework.md`; no rules file and no file of the starter repeats it. An app reads it as a step in its golden path, so both golden paths get the same choice in words: which of the two, the functions, one list of conditions, no filtering after the helper, search and filter only on what the answer shows this role, and the index per sort order.

## Threats

| Threat | Stopped by |
|---|---|
| The count has another condition than the rows, so the total tells about rows of others | one `from` and one `where`; `total` only from `tablePage` (type); AC-15 |
| The count skips search or a filter | the same; AC-16 and AC-17 |
| Rows are dropped after the helper, and the total still counts them | the total must equal the rows of the walk; AC-15 |
| A handler without an owner condition | RLS, for both halves; AC-11 |
| Searching on a field the answer does not show turns the total into a yes or no about that field | the sentence in both golden paths and the reviewer; no check sees it. A cursor list has the same risk today |
| Page number as a way to make the server work hard | `page` up to 10,000, offset below 10,000, count to 10,001; AC-1 and AC-12 |
| Text of the user in SQL | `page` and `limit` are numbers after parsing and go in as parameters; `sort` only picks a key of `orderBy`; `q` through `containsPattern` as today |
| A table that the suite takes for something else | the kind follows from the contract, and what fits no kind is red; AC-20 to AC-22 |
| Somebody makes `total` by hand with `unsafeCast` | on a list of an owner the walk sees a wrong total; on an admin route the reviewer sees the `unsafeCast` with its reason |

Not covered: a count in an answer under another name on a route that is no list of an owner. The suite cannot tell what a number means.

## Choices

| Question | Taken | Why |
|---|---|---|
| One option on `defineListSearch`, or a second function | a second function, on the same parts | A list must have `cursorKeys` and gives `encodeCursor`. With an option both would be there for a table and mean nothing, or every type would get a condition, in the file whose behaviour must not change. Now a cursor on a table does not compile. It costs one small file. |
| How the count gets the same conditions | the helper builds both | A convention, or a check that compares two queries, can be forgotten or misread. |
| One statement, or first the count and then the rows | one | A row deleted in between cannot give an empty last page, and R-ARCH-06 asks for no queries after each other. |
| Page above the last one | the last one, from the database | Decided by the owner. The highest `page` does not depend on `pageSize`, so that a saved link stays valid when an app changes `pageSize`. |
| The row limit as a value in the inner query | yes | With a limit that is only known while running, the planner guesses a tenth of the table and may sort all of it. |
| A choice of rows per page for the user, later | possible without a rebuild | The API has `limit` and the answer says `pageSize`. A later choice adds `limit` to the web schema and changes no route. |
| A lint rule against `offset` in a route | no | The type and the suite already cover it. |
| An ADR | no | No provider, auth model, money or integration. |

## Reuse and UX

- Existing: `containsPattern`, `unsafeCast`, `assert`, the schema parts of `list-search.ts`, the probe and the walk of the suite.
- States per screen, focus and text: n/a — no screen. Piece 10 shows "more than" and the range.
- No new hook in `queries.ts`; `useListSearch` does not know the table yet (piece 10).

## Acceptance criteria

The contract:

- **table-pages/AC-1** — Given `defineTableSearch` with `pageSize: 25`, when the API input is checked, then `page` is taken as a number or text from 1 to 10,000 and is 1 when missing, `limit` from 1 to 25 and is 25 when missing; `0`, `-1`, `1.5`, `10001`, `1e309`, the empty text and `abc` as `page` are refused, and so are `cursor` and any other unknown field. Test: `src/core/shared/table-search.test.ts` (new)
- **table-pages/AC-2** — Given a `pageSize` that is missing, 0, a fraction, a text or above `MAX_PAGE_SIZE`, or a filter named `q`, `sort`, `cursor`, `limit` or `page`, when `defineTableSearch` is called, then it throws with a message that names the cause. Test: `src/core/shared/table-search.test.ts` (new)
- **table-pages/AC-3** — Given the web schema of a table, then `page` 3 and `"3"` both give 3, page 1 and every value that AC-1 refuses leave `page` out without an error, `q`, filters and `sort` do what they do on a list, and `limit` is never in the result. Test: `src/core/shared/table-search.test.ts` (new)
- **table-pages/AC-4** — Given `defineListSearch`, then `page` is still an unknown field for the API and a filter named `page` still works. Test: `src/core/shared/list-search-page-field.test.ts` (new)
- **table-pages/AC-5** — Given a route with `tablePageSchema` as output, then a handler that gives `total` as a number or as its own `{ count, more }` is a type error, and the result of `tablePage` with its items replaced is not. Test: `src/core/api/route/table-page-types.test.ts` (new)

The helper, on the real database:

- **table-pages/AC-6** — Given rows with the same value in the sort column, when every page is asked in turn, for each sort order, then each row comes exactly once, in the order asked with `key` as last, and every page has the same total. Test: `src/core/api/route/table-page.int.test.ts` (new)
- **table-pages/AC-7** — Given 5 rows and 2 per page, then page 3 gives the last row, page 4 and page 10,000 give that same answer with `page: 3`, and without any match every page gives no items, `page: 1` and `{ count: 0, more: false }`. Test: `src/core/api/route/table-page.int.test.ts` (new)
- **table-pages/AC-8** — Given exactly 10,000 matching rows, then the total is `{ count: 10000, more: false }`; given one more, `{ count: 10000, more: true }`; with 30 per page the last page is 334 and holds the rows 9,991 to 10,000, and no page gives a later row. Test: `src/core/api/route/table-page.int.test.ts` (new)
- **table-pages/AC-9** — Given a search and a filter that each leave out rows, and a `from` with a join that leaves out rows, then the total equals the number of rows over all pages, for each of the three apart and together. Test: `src/core/api/route/table-page.int.test.ts` (new)
- **table-pages/AC-10** — Given a `key` on a table that is neither primary key nor unique, when the helper is called, then it fails before a query is sent. Test: `src/core/api/route/table-page.int.test.ts` (new)
- **table-pages/AC-11** — Given a handler without any owner condition and rows of two users under RLS, then each user gets a total of only the own rows. Test: `src/core/api/route/table-page.int.test.ts` (new)
- **table-pages/AC-12** — Given 50,000 rows of one user with an index in the sort order, and 25 per page, then the counters of PostgreSQL for this transaction (`pg_stat_xact_user_tables`) show at most 10,026 rows read for page 1 (10,001 for the count, 25 for the page) and at most 20,001 for page 10,000. Test: `src/core/api/route/table-page.int.test.ts` (new)

The route and the suite:

- **table-pages/AC-13** — Given the table route of the probe, when it is called with each `page` that AC-1 refuses, then the answer is 400 `VALIDATION`; with `?page=2&page=abc` it is page 2, and with `?page=abc&page=2` it is `VALIDATION`. Test: `test/security/table-suite.int.test.ts` (new)
- **table-pages/AC-14** — Given the correct table route of the probe, then the suite reports no problem, and it has sent `limit: 1`, a second page, every sort order, every filter value, `q` and page 10,000, with at most 30 list requests per person for two sort orders and one filter of two values. Test: `test/security/table-suite.int.test.ts` (new)
- **table-pages/AC-15** — Given a table route whose rows are only the own ones but whose total also counts a row of someone else, with a policy that lets those rows through or because items are dropped after the helper, then the suite reports the total, for each of the two. Test: `test/security/table-suite.int.test.ts` (new)
- **table-pages/AC-16** — Given a table route whose count skips the search, then the suite reports it. Test: `test/security/table-suite.int.test.ts` (new)
- **table-pages/AC-17** — Given a table route whose count skips the filter, then the suite reports it and names the filter; given a filter of which no value leaves out a row, then the suite reports that the filter was not proven. Test: `test/security/table-suite.int.test.ts` (new)
- **table-pages/AC-18** — Given a table route that shows a row of someone else on a later page only, then the suite reports it; given one that ignores `page`, it reports the repeated row. Test: `test/security/table-suite.int.test.ts` (new)
- **table-pages/AC-19** — Given a table route that answers a page after the last one with no items, then the suite reports it. Test: `test/security/table-suite.int.test.ts` (new)
- **table-pages/AC-20** — Given a list contract from the last row of the table "Which kind of list", then each of its forms gives a problem with the name of the route and the field, before any request; a contract with neither `limit` nor `page` keeps the text of `suitecontract/AC-5`. Test: `test/security/table-suite.int.test.ts` (new)
- **table-pages/AC-21** — Given a cursor list whose answer holds a field beside `items` and `nextCursor`, then the suite reports that field. Test: `test/security/table-suite.int.test.ts` (new)
- **table-pages/AC-22** — Given `tableContractProblems` on a registry with a table of the kit classified as `owner` with `list` and one as `admin`, then there is no problem; with a `page` or `total` made by hand, or a table classified as `own-account` or as another action, there is one per route with its label; and the real registry gives none. Test: `test/security/table-suite.int.test.ts` (new)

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
- `docs/golden-path.md` and `starter/docs/golden-path.md`: the steps on contract, route and screen; "a plain `Table` only for a fixed table without pagination" stays true until piece 10.
- `.claude/rules/api.md`: one line under "How (not a norm)" on `tablePage`. An owner path, and an agent instruction.
- `src/core/shared/limits.ts`: `MAX_TABLE_ROWS`; an app that already has that name in its `limits.ts` goes red (`invalidAppLimits`), so the changelog says it.
- `test/security/checks.ts`, `test/security/probe-owner.ts`: gate paths, changed in the test step by the tester. `test/security/ownership.int.test.ts` calls `tableContractProblems` on the real registry beside the classification.
- No existing test changes its expectation. The living specs `suite-volgt-contract` (AC-5, AC-6, AC-18), `lijstpagina` and `security-suite` stay true.
- Lint rail `list-query` (`eslint.config.js:475`): unchanged. The new helper lies outside its folders, and `containsPattern` stays the only way to escape.
- Starter manifest `.kit/starter.json`: unchanged. `src/core/**` and `test/security/**` go along and have the class `kit`; `test/scripts/starter-manifest.test.ts` proves it.
- Changelog fragment `docs/template-changelog.d/claude-table-pages.md`, kind `added`, with under "When updating": a cursor list with a field beside `items` and `nextCursor` makes the suite red, and the name `MAX_TABLE_ROWS`.
- `check:migrations`, `check:secdef`, pgTAP, permission tests, `ctx.audit`: n/a — no migration, function, permission or change of data.
- Until piece 10 the account list, the file list and the output of `pnpm new:resource` still have "Load more" on a table, against the new text. No release goes to the starter in between (design track, "Releases to the starter").

## Out of scope

- The account list, the file list, the output of `new:resource`, and every screen, component and hook: piece 10.
- A choice of rows per page for the user, a jump to a row, an estimated total above 10,000, a total on a cursor list.
- Filters that are no fixed choice, such as a date from and to. The suite is red on them until it knows how to test them.
- An index in the template of the generator, and `pg_trgm`.

## Test plan

1. The developer first adds the new modules with their final signatures and no behaviour, so that tests compile and fail on an assertion.
2. The tester writes the unit tests (AC-1 to AC-5), the integration tests of the helper (AC-6 to AC-12) and the suite with probe and planted faults (AC-13 to AC-22), each planted fault first seen red without its check. AC-8 and AC-12 make their rows with `generate_series` in the transaction that rolls back.
3. `src/core/shared/list-search*.test.ts`, `src/core/api/route/list-query.test.ts`, `src/core/api/account/accounts-*.test.ts` and `test/security/suite-contract.int.test.ts` run unchanged and green: the proof that lists did not change.
4. `pnpm test:db`, `pnpm typecheck`, `pnpm lint`, `pnpm ratchet`, and in the PR the output of `explain (analyze)` of page 1 and page 10,000 on the 50,000 rows of AC-12.

## Open questions

- **OV-1** — May the API take a smaller number of rows (`limit`), while no screen and no link can? The owner decided that the app sets the number, never the user. The lists do this today: the API takes `limit` up to the number of the contract, the address never has it. Someone who calls the API by hand gets fewer rows per page, never more, and only their own. Without it the suite cannot reach a second page of a real table: it would have to make 26 rows per person, which runs into the rate limit for writing and into unique fields. Recommendation: yes, as the lists do; a link still shows everyone the same page, and a later choice for the user is then a small addition.
- **OV-2** — May the suite refuse two things that can be harmless? One: a list with "Load more" whose answer holds an extra field, such as "may add". Two: a table of things of the own account that is not registered with an owner, such as own sessions. Neither exists in the template today. Recommendation: refuse both; a total under any name then cannot slip into a list unseen, and an app that needs one of the two gets a clear message and adds a test for it.
