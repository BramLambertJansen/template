---
status: approved # #671
namespace: lijstpagina
---

# List page: search, filter and sort in the URL

> Approved by the agent under the owner's mandate (2026-10-11). Every open question was decided according to the
> recommendation given with it; see the removed review `2026-10-11-keuzes-agent` (git history). The owner confirmed this (2026-11-23).

Omit no heading; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

## Goal

One pattern for list pages: search, filter and sort live in the search params (TanStack Router `validateSearch`), work on the
cursor contract (`src/core/shared/cursor.ts`) and `Table`; first on `/admin/accounts`, then in the templates of `pnpm new:resource` (roadmap phase 1, part 3f).

## Roles and who sees what

| Role | Sees | May |
|---|---|---|
| `admin` (MFA) | `/admin/accounts` with a search field, filters "Rol" and "Status" and "Sorteren" | search, filter, sort, share the URL or save it as a bookmark |
| `user` | unchanged: no access to `/admin/accounts` (`FORBIDDEN`) | — |
| app with `new:resource` | a list with a search field and sorting (filters per spec of the resource) | — |

- The search params are UI state, not authorization: the API validates the same values again, RLS determines which rows exist.
- A shared URL shows the recipient only what their own rights allow.

## Data changes (with grants)

- **No migration** for the pattern. Search and sort on `app.accounts` run over the existing view (`security_barrier`: the filter
  `app.is_mfa_admin()` always comes before the search filter).
- No index in this spec: an account list is small, and an index on `better_auth."user"` (e.g. `pg_trgm`) needs an extension and an ADR (OV-4).
- Spec [accountbeheer-uitbreiding](accountbeheer-uitbreiding.md) adds status `blocked`; the status filter takes the values from the contract.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|
| GET | `/api/accounts?q=&role=&status=&sort=&cursor=` → `{ items, nextCursor }` | `accounts:read` (unchanged) | `VALIDATION`, `FORBIDDEN`, `MFA_REQUIRED` |

- **Shared schema** in core: `defineListSearch({ sorts, filters, cursorKeys })` (`src/core/shared/list-search.ts`) makes one zod object with `q`
  (`trim`, 1..`MAX_SEARCH_LENGTH`, empty = gone, NUL refused), the filters (each a `z.enum` from the contract) and `sort` (enum, with a default). The contracts
  use it `.strict()` as input (invalid → `VALIDATION`); the web route uses it with `.catch()` per field in `validateSearch` (invalid →
  default value, no error page) and does not write default values into the URL.
- **Accounts:** `accountsSearch = defineListSearch({ sorts: ['newest', 'oldest', 'name-asc', 'name-desc'], filters: { role: roles.names, status: STATUSES },
  cursorKeys })`, default `newest`. `q` searches case-insensitively in name and email address (`ilike`, `%`, `_` and `\` escaped). Sorting
  `name-asc`/`name-desc` on `(lower(name), id)`, `newest`/`oldest` on `(createdAt, id)`. The sort values are English (ADR 0116, glossary,
  row "sort values"); the old values `nieuwste`, `oudste`, `naam-az` and `naam-za` no longer exist, without an alias (OV-10).
- **Cursor bound to the sorting:** the cursor is `encodeCursor([sort, …sleutel])`; `decodeCursor` with a tuple per sorting. A cursor of a
  different sorting or with a different key type gives `VALIDATION`. Search and filter values are in the query key of TanStack Query: every change
  starts at the first page. The page size stays `ACCOUNTS_PAGE_SIZE`.
- **Page size in the contract** (spec `suite-volgt-contract`): `defineListSearch({ …, pageSize })` gives the API input a field
  `limit` from 1 up to and including `pageSize` (default `pageSize`), not in the URL; without `pageSize`, `limit` is an unknown field. A list from
  `pnpm new:resource` passes `pageSize: <NAAM>_PAGE_SIZE`, so that the security suite tests the cursor with `limit: 1`; the
  accounts list passes no `pageSize`.
- **Cursor budget** (lesson #411): a cursor is never longer than `MAX_CURSOR_LENGTH` (4096, `src/core/shared/limits.ts`). `pageQuery` and
  `defineListSearch` refuse a longer one (`VALIDATION`); `encodeCursor` requires with `assert()` that it fits within it (otherwise `INTERNAL_ERROR`, logged).
  So the server never silently returns a `nextCursor` that its own input refuses. `maxCursorLength(maxLengths)` computes the longest possible cursor
  from the maximum UTF-16 length per key part: each unit becomes at most 6 bytes in JSON (`\u0001`, lone surrogate), base64url makes it ×4/3.
  Why 4096: well above every key from the template and far below Node's header limit (16 KiB); the limit therefore stays bounded, and a separate
  value per list (like the earlier 500) can no longer drift from the key.
- **Key budget enforced** (lesson #444): `cursorKeys` is mandatory and gives per sorting a non-empty tuple with the maximum UTF-16 length
  of each key part after the sort name, e.g. `{ newest: [MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH] }`. The type requires exactly one entry per sorting
  (missing or extra = type error). At definition `defineListSearch` throws an `Error` if `maxCursorLength([sort.length, ...lengtes])` is greater than
  `MAX_CURSOR_LENGTH` (the message names the sorting and the computed length; exactly at the limit is allowed); also without types (JS) it throws on a missing
  or extra entry and on a length that is not an integer ≥ 0. The result gets `encodeCursor(sort, parts)`: `assert()` on the number of parts
  from the declaration (otherwise `AssertionError` → `INTERNAL_ERROR`), then the core `encodeCursor([sort, ...parts])`. Routes use it instead of
  the separate `encodeCursor`; the assert on `MAX_CURSOR_LENGTH` in core stays the backstop.
- **Limit `MAX_TIMESTAMP_LENGTH` = 48** (`src/core/shared/limits.ts`): the ISO text of a `timestamptz` from Postgres (`to_json(...) #>> '{}'`) is in
  the worst case ~40 characters (6-digit year, microseconds, offset with seconds, " BC"); 48 with margin.
- **Accounts `cursorKeys`:** `newest`/`oldest` `[MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH]`; `name-asc`/`name-desc` `[2 * MAX_NAME_LENGTH, MAX_ID_LENGTH]`,
  because the key is `lower(name)` and lowercasing can lengthen a character (İ → i + U+0307). Budget at most 3286 characters (`maxCursorLength([9, 200, 200])`,
  9 is the length of `name-desc`).
  `src/core/api/account/accounts.ts` uses `accountsSearch.encodeCursor(sort, [...])`. Generator: `cursorKeys` for `newest` and `oldest` with
  `[MAX_TIMESTAMP_LENGTH, MAX_ID_LENGTH]`; the route uses `__naamCamel__Search.encodeCursor`.
- **Deduplication:** keyset pagination guarantees nothing if a row changes sort key between two pages (e.g. renamed): it can
  then come back on a later page or be skipped. `useInfiniteQuery` therefore merges the pages with deduplication on `id`
  (first occurrence wins); a skipped row only appears after reloading. Also applies to the generator.
- **Cursor not in the URL** (OV-1): "Meer laden" stays (`useInfiniteQuery`); the URL keeps search, filters and sorting. Framework §5 ("cursor in the
  URL") is adjusted accordingly.
- **List query helpers** (lesson #662): the cursor decoder and the `ilike` escape now exist only locally in `src/api/routes/accounts.ts` (withdrawn)
  (`after()`, `containsPattern()`), and every resource copies them. They come into core once, in `src/core/api/route/list-query.ts`. There and not in
  `src/core/shared/list-search.ts`, because the decoder throws `AppError` (`src/core/api/errors.ts`) and core/shared imports nothing from core/api. The escape
  belongs with SQL and not in the browser bundle, and the route gets one import location. No new extension point and no new error code, only
  the existing `VALIDATION`.
  - `containsPattern(q: string): string` returns `%` + `q` + `%`, where in `q` every `\`, `%` and `_` gets a `\` in front (`ilike` uses `\` as
    the default escape). The function is total: empty input gives `%%`, and the length is `2 + q.length + aantal ge-escapete tekens`.
  - `decodeListCursor(search, { sort, cursor }, parts)`: `search` is the result of `defineListSearch`, `{ sort, cursor }` comes from the parsed
    input, and `parts` is a non-empty tuple of zod schemas for the key parts after the sort name. Without `cursor` it returns `null`. With a
    cursor it decodes with `decodeCursor(cursor, z.tuple([z.literal(sort), ...parts]))` and returns only the parsed key parts, without the
    sort name. The output type is `{ [K in keyof Parts]: z.infer<Parts[K]> } | null`, with
    `Parts extends readonly [z.ZodType, ...z.ZodType[]]`. TypeScript does not infer that type from the spread tuple. Therefore the helper may use
    `unsafeCast(waarde, reden)` at `z.tuple([z.literal(sort), ...parts])` and when cutting off the sort name, never `as` (R-CODE-04).
    A `ZodError` (odd base64, no JSON, different sorting, wrong type or number of parts) becomes `new AppError('VALIDATION')` without `cause`.
    The error is thereby equal to what `src/core/api/account/accounts-cursor.test.ts` now requires (`rejects.toEqual(new AppError('VALIDATION'))`). Every
    other error passes through unchanged, so a bug becomes `INTERNAL_ERROR` and not `VALIDATION`; the current `catch {}` catches everything. Before
    decoding, `assert()` requires that `parts.length` equals `search.cursorKeys[sort].length` (otherwise `AssertionError` → `INTERNAL_ERROR`). So
    decoding and `search.encodeCursor` follow the same declaration. Text key parts containing NUL give `VALIDATION`.
  - Use `listCursorTimestamp` (`src/core/shared/cursor.ts`) for timestamp keys. It accepts ISO datetime strings with `Z` or a numeric offset below 16 hours
    in absolute value, forbids year zero, and caps the length at `MAX_TIMESTAMP_LENGTH`. It preserves the input string and microseconds.
  - `src/core/api/account/accounts.ts` uses both and loses `after()`, `containsPattern()` and the import of `decodeCursor`. Behaviour and error codes of
    `GET /api/accounts` stay the same (AC-25 came later), and `src/core/api/account/accounts-cursor.test.ts` stays green unchanged.
  - **Rail `lijstquery`** (ESLint, `eslint.config.js`, fixtures in `test/rails/eslint.test.ts`; R-DOC-02) applies in `src/api/**/*.ts` outside tests
    (`TESTS` in `eslint.config.js`). Each of these forms gives an error:
    1. An import, re-export (`export { … } from`, `export * from`) or `import()` of a source that matches
       `/(^#core|core)[/]shared[/]cursor[.]ts$/` (alias or relative path). That applies with a named specifier `decodeCursor` or `encodeCursor`,
       with a namespace specifier (`import * as`), with a default specifier, and always for `export *` and `import()`.
       Named imports of `pageSchema`, `pageQuery`, `maxCursorLength` and `listCursorTimestamp` are allowed.
    2. A regex literal whose pattern contains both `%` and `_`.
    3. `RegExp(…)` or `new RegExp(…)` with as first argument a string literal, or a template literal without expressions, that contains both `%`
       and `_`.
    4. `.replace(…)` or `.replaceAll(…)` with as first argument the string literal `%`, `_` or `\`, or a regex literal that contains `%`, `_` or a
       literal `\`, but only if the second argument contains a `\` (string literal, or a template literal with `\` in a fixed part)
       or is a function (arrow or function expression). `naam.replaceAll('_', ' ')` and `slug.replace(/_/g, '-')` are therefore allowed.
    5. A function or variable declaration (`function`, `const`, `let`) with the name `containsPattern` or `decodeListCursor`.

    Message, verbatim: "List query: decode the cursor with decodeListCursor and escape the search term with containsPattern from
    #core/api/route/list-query.ts; make the cursor with search.encodeCursor. No own copy (spec lijstpagina, lesson #662)."

    Also covered are template literals without expressions, as the source of `import()` and as the first argument of `RegExp`. Not covered, and for
    these the review stays the boundary:
    - a template literal with expressions, as source or as pattern;
    - a source path or pattern built up in a variable;
    - an escape in another file or with other characters;
    - a function under another name.

    State before the build PR: outside `src/api/routes/accounts.ts` (withdrawn) there was in `src/api` (without tests) no `.replace` or `.replaceAll` and no regex
    with `%` and `_`, and outside tests only `accounts.ts` imported from `#core/shared/cursor.ts`. After the build PR no file
    in `src/api` does that any more (since AC-25 a route imports `listCursorTimestamp` from it).
    Also not covered: a template literal as the second argument of `.replace` with a `\` in a third or later fixed part, and an import with a
    string name (`import { 'decodeCursor' as d } from …`).
    `src/core/api/account/accounts-cursor.test.ts` imports `encodeCursor` from that file, but as a test falls outside the rail.
  - **Generator:** in `scripts/kit/templates/route.ts.tmpl` the comment sentence "escape `%`, `_` en `\` in `q` voordat je zoekt met ilike"
    (lines 14–15) is replaced by a reference to `decodeListCursor` and `containsPattern` from `#core/api/route/list-query.ts`. The routes stay
    `notImplemented` (R-ROLE-06, step 2 of the workflow). An import that is not used yet would fail on lint; the rail stops a copy
    as soon as the developer builds the route (OV-7). In `scripts/kit/templates/spec.md.tmpl` the escape sentence ("In `q`, `%`, `_` and `\`
    are escaped …", English since spec english-conversion-strings, part Y) stays, because `test/rails/new-resource-lijst.test.ts` (test "escapen van %, _ en \\ bij zoeken") requires that text. That line only
    gets `containsPattern` added, and the cursor line `decodeListCursor`. No other test reads the text of `route.ts.tmpl` literally.
    `test/rails/new-resource.test.ts` and `test/rails/contract-sjabloon-cursor-keys.test.ts` do read other files, but not this sentence.

## Integration

n/a — no external service; only the own API and the own database.

## Copy the shape of

n/a — built before this heading was in the template; the shape follows `docs/gouden-pad.md` (accountbeheer).

## Reuse and UX

- **Existing components:** `Table`, `AsyncView`, `PageHeader`, `Field`, `Input` (`type="search"`), `Select`, `Button`, `Notice`.
  **New in the kit (OV-2):** `ListToolbar` in `src/core/web/ui` — layout block with a search field, zero or more `Select` filters, sorting and "Filters wissen";
  stacks vertically at 375 px; on `/design-system` and in `check:catalogus`. Plus `useListSearch(route)` in `src/core/web/lib` (reading and updating
  the search params; search field with 300 ms debounce and `replace: true`, filters and sorting as a new history step).
- **States per screen:** loading (first time, via `AsyncView`); empty without search or filters ("Nog geen accounts."); empty with search or filters
  (own text plus button "Filters wissen"); error via `AsyncView`; stale: on a new search the previous rows stay
  (`placeholderData`), the table gets `aria-busy="true"` and the status line shows "Bezig met laden…"; "Meer laden" busy: button disabled.
- **All visible text verbatim:**

| Place | Text |
|---|---|
| Search field (accounts) | label "Zoeken"; help text "Zoek op naam of e-mailadres." |
| Filter Rol | label "Rol"; options "Alle rollen", "Gebruiker", "Beheerder" |
| Filter Status | label "Status"; options "Alle statussen", "Actief", "Uitgenodigd" (and "Geblokkeerd" after spec accountbeheer-uitbreiding) |
| Sorting | label "Sorteren"; options "Nieuwste eerst", "Oudste eerst", "Naam A–Z", "Naam Z–A" |
| Clear | button "Filters wissen" (only visible if `q` or a filter is active; clears `q` and filters, the sorting stays) |
| Empty with filters | "Geen accounts gevonden. Pas je zoekopdracht of filters aan." |
| Status line (`aria-live="polite"`) | "{n} accounts getoond." / with more pages "{n} accounts getoond. Er zijn er meer." / while loading "Bezig met laden…" |
| Generator (template) | label "Zoeken"; sorting "Nieuwste eerst", "Oudste eerst"; empty with filters "Niets gevonden. Pas je zoekopdracht aan." |

- **Focus order and keyboard:** search field → filters → sorting → "Filters wissen" → table → "Meer laden". Typing never moves the focus;
  Esc in the search field clears it (native `type="search"`); after "Filters wissen" the focus goes to the search field; after "Meer laden" the focus stays on the button.

## Acceptance criteria

- **lijstpagina/AC-1** — Given an admin on `/admin/accounts`, when they type "gebruiker", then after 300 ms `?q=gebruiker` is in the URL (without
  a new history step) and the table shows only accounts with "gebruiker" in name or email address.
  Test: `e2e/lijstpagina.spec.ts`
- **lijstpagina/AC-2** — Given filter Rol "Beheerder" and Status "Actief", when the page reloads or the URL opens in a new tab, then
  the same filters are selected and the same rows are visible. Test: `e2e/lijstpagina.spec.ts`
- **lijstpagina/AC-3** — Given sorting "Naam A–Z" and more than 25 accounts, when they choose "Meer laden", then the rows follow the sorting without
  duplicate or missing rows. Test: `test/api/accounts-sort.int.test.ts`
- **lijstpagina/AC-4** — Given a filtered list, when they use the browser's Back button, then the previous filter or the previous sorting is restored.
  Test: `e2e/lijstpagina.spec.ts`
- **lijstpagina/AC-5** — Given a search without matches and sorting "Naam A–Z", then they see "Geen accounts gevonden. …" and "Filters
  wissen"; after a click the URL contains only `sort=name-asc` and the full list is shown in that sorting.
  Test: `e2e/lijstpagina.spec.ts`
- **lijstpagina/AC-6** — Given a URL with `?sort=onzin&role=koning`, when they open it, then they see the list with the default values and without an error message;
  the same values sent directly to `/api/accounts` give `VALIDATION`. Test: `e2e/lijstpagina.spec.ts`
- **lijstpagina/AC-7** — Given a cursor that belongs to `newest`, when someone sends it to the API with `sort=name-asc`, then `VALIDATION`.
  Test: `test/api/accounts-english-sorts.int.test.ts`
- **lijstpagina/AC-8** — Given `pnpm new:resource notities`, then the generated list has search and sorting in the search params, everything compiles and `check:new-resource` passes.
  Test: `test/rails/new-resource-lijst.test.ts`
- **lijstpagina/AC-9** — Given a name of `MAX_NAME_LENGTH` characters made of the worst characters (U+0001, `"`, `\`, a character of 3 UTF-8 bytes, a
  surrogate pair, a lone surrogate) and an id of `MAX_ID_LENGTH` characters, when the list makes a cursor from it for `name-asc` or `name-desc`, then
  `accountsSearch.api` accepts that cursor again (the reproduction from #411 then gives `true`).
  Test: `src/shared/contracts/accounts-cursor.test.ts`
- **lijstpagina/AC-10** — Given a cursor of `MAX_CURSOR_LENGTH + 1` characters, when it goes to the API (`defineListSearch` or `pageQuery`),
  then `VALIDATION`; a cursor of exactly `MAX_CURSOR_LENGTH` characters is not refused on length.
  Test: `src/core/shared/cursor-budget.test.ts`
- **lijstpagina/AC-11** — Given a key whose cursor becomes longer than `MAX_CURSOR_LENGTH`, when the server calls `encodeCursor`, then
  it throws an `AssertionError` instead of returning the cursor. Test: `src/core/shared/cursor-budget.test.ts`
- **lijstpagina/AC-12** — Given a maximum length per key part, then the real length of `encodeCursor` for every worst character is at most
  `maxCursorLength`, and with only U+0001 exactly equal. Test: `src/core/shared/cursor-budget.test.ts`
- **lijstpagina/AC-13** — Given a `cursorKeys` declaration whose `maxCursorLength([sort.length, ...lengtes])` is greater than `MAX_CURSOR_LENGTH`,
  then `defineListSearch` throws at definition an `Error` that names the sorting; a declaration of exactly `MAX_CURSOR_LENGTH` does not throw.
  Test: `src/core/shared/list-search-cursor-keys.test.ts`
- **lijstpagina/AC-14** — Given `cursorKeys` with a missing or extra sorting, then that is a type error and `defineListSearch` also throws an `Error`
  at runtime; a length that is not an integer ≥ 0 also gives an `Error`.
  Test: `src/core/shared/list-search-cursor-keys.test.ts`
- **lijstpagina/AC-15** — Given `search.encodeCursor(sort, parts)` with a different number of parts than declared, then an `AssertionError`; with the
  right number the outcome equals `encodeCursor([sort, ...parts])`.
  Test: `src/core/shared/list-search-cursor-keys.test.ts`
- **lijstpagina/AC-16** — Given `pnpm new:resource notities`, then the contract declares `cursorKeys` for every sorting and `check:new-resource` passes.
  Test: `test/rails/contract-sjabloon-cursor-keys.test.ts`
- **lijstpagina/AC-17** — Given `containsPattern`, then `abc` → `%abc%`, `50%_a\b` → `%50\%\_a\\b%`, `''` → `%%`,
  `MAX_SEARCH_LENGTH` times `\` → a text of `2 * MAX_SEARCH_LENGTH + 2` characters that begins and ends with `%`, with only `\\` pairs in between, and
  `MAX_SEARCH_LENGTH` times `a` → unchanged between two `%`. Test: `src/core/api/route/list-query.test.ts`
- **lijstpagina/AC-18** — In the new `test/api/accounts-search-escape.int.test.ts` the test creates accounts with the names
  "Search a_b", "Search axb", "Search 5%", "Search 5x" and "Search a\b". An admin with MFA calls `GET /api/accounts`:
  - with `q=a_b` only "Search a_b" of these five is in `items`, exactly once;
  - with `q=5%` only "Search 5%", exactly once;
  - with `q=\` "Search a\b" is in `items` exactly once, and none of the other four.
  Test: `test/api/accounts-search-escape.int.test.ts`
- **lijstpagina/AC-19** — Given `decodeListCursor` with a `defineListSearch` whose `cursorKeys.newest` has two parts:
  without `cursor` → `null`; with `search.encodeCursor('newest', [t, id])` → `[t, id]`; with a cursor of a different sorting, no base64url, no
  JSON, a key part of the wrong type or a different number of parts → `AppError` with `code` `VALIDATION`.
  Test: `src/core/api/route/list-query.test.ts`
- **lijstpagina/AC-20** — Given `decodeListCursor` with `parts` of a different length than `cursorKeys[sort]`, then an
  `AssertionError` (no `AppError`); and given a key schema that throws a plain `Error`, then that `Error` comes out unchanged, not as
  `VALIDATION`. Test: `src/core/api/route/list-query.test.ts`
- **lijstpagina/AC-21** — Given the rail `lijstquery`, then ESLint in `src/api/routes/` gives an error with the message from
  "List query helpers" on one fixture per form.
  - Form 1 (source `#core/shared/cursor.ts`):
    - `import { decodeCursor } from '#core/shared/cursor.ts'`;
    - `import { encodeCursor } from '#core/shared/cursor.ts'`;
    - `import * as cursor from '#core/shared/cursor.ts'`;
    - `import cursor from '#core/shared/cursor.ts'`;
    - `import { decodeCursor } from '../../core/shared/cursor.ts'`;
    - `export { decodeCursor } from '#core/shared/cursor.ts'`;
    - `export * from '#core/shared/cursor.ts'`;
    - `await import('#core/shared/cursor.ts')`;
    - ``await import(`#core/shared/cursor.ts`)``; in `src/` that also triggers the existing rail `rails/import` (non-literal source), so the fixture
      expects both messages.
  - Form 2: the regex `/[\\%_]/g` from `accounts.ts`.
  - Form 3: `new RegExp('[%_]')`, `RegExp('[%_]')` and ``RegExp(`[%_]`)``.
  - Form 4:
    - `q.replaceAll('%', '\\%')`;
    - `q.replace('_', '\\_')`;
    - `q.replaceAll('\\', '\\\\')`;
    - ``q.replaceAll('%', `\\%`)``;
    - `q.replaceAll('_', (c) => c)`.
  - Form 5: `function containsPattern() {}`, `const containsPattern = () => ''`, `function decodeListCursor() {}` and
    `const decodeListCursor = () => null`. Test: `test/rails/eslint.test.ts`

  Give no error:
  - `naam.replaceAll('_', ' ')` and `slug.replace(/_/g, '-')`;
  - `import { pageQuery } from '#core/shared/cursor.ts'`;
  - an import of `decodeListCursor` and `containsPattern` from `#core/api/route/list-query.ts`;
  - the same wrong fixtures in `src/core/` or in a `*.test.ts`.
- **lijstpagina/AC-22** — Given the build PR, then `src/core/api/account/accounts.ts` imports `decodeListCursor` and `containsPattern`
  from `#core/api/route/list-query.ts` and `pnpm lint` passes with the rail on. These existing tests stay green without changing:
  - the integration tests of `GET /api/accounts` (`test/api/accounts.int.test.ts`, `test/api/accounts-sort.int.test.ts`,
    `test/api/accounts-cursor-validation.int.test.ts`);
  - the unit test `src/core/api/account/accounts-cursor.test.ts`, which requires `rejects.toEqual(new AppError('VALIDATION'))`.
  Test: `src/core/api/account/accounts-list-query.test.ts`
- **lijstpagina/AC-23** — Given `pnpm new:resource notities`:
  - the generated `src/api/routes/notities.ts` names `decodeListCursor`, `containsPattern` and `#core/api/route/list-query.ts`, and no longer contains the sentence
    "escape `%`, `_` en `\` in `q`" (the form from `scripts/kit/templates/route.ts.tmpl`, line 14);
  - the generated spec keeps the sentence "In `q`, `%`, `_` and `\` are escaped" and names `containsPattern` with it, and with the cursor
    `decodeListCursor`;
  - `check:new-resource` passes. Test: `test/rails/new-resource-lijst.test.ts`
- **lijstpagina/AC-24** — Given accounts with the ASCII names "<p> Bravo", "<p> Alfa" and "<p> Charlie" (`<p>` a unique prefix per test) and an
  admin with MFA, when they call `GET /api/accounts` with `q=<p>` and `sort=name-asc`, then they are in `items` in the order Alfa, Bravo, Charlie, and with `sort=name-desc`
  in the reverse order; `newest` and `oldest` each give `200`. With each of the old values `nieuwste`, `oudste`, `naam-az` and `naam-za` as
  `sort` the API gives `400` with `VALIDATION`, and a cursor made with the old sort name `nieuwste` also gives `VALIDATION` with `sort=newest`
  (hard switch, OV-10). A web URL with `sort=naam-az` falls back to the default sorting: `accountsSearch.web` then gives no
  `sort`. Test: `test/api/accounts-english-sorts.int.test.ts`
- **lijstpagina/AC-25** — Given a `q` with NUL, a cursor with NUL in a text key, or a cursor timestamp that Postgres refuses (year 0000,
  an offset of 16 hours or more) or that is longer than `MAX_TIMESTAMP_LENGTH`, then the list answers `VALIDATION` (400) and the list query
  does not run; on the web the `q` is dropped. A timestamp as the database writes it comes back unchanged, with its microseconds. Test: `src/core/api/route/list-query.test.ts`,
  `src/core/shared/list-search.test.ts`, `test/api/files.int.test.ts`, `test/api/accounts-cursor-validation.int.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| `q` with `%`, `_` or `\` | searched literally, no wildcard | — |
| `q` only spaces | treated as empty; removed from the URL | — |
| `q` longer than `MAX_SEARCH_LENGTH` (100) | web: truncated in the field (`maxLength`); API: refused | `VALIDATION` |
| Unknown key in the search params | web: ignored; API: refused (`.strict()`) | `VALIDATION` |
| Tampered or odd cursor | refused, no SQL error | `VALIDATION` |
| Bug in a key schema or in the number of `parts` of the route | visible as a server error, not hidden as invalid input (AC-20) | `INTERNAL_ERROR` |
| Cursor that makes `atob` or the strict `TextDecoder` fail (`TypeError`, `DOMException`) | `decodeCursor` already turns it into a `ZodError` within its own `try`, so `VALIDATION`; AC-20 does not test this, AC-19 ("no base64url") does | `VALIDATION` |
| `src/api` uses `.replace`/`.replaceAll` with `_` for something other than an escape (e.g. `_` → space) | no error from the rail: the second argument contains no `\` and is not a function (AC-21) | — |
| New resource copies `after()`/`containsPattern()` from an old version of `accounts.ts` | lint fails with the rail's message (AC-21) | — |
| Cursor longer than `MAX_CURSOR_LENGTH` | refused | `VALIDATION` |
| Name of 100 characters with control characters or quotes as sort key | the cursor fits in the budget; "Meer laden" works (AC-9) | — |
| Key stored too long outside the contracts (e.g. `pnpm admin:create --name`; the name column has no length CHECK) | visible error on that sorting instead of a silently stuck "Meer laden" (AC-11) | `INTERNAL_ERROR` |
| Sorting added on a long text field without a fitting budget in `cursorKeys` | the app does not start and the tests do not run: error when loading the contract, no `INTERNAL_ERROR` in production (AC-13) | — |
| Account changes between two pages (e.g. renamed) | can come back on a later page (deduplicated on `id`, so visible once) or be skipped (visible after reloading) | — |
| Fast typing | one request per 300 ms of quiet; an old response does not overwrite a new one (query key) | — |
| `user` opens `/admin/accounts?q=x` | no access, as now | `FORBIDDEN` |
| Name with capitals and accents | sorting on `lower(name)` in the database collation (OV-3) | — |
| Bookmark or shared URL with an old sort value (`?sort=naam-az`, before ADR 0116) | web: default sorting `newest`, no error page (as AC-6) | — |
| Bookmark or shared URL with the old filter `?rol=` or an old status value (`?status=geblokkeerd`) | web: that filter is dropped, no error page (as AC-6) | — |
| Old filter `rol` or an old status value sent directly to `/api/accounts` | refused, no alias | `VALIDATION` |
| Old sort value sent directly to `/api/accounts` | refused, no alias (OV-10) | `VALIDATION` |
| Cursor from an old session, made with an old sort name | refused: the sort name in the cursor does not match `sort` (OV-10) | `VALIDATION` |

## Also affects

- `src/core/shared/list-search.ts`, `src/core/web/lib/list-search.ts`, `src/core/web/ui/list-toolbar.tsx` (core, gate path), `MAX_SEARCH_LENGTH` in
  `src/core/shared/limits.ts`; `src/core/shared/account/contracts.ts`, `src/core/api/account/accounts.ts`, `src/core/web/account/accounts/*`, route `/_app/admin/accounts` (`validateSearch`).
- Generator: `scripts/kit/templates/` (`contract.ts.tmpl`, `route.ts.tmpl`, `queries.ts.tmpl`, `page.tsx.tmpl`, `web-route.tsx.tmpl`, `spec.md.tmpl`) and
  `scripts/kit/check-new-resource.mjs`: gate paths (ADR 0016), so a gate change by the owner.
- Framework §5 (Pagination, Routing) and `docs/gouden-pad.md` point to this pattern; `/design-system` gets an example of `ListToolbar`.
- Cursor budget (#411): `src/core/shared/cursor.ts` (`maxCursorLength`, assert in `encodeCursor`), `src/core/shared/limits.ts` (`MAX_CURSOR_LENGTH`,
  `MAX_ID_LENGTH`), `src/core/shared/ids.ts`, `src/core/shared/list-search.ts` (core, gate path); `src/core/shared/account/contracts.ts` (test on the budget).
- Key budget (#444): `src/core/shared/list-search.ts` (`cursorKeys`, `encodeCursor`), `src/core/shared/limits.ts` (`MAX_TIMESTAMP_LENGTH`; core,
  gate path); `src/core/shared/account/contracts.ts`, `src/core/api/account/accounts.ts`; generator `contract.ts.tmpl`, `route.ts.tmpl`, `spec.md.tmpl` (gate paths)
  with `check:new-resource`; `docs/gouden-pad.md`, `CHANGELOG.md`. No migration, route or permission.
- `src/core/shared/cursor.ts`: the comment says "cursor in the URL"; that becomes "cursor only in the TanStack Query query" (OV-1).
- List query helpers (#662), per path with the level from `feiten.mjs pad`:
  - `src/core/api/route/list-query.ts` (new) and `src/core/api/route/list-query.test.ts`: write `gate` (`src/core/**`), owner decides. The
    developer writes the code with the message "name it in the PR", the tester writes the test (R-WORK-10).
  - `eslint.config.js` (rail `lijstquery` in `ruleNames` and a `restrict(...)` block): write `voorReview`, owner decides. Only the
    main session writes this (R-ROLE-02). A new lint rule from the PR itself is a notice for `pnpm ratchet`, not an error (R-CI-02).
  - `scripts/kit/templates/route.ts.tmpl`, `scripts/kit/templates/spec.md.tmpl`: write `voorReview`, owner decides. Only the
    main session writes this; then `check:new-resource` runs.
  - `test/rails/eslint.test.ts` and `test/rails/new-resource-lijst.test.ts`: add tests, change nothing. New
    `test/api/accounts-search-escape.int.test.ts` (AC-18). All three `gate`, R-TEST-02; the tester writes them. Existing tests that
    stay green unchanged: `src/core/api/account/accounts-cursor.test.ts` (requires `new AppError('VALIDATION')` without `cause`), the three
    integration tests from AC-22, and the test "escapen van %, _ en \\ bij zoeken" in `test/rails/new-resource-lijst.test.ts` (requires the escape sentence
    in `spec.md.tmpl`). No test reads the text of `route.ts.tmpl` literally.
  - `src/api/routes/accounts.ts` (withdrawn): write free. `docs/gouden-pad.md` (step 6 Route: the list uses the helpers): owner decides.
    `CHANGELOG.md`: free.
  - No migration, route, permission, error code or resource. `check:migrations`, `check:secdef`, `test:db` policies,
    `test/security/resources.ts` and permission tests per forbidden role are therefore not affected. `pnpm test:db` does run, for AC-18 and AC-22.
  - No ADR. A helper function in core that the app imports falls under the existing zone boundary (ADR 0040): no new extension point, and none of
    A1 to A4 (the rail makes a check stricter, not looser).
- **English sort values (ADR 0116, OV-10):** `src/core/shared/account/contracts.ts` (`ACCOUNT_SORTS`, `cursorKeys`), `src/core/api/account/accounts.ts`
  (the comparisons with `sort`), the keys of `copy.accounts.sorts` in `src/web/copy/ui.ts` (only the keys; the label text stays, UI text is
  a separate track), the values in `src/web/features/design-system/page-examples.tsx`, the existing tests that name a sort value
  (`src/shared/contracts/accounts*.test.ts`, `src/core/api/account/accounts-cursor.test.ts`, `test/api/accounts-cursor-validation.int.test.ts`,
  `test/api/accounts-sort.int.test.ts`, `e2e/lijstpagina.spec.ts`, `e2e/lijstpagina-sort.spec.ts`) and `docs/english-conversion.md` go along in one PR.
  A changelog fragment with "When updating" names old → new for an app's own callers. Outside this change, and English
  since later PRs (items under "API contracts" in `docs/english-conversion.md`): the filters and the fields of
  `accountItem` and `inviteInput`; `FILE_SORTS` in `src/shared/contracts/files.ts`, the sortings of the generator
  (`scripts/kit/templates/`), of spec beheeroverzichten and of the security suite, and the example values in core tests.
  Stays: the
  frozen fixture `test/scripts/fixtures/english-conversion/expand/deel-j/new-resource/src/web/copy/ui.ts.fixture`.
- **PR split** (R-WORK-05, R-WORK-07, ADR 0080 point 4; no path is `besluit-pr` or `altijdVragen`, so no critical work):
  1. **Decision PR (#669, merged):** only `docs/template/specs/lijstpagina.md`, with AC-17 to AC-23 as `(nog niet gebouwd)`. The status stayed
     `gebouwd # #514`. The marker may not be in a PR with code (spec specarchief-en-bouwvorm, AC-7), so that PR went first. The merge by the
     owner is the decision.
  2. **Build PR** (full route, owner merge): first a stub of `src/core/api/route/list-query.ts` with the final signatures
     (`containsPattern` returns `q`, `decodeListCursor` returns `null`). The tester hook requires a test to fail on an assertion and not on a
     missing import, so a module that does not exist yet first needs such a stub. Then the tester: AC-17, AC-19, AC-20,
     AC-21 and AC-23 fail red on assertions. AC-18 is a protection test and is already green against the old `accounts.ts`; it guards that the
     move does not change the escape. Then the developer (core helper, `accounts.ts`), then the main session (`eslint.config.js`, templates).
     After that the build PR removes the markers and sets `gebouwd # #<deze PR>`. Docs (`docs/gouden-pad.md`, `CHANGELOG.md`) go along in the same
     PR.

## Out of scope

Total number of results, page numbers, column headers as sort buttons, saved views, full-text search or `pg_trgm`, filters on date,
multiple values per filter, search on `/design-system` example data. For the cursor budget (#411): a length CHECK on the name in the database
(`better_auth."user"` is auth, so first a decision PR) and refusing control characters in names (a separate choice, with existing data). For the key budget (#444): a lint rule that forbids the separate `encodeCursor` in
app routes (since #662 in the rail `lijstquery`), and a length CHECK in the database. For the list query helpers (#662) out of scope is: the
escape in the security suite (`test/security/`), because #656, #657 and #661 are running there (follow-up, OV-6); the web side from the same lesson ("Meer laden"
and focus per list screen, OV-8); a keyset condition as a helper (the columns and the cast differ per sorting); and a `max` length per
key part derived from `cursorKeys`.

## Test plan

- **Unit:** `defineListSearch`: strict for the API, `.catch()` for the web, `q` trim and empty, limits equal to `limits.ts`; cursor per sorting
  (good, different sorting, wrong type); escaping of `%`, `_`, `\`; `useListSearch` (debounce, `replace` on search, push on filter);
  `ListToolbar` (labels, "Filters wissen" only with active filters, sorting stays, focus after clearing); merging of pages with a duplicate
  `id` (one row); copy word list. Cursor budget: `maxCursorLength` as upper bound per worst character (AC-12), length limit on the input (AC-10),
  assert on emission (AC-11), round trip of the account key at maximum length per name sorting (AC-9). Key budget: `defineListSearch` throws
  above the limit and not exactly at it (AC-13); missing/extra entry as a type error (`@ts-expect-error`) and runtime `Error`, length -1, 1.5, `NaN`
  (AC-14); `search.encodeCursor` with too few/too many parts and equal to core with the right number (AC-15); accounts declaration ≤ 3286.
- **pgTAP:** n/a (no migration); the existing test "`app.accounts` alleen voor admin met MFA" stays green, now also with a search filter.
- **Integration (`pnpm test:db`):** `GET /api/accounts` per filter, per sorting and with search; pagination over 3 pages without duplicate or missing
  rows per sorting; invalid `sort`, `role`, `status`, `q` and cursor → `VALIDATION`; `user` → `FORBIDDEN`, admin without MFA → `MFA_REQUIRED`.
  Order by name: exact asserts only on ASCII names; names with accents or capitals only on presence and without a duplicate row, because the
  collation differs per database (OV-3) and local is not equal to the provider.
- **Generator:** `check:new-resource` makes a resource from the new templates and runs typecheck, lint and unit (AC-8, AC-16).
- **List query helpers (#662):** unit `src/core/api/route/list-query.test.ts` for AC-17, AC-19 and AC-20 (the parsed key parts exactly, the
  `code` of the error exactly, `AssertionError` on class). Rail fixtures in `test/rails/eslint.test.ts` for AC-21, positive and negative.
  Integration (`pnpm test:db`) for AC-18 in the new `test/api/accounts-search-escape.int.test.ts`. The test creates the five accounts itself
  and counts per `q` how often each of them is in `items`, so that an empty list cannot pass.
  AC-22 via `pnpm lint` and the existing integration tests, unchanged. AC-23 in `test/rails/new-resource-lijst.test.ts` on the template text, plus
  `check:new-resource`.
- **English sort values (OV-10):** integration (`pnpm test:db`) for AC-7 and AC-24 in `test/api/accounts-english-sorts.int.test.ts`:
  the order by name only with ASCII names (OV-3), the old values and the old cursor each with `400` and `VALIDATION`, and `accountsSearch.web` on
  an old value. The existing tests change only through the new values and the budget 3286, because this spec changes the behaviour (R-TEST-02).
- **E2E (`pnpm ui:check`, real stack, CSP on):** AC-1 to AC-6 on `/admin/accounts` with seed accounts; axe at 375 and 1280 px with an empty list,
  a filtered list and "stale"; at 375 px no horizontal scroll outside the table.

## Open questions

- **OV-1** — "Meer laden" with the cursor only in the query (as now) or previous/next pages with the cursor in the URL (framework §5)? Recommendation:
  "Meer laden"; a cursor in the URL shows only a middle section after reloading. Adjust framework §5 (protected path).
- **OV-2** — New kit component `ListToolbar` in core, or does every list put `Field`, `Input` and `Select` in a flex row itself? Recommendation: `ListToolbar`;
  the pattern returns in every list and in the generator, and 375 px and focus are then right once.
- **OV-3** — Sort by name with `lower()` in the database's default collation, or an ICU collation (`nl-NL`)? Recommendation: default collation now;
  an ICU collation depends on the app's managed database (ADR per app).
- **OV-4** — Index for search (`pg_trgm`) already now? Recommendation: no; only for a list that is demonstrably slow, with an ADR for the extension.
- **OV-5** — Which sortings does the generator get by default? Recommendation: only "Nieuwste eerst" and "Oudste eerst" on `createdAt` plus search;
  filters per resource from the spec.
- **OV-6** — The security suite does not test the escape (lesson #662, step 4). Include it now or as a follow-up? Recommendation: as a follow-up, after #656, #657 and
  #661. Those work in `test/security/`, and a simultaneous change collides. After their merge a roadmap item or lesson: per resource with
  `q` the suite tests that `%` and `_` are not wildcards. AC-17 (unit) and AC-18 (accounts, real database) cover the gap until then.
- **OV-7** — Should the generator emit a built list route that already uses the helpers, or only the comment plus the rail? Recommendation:
  comment plus rail. A built handler does not yet know the search fields and the table columns (they come from the spec of the resource), and without an
  approved spec the generator makes only a skeleton (R-ROLE-06). An unused import fails on lint.
- **OV-8** — The lesson also names the web side ("Meer laden" and focus per list screen). Does it belong here? Recommendation: no, it goes separately. It
  touches `src/core/web/lib` and UI tests, and first a second list screen must show what really repeats (the generator already has
  `useListSearch` and `ListToolbar`).
- **OV-9** — Does the import of `encodeCursor` from `#core/shared/cursor.ts` also go into the rail, so that routes use only `search.encodeCursor`? That
  was still out of scope at #444. Recommendation: yes. `accounts.ts` and the template already use `search.encodeCursor`, so it costs nothing, and it
  keeps decoding and encoding on the same `cursorKeys`.
- **OV-10** — English sort values of `GET /api/accounts` (ADR 0116, glossary): does the API accept the old values `nieuwste`, `oudste`,
  `naam-az` and `naam-za` as an alias for a while? Owner decision (2026-12-06): no, hard switch. API and web change together under `.strict()`.
  A bookmark with an old value already falls back to the default sorting in the web (`.catch(defaultSort)` in
  `src/core/shared/list-search.ts`); an old cursor gives `VALIDATION`, and the list then starts again. An app's own callers follow the
  update step in the changelog fragment.
