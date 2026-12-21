---
status: approved # voorstel | goedgekeurd | vervallen — de merge door de eigenaar is het besluit (ADR 0046); gebouwd volgt uit de AC-dekking (ADR 0104)
namespace: files
---

# File storage: port, metadata and document upload

Do not leave out a heading; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

Elaboration of [ADR 0060](../adr/0060-bestandsopslag-als-poort.md); trigger lesson #313; storage part of roadmap item ST-11.
Build in four parts, each its own PR, in this order:

| Part | Content | Waits for | ACs |
|---|---|---|---|
| **A — port, route kit and local adapter** | `FileStorage` and `defineFileStorage` in core, `createFileService` (only source of `STORAGE_UNAVAILABLE`), contract test suite and the check that ties an adapter to it, pre-step in the route kit, local adapter with dev route, hard limits, CSP parameter, `format.bytes`, upload function in the API client, `src/api/env.ts` | spec `goedgekeurd` | AC-1 to AC-6, AC-30, AC-31 (key check) |
| **B — metadata, routes and screen** | migration `public.files`, `app.file_deletions` and the trigger, permissions, app error codes, contract, routes, `/bestanden`, `Input` variant | A | AC-7 to AC-23, AC-31 (contract) |
| **C — cleanup** | own migration with the functions of class `job`, job `files.delete-blobs`, expired uploads via `app.purge_expired`, `ServerConfig.jobs` as a function | B, and the spec [achtergrondtaken](achtergrondtaken.md) `goedgekeurd` and its parts C and D built (ST-03) | AC-24 to AC-29, AC-32, AC-33 |
| **D — search and sort** | sort `name-asc` next to `nieuwste` in the contract and the list route, search and sort on `/bestanden` in the URL with `ListToolbar`, an own empty state for a search without results | B | AC-34 to AC-38 |

Part C builds on `withJob`, `runJobsOnce`, class `job` and `app.purge_expired` from the spec achtergrondtaken. If that spec changes their names or shape,
this spec follows through a spec change (decision route). All four parts are built; an app uses files in production only with
its own adapter (ADR 0060 Gevolgen).

Part B does not use `pnpm new:resource`: the table (generated key, status), the routes (no `PATCH`, but `complete` and `download`) and the
path `/bestanden` differ from what the generator makes. Part B follows the golden path by hand; the tester writes the declaration in `test/security/resources.ts`
themselves (see "Also affects").

## Goal

A signed-in user uploads a document, sees their own documents, downloads and deletes them, through one provider-neutral boundary that
every app reuses instead of inventing it again.

## Roles and who sees what

| Role | Own files | Files of someone else | Note |
|---|---|---|---|
| anonymous | nothing (`UNAUTHENTICATED`) | nothing | |
| `user` | list, upload, download, delete (`files:read`, `files:write`) | nothing: `NOT_FOUND`, never `FORBIDDEN` (no existence oracle) | |
| `admin` | as `user`, with MFA (every admin permission demands MFA, ADR 0040 point 11) | nothing (OV-10) | without MFA: `MFA_REQUIRED` |
| `app_definer` | only expired `pending` rows (read and delete for `app.purge_expired`) and the queue | | |
| `app_jobs` | no table privilege; only the functions of class `job` from part C | | part C |

## Data changes (with grants)

**Part B**, one new migration, table pattern from the removed review `2026-10-10-tabelpatroon` (git history):

- **`public.files`**:
  - `id uuid not null default gen_random_uuid() primary key` (brand `FileId` in `db/ids.json`);
  - `owner_id text not null default app.current_user_id() references better_auth."user"(id) on delete cascade`;
  - `storage_key text generated always as ('files/' || id::text) stored`, `unique`: never input, never the file name;
  - `filename text not null`, CHECK length 1 to 255 (= `MAX_FILENAME_LENGTH`) and no control characters (display only);
  - `content_type text not null`, CHECK length 1 to 255;
  - `size_bytes bigint not null`, CHECK `> 0` and `<= 26214400` (= `MAX_FILE_BYTES`);
  - `status text not null default 'pending'`, CHECK `pending`/`ready`;
  - `upload_expires_at timestamptz`, `completed_at timestamptz`, with one CHECK for both directions:
    `(status = 'pending' and upload_expires_at is not null and completed_at is null) or (status = 'ready' and upload_expires_at is null and completed_at is not null)`;
  - `created_at timestamptz not null default now()`;
  - index on `(owner_id, created_at desc, id desc)` (owner and cursor).
- RLS enabled and forced. Policies `to app_authenticated`, all with `owner_id = (select app.current_user_id())`: `files_select_own`,
  `files_insert_own`, `files_update_own` (using and with check), `files_delete_own`.
- Grants to `app_authenticated`: `select, delete` on the table; `insert (filename, content_type, size_bytes, upload_expires_at)`;
  `update (status, upload_expires_at, completed_at)`. Never `id`, `owner_id`, `storage_key` or `created_at`.
- **`app_definer` on `public.files`** (for `app.purge_expired`, ADR 0051 point 14): `select, delete`, with policies `files_definer_select`
  (`for select to app_definer using (upload_expires_at < (select app.retention_cutoff('public.files')))`) and `files_definer_delete_expired`
  (`for delete to app_definer`, same `using`). A `ready` row (time column null) falls outside both.
- **`app.file_deletions`**: `storage_key text primary key`, `queued_at timestamptz not null default now()`, `claimed_until timestamptz`,
  `attempts integer not null default 0`. No foreign key. RLS enabled and forced; no grant to `app_authenticated`; `select, insert,
  update, delete` only to `app_definer`, with policy `file_deletions_definer_all` `to app_definer`.
- **Trigger** `files_enqueue_deletion` (after delete, per row) on `public.files` calls `app.enqueue_file_deletion()`: `security definer`,
  owner `app_definer`, `set search_path = ''`, adds `old.storage_key` to `app.file_deletions` (`on conflict do nothing`). Also applies
  to rows that disappear through the cascade of an account deletion. Row in `db/tests/functies.sql`.
- **`app.retention`**: `public.files` with time column `upload_expires_at`, period `0`, cleaner `app`, reason "onvoltooide upload; een
  `ready`-rij (tijdkolom null) blijft zolang het account bestaat". `app.file_deletions` with time column `queued_at`, period null, cleaner
  `app`, reason "taak `files.delete-blobs` verwijdert de rij na een geslaagde delete".

**Part C**, own migration (own PR, after the spec achtergrondtaken): functions of class `job`, owner `app_definer`, `set search_path = ''`,
`execute` only to `app_jobs`: `app.claim_file_deletions(p_limit integer, p_min_age_seconds integer)` returns keys whose
`claimed_until` is empty or has passed and whose `queued_at` lies at least `p_min_age_seconds` in the past, sets `claimed_until` and increments `attempts`
(`for update skip locked`; `p_limit` capped by a fixed upper bound in the function, `p_min_age_seconds` between 0 and
`MAX_FILE_URL_TTL_SECONDS`), and `app.finish_file_deletion(p_key text)` deletes the row. Rows in `db/tests/functies.sql`.
The job passes `FILE_LIMITS.uploadUrlTtlSeconds + FILE_DELETION_MARGIN_SECONDS` as `p_min_age_seconds`: an upload URL that was still valid
when the row disappeared (a `pending` row deleted or expired) has then expired before the job deletes the object, so that a late
upload leaves no object without a row (owner decision 2026-11-29, after the review of part B). The margin (`src/shared/limits.ts`, 300 s)
covers an upload that started before the expiry and is still running, and clock skew between app, database and storage (owner decision 2026-12-02, after
the Codex review of part C). The sum comes from a pure function `deletionMinAgeSeconds(uploadUrlTtlSeconds, marginSeconds)` in
`src/api/jobs/files.ts`, which throws above `MAX_FILE_URL_TTL_SECONDS`. `appJobs` always calls it, also without an adapter, so that a sum that is too
large is a startup error (AC-32). What an
upload still puts down after the margin stays outside this spec: objects without a row are not tracked down.

**Registration of the job** (part C; owner decision 2026-11-29): `ServerConfig.jobs` in core may also be a function that
receives `{ files }` (the `FileService` that `composeFiles` makes, or none for an app without `files`) and returns the list of jobs; a list
keeps working. The app registers `files.delete-blobs` (job number from 100) only if `files.available` (AC-29). Core does not name the job;
the SQL and the job live in the app.

## Routes and error codes

All routes through `defineRoute`, input `.strict()`, contract in `src/shared/contracts/files.ts`. Without an adapter all five give
`STORAGE_UNAVAILABLE` (OV-9). Rate-limit category according to OV-13.

| Method | Path | Permission | Error codes |
|---|---|---|---|
| POST | `/api/files` — `{ filename, contentType, sizeBytes }` → `{ id, upload: { url, method, headers }, expiresAt }` | `files:write` | `VALIDATION`, `FILE_TYPE_NOT_ALLOWED`, `FILE_TOO_LARGE`, `FILE_LIMIT_REACHED`, `STORAGE_UNAVAILABLE`, `RATE_LIMITED` |
| POST | `/api/files/:id/complete` → file | `files:write` | `NOT_FOUND`, `FILE_UPLOAD_INCOMPLETE`, `STORAGE_UNAVAILABLE`, `RATE_LIMITED` |
| GET | `/api/files` (`q`, `sort`, cursor; part D) → only `ready` files | `files:read` | `VALIDATION`, `STORAGE_UNAVAILABLE`, `RATE_LIMITED` |
| GET | `/api/files/:id/download` → `{ url, expiresAt }` | `files:read` | `NOT_FOUND`, `STORAGE_UNAVAILABLE`, `RATE_LIMITED` |
| DELETE | `/api/files/:id` | `files:write` | `NOT_FOUND`, `STORAGE_UNAVAILABLE`, `RATE_LIMITED` |
| PUT/GET | `/api/dev/files/:token` (only `APP_ENV=local`/`test`; outside `defineRoute`, login, CSRF and `bodyLimit`; ADR 0060 point 6) | none; signed token | `FORBIDDEN` (403), `ALREADY_EXISTS` (409), `PAYLOAD_TOO_LARGE` (413), `NOT_FOUND` (404) |

Plus the fixed codes of every route (`UNAUTHENTICATED`, `FORBIDDEN`, `MFA_REQUIRED`, `CSRF_REJECTED`). On an error the dev route answers,
like every other route, only `{ code, requestId }`.

**Contract fields**: `filename` string 1 to `MAX_FILENAME_LENGTH`, without control characters; `contentType` string 1 to 255; `sizeBytes` positive
integer up to `Number.MAX_SAFE_INTEGER`, without an upper bound in the contract. A file that is too large or a type that is not allowed is therefore not
`VALIDATION` but `FILE_TOO_LARGE` or `FILE_TYPE_NOT_ALLOWED`, checked in the handler against `FILE_LIMITS`. The path `id` on all
`:id` routes is `z.uuid()` in the contract: another id gives `VALIDATION` before `prepare`, so without a call to the storage (AC-31).

**New error codes**:

| Code | Place | HTTP |
|---|---|---|
| `STORAGE_UNAVAILABLE` | core: `src/core/shared/errors.ts`, text in `src/core/web/copy/errors.ts`; only `createFileService` throws it | 503 |
| `FILE_TYPE_NOT_ALLOWED` | app: `src/shared/errors.ts`, text in `src/web/copy/errors.ts` (ADR 0040 points 10 and 13) | 409 |
| `FILE_TOO_LARGE` | app, same | 409 |
| `FILE_UPLOAD_INCOMPLETE` | app, same | 409 |
| `FILE_LIMIT_REACHED` | app, same | 409 |

Every app code gets 409 (`statusFor` in `src/core/api/errors.ts`); the client reads the code, not the status. Owner decision
2026-11-27 during the build of part B: no separate status per app code in core (earlier this said 422 and 413).

**Port** (`src/core/api/storage/`, ADR 0060 point 1–2). An adapter comes into being only through `defineFileStorage({...})` (findable for the check) and
has:
- `createUploadUrl({ key, contentType, sizeBytes, ttlSeconds })` → `{ url, method, headers }`, **synchronous**: local signing, no
  network call (the type gives no `Promise`). The URL writes one object, only if it does not exist yet (with a provider through a
  conditional write);
- `createDownloadUrl({ key, filename, ttlSeconds })` → `{ url }`, **synchronous**; the response has `Content-Disposition: attachment` with
  RFC 6266 `filename*`, `Content-Type: application/octet-stream` and, where the provider allows it, `X-Content-Type-Options: nosniff`;
- `stat(key)` → `Promise<{ sizeBytes, contentType } | null>`;
- `delete(key)` → `Promise<void>`: idempotent, a missing object is not an error;
- `uploadOrigin`: the origin for `connect-src`, or `null` if the URLs are on `APP_ORIGIN`.

An adapter that needs a network call for a URL does not fit the port. `createFileService(storage | undefined)` in core
wraps the adapter: every error of the adapter, a timeout and a missing adapter become `STORAGE_UNAVAILABLE` there, nowhere else.
`createFileService` refuses every key that does not match `^files/<uuid>$` (an error in the code, not a user error) before it calls the adapter,
and aborts `stat` after `STORAGE_CALL_TIMEOUT_MS` (hard limit in `src/core/shared/limits.ts`, OV-22). Without an adapter
`files.ensureAvailable()` throws `STORAGE_UNAVAILABLE`; every file handler calls it first. Handlers get the service through
`ctx.services.files`; `src/api/services.ts` does not translate it again.

**Route kit in two phases** (part A, ADR 0060 point 7, OV-20). `defineRoute` gets an optional `prepare(ctx)`. A route with `prepare`
runs like this; `src/core/api/db` stays unchanged:
1. session (`UNAUTHENTICATED`);
2. first `withUser()` call with an empty `work`: only the rate limit counts (`RATE_LIMITED`);
3. input validation outside the database (`VALIDATION`);
4. `prepare` with `input`, `actor` (without role) and `services`, without an open transaction and without a connection from the pool; an error is
   caught and kept as a value, not thrown;
5. second `withUser()` call, without counting the rate limit again: role (`FORBIDDEN`), permission and MFA (`FORBIDDEN`, `MFA_REQUIRED`),
   then the handler with `ctx.prepared()`. That returns the value or only then throws the kept error. The handler calls it only after
   `ensureAvailable()` and the own-row check, so that role, permission, MFA and `NOT_FOUND` always take precedence over an error from `prepare`.

The extra empty transaction per request is a deliberate cost, and applies only to routes with `prepare` (now only `complete`). A route without
`prepare` works unchanged: one `withUser()` with the rate limit inside it. `prepare` may only read without a side effect (such as `stat`), makes no
costly or unbounded calls (the timeout of `createFileService` bounds `stat`), and its outcome never goes out without the handler.

**Flow per route**:
- `POST /api/files` (no `prepare`): in the transaction `pg_advisory_xact_lock(<namespace>, hashtext(owner_id))`, with a fixed
  namespace constant for files in the two-key form (a test proves that it differs from the namespace of the jobs), then the
  count of own rows (`pending` and `ready`), then the insert with `upload_expires_at = now() + pendingTtlSeconds`, then the upload URL
  (synchronous). That way two simultaneous starts at `maxPerUser − 1` do not both go through (AC-16).
- `POST /api/files/:id/complete`: `prepare` does `stat('files/<id>')` (the key follows from the validated uuid, without the database). Then
  the transaction: `ensureAvailable()`; no own row → `NOT_FOUND` (the outcome of `prepare`, also an error, is thrown away); `ready` → 200
  with the row, without `ctx.prepared()`; `pending` → `ctx.prepared()` (a `stat` error now becomes `STORAGE_UNAVAILABLE`); `stat` missing or differing
  in size or type → `FILE_UPLOAD_INCOMPLETE`, no change, the row stays `pending` and expires (AC-10, AC-11; no status `rejected`);
  otherwise `update … set status = 'ready', upload_expires_at = null, completed_at = now() where id = :id and status = 'pending'`. If that touches 0
  rows (a simultaneous `complete` came first), the handler reads the row again and returns 200 with the `ready` row.
- `GET /api/files/:id/download` (no `prepare`): the transaction reads the own `ready` row, then the download URL (synchronous).
- `DELETE /api/files/:id`: only the database; the trigger puts the key in the queue.

**Search and sort** (part D; follows the admin accounts list, spec [lijstpagina](lijstpagina.md)). No new permission, route,
migration, error code, component or variant; the isolation of files does not change (RLS and the `owner_id` condition stay).
- **Search**: the existing `q` of `filesSearch` (`defineListSearch`): trimmed, empty is gone, at most `MAX_SEARCH_LENGTH`;
  `filename ilike containsPattern(q)`, so a part of the name, case-insensitive, with `%`, `_` and `\` as literal characters.
- **Sort**: `FILE_SORTS = ['nieuwste', 'name-asc']`. `nieuwste` stays the default and keeps its value (renaming it to `newest`
  belongs to the paused API-contract track of the English conversion, `docs/english-conversion.md`); the new value takes the
  English name of the accounts list (`name-asc`, glossary). `name-asc`: `order by lower(filename) asc, created_at desc, id desc`;
  names that are equal apart from case count as equal names, so the newest comes first.
- **Cursor** of `name-asc`: `[sort, filename, createdAt, id]` of the last row, keys `[MAX_FILENAME_LENGTH, MAX_TIMESTAMP_LENGTH,
  FILE_ID_LENGTH]`. Deviation from the accounts list (which puts `lower(naam)` in the cursor): the raw name goes in the cursor and
  the database applies `lower()` to both sides, because `lower()` can lengthen a name and `2 × MAX_FILENAME_LENGTH` does not fit
  `MAX_CURSOR_LENGTH`. The condition is `lower(filename) > lower(:name) or (lower(filename) = lower(:name) and (created_at, id) <
  (:createdAt, :id))`. `FILE_ID_LENGTH = 36` (the text length of a uuid) is new in `src/shared/limits.ts`: with `MAX_ID_LENGTH`
  even the raw name does not fit (`maxCursorLength([8, 255, 48, 200])` = 4106 > 4096; with 36 it is 2794), so do not simplify it
  back. The cursor of `nieuwste` keeps its keys. The decoder parses the name part with `.max(MAX_FILENAME_LENGTH)`, the time with
  `z.iso.datetime({ offset: true })` and the id with `z.uuid()`; a cursor of the other sort, or with a part that does not parse,
  gives `VALIDATION`.
- **No index**: at most `maxPerUser` (100) rows per owner, so sorting by name within the owner needs none (and no migration).
- **Web**: `/bestanden` gets `validateSearch: filesSearch.web`; the page reads the search with `useSearch` and
  `filesSearch.web.parse` and updates it with `useListSearch` (search replaces the history entry, a sort is a new entry, the cursor
  is dropped), as `src/web/features/accounts/accounts-page.tsx`, with one difference: choosing the default sort calls
  `setSort('')`, so `sort` leaves the URL (`useListSearch` would keep `sort=nieuwste`). The search values are in the query key of `useFiles`, with
  `keepPreviousData`, and `DataTable` gets `busy={files.isPlaceholderData}` (`aria-busy` while the old rows stay, spec lijstpagina);
  every mutation still invalidates `fileKeys.all`. Between the page header and the table comes `ListToolbar`
  without filters; "Filters wissen" (core text) empties the search and keeps the sort. The default sort is not in the URL.
- **Empty state**: with a `q` and no rows `EmptyState` with the text for a search without results; without `q` the existing
  "Je hebt nog geen bestanden.". The focus after a delete goes to the empty state as before, whichever text it shows.

**Limits** (OV-1, OV-3, OV-5). Hard limits in `src/core/shared/limits.ts`: `MAX_FILE_BYTES = 26_214_400` (25 MB),
`MAX_FILE_URL_TTL_SECONDS = 900`, `MAX_FILENAME_LENGTH = 255`. The CHECKs on `public.files` use the same values; a test proves that
they are equal (as with the audit log). App values in `src/shared/limits.ts` as `FILE_LIMITS`:

| Key | Default in the template |
|---|---|
| `maxBytes` | `10_485_760` (10 MB) |
| `allowedTypes` | `['application/pdf']`: one example that an app adjusts (OV-16) |
| `uploadUrlTtlSeconds` | `300` |
| `downloadUrlTtlSeconds` | `60` |
| `pendingTtlSeconds` | `86400` |
| `maxPerUser` | `100` files (`pending` and `ready` together); no quota in bytes |
| `pageSize` | the existing `DEFAULT_PAGE_SIZE` from core |

At startup `createApp` refuses a value above a hard limit (also a URL period above `MAX_FILE_URL_TTL_SECONDS`), an empty
`allowedTypes` with a configured adapter, and `pendingTtlSeconds ≤ uploadUrlTtlSeconds`. In addition `src/shared/limits.ts` holds
`FILE_DELETION_MARGIN_SECONDS` (`300`): the margin on top of `uploadUrlTtlSeconds` before `files.delete-blobs` picks up a key (part C).
At startup `appJobs` refuses `uploadUrlTtlSeconds + FILE_DELETION_MARGIN_SECONDS > MAX_FILE_URL_TTL_SECONDS` (AC-32); with the
default margin `uploadUrlTtlSeconds` may therefore be at most 600.

**Local adapter and dev route** (part A, ADR 0060 point 6):
- URLs: absolute on `APP_ORIGIN` (`<APP_ORIGIN>/api/dev/files/<token>`); Vite forwards `/api` to the API. That way `connect-src`
  stays `'self'` locally and `uploadOrigin` is `null`.
- Token: HMAC-SHA-256 over key, method, expiry time and, for PUT, exact size and type, for GET the file name for
  `Content-Disposition`. The signing key is 32 random bytes per process, made at startup; nowhere on disk or in env
  (OV-19). A restart invalidates outstanding tokens.
- Lifetime: `uploadUrlTtlSeconds` for PUT, `downloadUrlTtlSeconds` for GET, never above `MAX_FILE_URL_TTL_SECONDS`.
- PUT: invalid, expired, or a different type or different key than the token → `FORBIDDEN`; reads the body as a stream and aborts as soon as it
  exceeds the size from the token (`PAYLOAD_TOO_LARGE`); writes to a temporary file and renames only at the exact size;
  if the token expired while the body was coming in, then `FORBIDDEN` and no object (the check sits just before the rename, AC-33);
  if the object already exists → `ALREADY_EXISTS` (write-once, also after `complete`). A provider adapter usually checks the token only at
  the start of the PUT; that is what the cleanup margin is for (part C).
- GET: invalid or expired token → `FORBIDDEN`, no object → `NOT_FOUND`; otherwise `Content-Disposition: attachment` with the name from the
  token, `Content-Type: application/octet-stream`, `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox`.
- Storage folder: env `FILES_LOCAL_DIR` in the new `src/api/env.ts` (through `readEnv` from core), optional, default
  `<os.tmpdir()>/app-files-local`; only read with `APP_ENV=local`/`test`. Never in `src/`.
- The route is a new row in the exception table of `docs/framework.md` §3 (outside `defineRoute`, login, CSRF and `bodyLimit`); the build PR of part A
  makes that change.

**CSP** (part A): `contentSecurityPolicy` gets an optional extra origin for `connect-src`. The production server
(`src/core/api/http/web.ts`, `createWebApp`) gets `uploadOrigin` from the adapter that `src/api/server.ts` connects. `vite.config.ts` (dev and
preview) always uses the local adapter and so passes nothing extra.

**Contract test tied to every adapter** (part A, ADR 0060 point 2): core exports `fileStorageContract(maakAdapter)` for Vitest. A
new check `pnpm check:storage-adapters` (in `gate:fast`) finds every use of `defineFileStorage(` outside test files and fails if there is no
test file that runs `fileStorageContract` on that adapter. The check has fixtures that fail: an adapter without a suite, a suite on
another adapter, a re-export under another name.

## Integration

n/a — the template calls no external service: the local adapter writes to disk. An app builds a production adapter itself, with
the provider in an app ADR (`docs/operations/opslag-adapter.md`).

## Copy the shape of

Per line an existing path from `docs/gouden-pad.md` (account management) and what you take over; `check-docs` checks the path.

- `src/api/routes/accounts.ts` — `defineRoute`, `tx`, cursor list, `NOT_FOUND` for a row that RLS hides.
- `src/shared/contracts/accounts.ts` — zod contract with `.strict()`, cursor and inclusion in `src/shared/contracts/index.ts`.
- `src/api/services.ts` — connect `ctx.services.files`; the error translation already sits in `createFileService`.
- `db/migrations/20261009194039_user_roles.sql` — RLS enabled and forced, grants and policies in the same migration.
- `db/migrations/20261012200000_account_blocking.sql` — function of `app_definer` with `set search_path = ''`.
- `db/tests/user_roles.sql` — pgTAP per policy by name; `db/tests/functies.sql` for the new functions.
- `test/api/accounts.int.test.ts` — integration with `beginTestDb` and `asUser`, per forbidden role and admin without MFA.
- `src/web/features/accounts/queries.ts` — key factory, mutations that invalidate the list.
- `src/web/features/accounts/accounts-page.tsx` — list page with `AsyncView`, empty state and row actions.
- `src/web/features/accounts/invite-dialog.tsx` — form in a `Dialog` through `<Form>` with server errors.
- `src/web/routes/_app/admin/accounts.tsx` — screen route with `can()` guard and ErrorBoundary; menu item in `src/web/lib/nav.ts`.
- `e2e/accounts.spec.ts` — e2e per AC with axe at 375 and 1280 px.

## Reuse and UX

- **Existing components** (from `node scripts/kit/feiten.mjs componenten`): `PageHeader`, `AsyncView`, `DataTable` (columns name,
  size, uploaded on), `EmptyState`, `Dialog` with `Form`, `FormField`, `FormErrorSummary`, `Button` (`primary` for uploading, `ghost`
  for downloading, `destructive` in the confirmation, `busy` during an action), `ConfirmDialog` for deleting, `Notice` (`tone=error`)
  for an error in the list, toasts through `useToast().success/error`.
- **No new component**: there is no file picker in the kit. A variant of `Input` for `type="file"` (only styling of the button in the
  field, same focus ring and `aria-invalid`), with a catalog row on `/design-system` (OV-11). No drag and drop.
  `FormField` demands a text value; the file field is therefore `Field` with `Input type="file"` through `useController` in the feature
  (`src/web/features/files/upload-dialog.tsx`), with the same aria wiring as `FormField` (build of part B).
- **Formatting**: date through `format.date`; size through a new `format.bytes` in `src/core/web/lib/format.ts`: multiples of 1024, units
  `B`, `KB`, `MB`, `GB`, Dutch number notation with at most one decimal and without `,0` (`format.bytes(10_485_760)` = "10 MB",
  `format.bytes(1_572_864)` = "1,5 MB", `format.bytes(900)` = "900 B").
- **Type names**: `fileTypeLabels` in `src/web/copy/ui.ts`, typed as a complete mapping of `FILE_LIMITS.allowedTypes` to a name
  (TypeScript demands a name per type); default `{ 'application/pdf': 'PDF' }`. `{typen}` in the help text is those names in the order of
  `allowedTypes`, separated by ", ".
- **Form**: the form schema lives in the feature, not in the contract (a `File` is not JSON). The field delivers one `File`;
  the contract gets `filename = file.name`, `contentType = file.type`, `sizeBytes = file.size`. An empty `file.type` or a type outside
  `allowedTypes` gives the text of `FILE_TYPE_NOT_ALLOWED` in the form, a file that is too large that of `FILE_TOO_LARGE`, before the request.
- **Upload in the browser**: a new function in `src/core/web/lib/api-client.ts` (the only place with `fetch(`) sends the file to the
  signed URL with exactly the method and headers from the response, without cookies (`credentials: 'omit'`). Order in `queries.ts`:
  `POST /api/files` → upload → `POST /api/files/:id/complete`; one mutation, one busy state.
- **Download**: `GET /api/files/:id/download`, then navigation to `url` in the same tab (`attachment` leaves the page in place).
- **States** on `/bestanden`: loading (`AsyncView`), empty (`EmptyState`), error (`Notice`), busy (`busy` on the button during upload,
  download or delete; no extra text), success (toast), stale (list again after every mutation; a download of a file deleted
  in the meantime → toast with the text of `NOT_FOUND`).
- **All visible text verbatim** (OV-4; screen texts in `src/web/copy/ui.ts`, error texts according to the table at the error codes):

  | Place | Text |
  |---|---|
  | Menu item and page title | "Bestanden" |
  | Button on the page | "Bestand uploaden" |
  | Dialog title | "Bestand uploaden" |
  | Field label | "Bestand" |
  | Help text | "Toegestaan: {typen}. Maximaal {grootte}." — with the default: "Toegestaan: PDF. Maximaal 10 MB." |
  | Dialog buttons | "Uploaden" / "Annuleren" |
  | Column headers | "Naam" / "Grootte" / "Geüpload op" / "Acties" |
  | Form without a file | "Kies een bestand." |
  | Next page (button / busy) | "Meer laden" / "Meer bestanden laden…" |
  | Empty state | "Je hebt nog geen bestanden." |
  | Row buttons | "Downloaden" / "Verwijderen" |
  | Confirmation title | "Bestand verwijderen?" |
  | Confirmation text | ""{naam}" wordt definitief verwijderd. Dit kan niet ongedaan worden gemaakt." |
  | Toasts | "Bestand geüpload." / "Bestand verwijderd." |
  | `FILE_TYPE_NOT_ALLOWED` | "Dit bestandstype is niet toegestaan." |
  | `FILE_TOO_LARGE` | "Dit bestand is te groot." |
  | `FILE_UPLOAD_INCOMPLETE` | "De upload is niet afgerond. Probeer het opnieuw." |
  | `FILE_LIMIT_REACHED` | "Je hebt het maximum aantal bestanden bereikt." |
  | `STORAGE_UNAVAILABLE` | "Bestanden zijn nu niet beschikbaar. Probeer het later opnieuw." |

  Part D adds these texts, verbatim (`copy.files` in `src/web/copy/ui.ts`):

  | Place | Text |
  |---|---|
  | Search field (label / hint) | `Zoeken` / `Zoek op bestandsnaam.` |
  | Sort (label / options) | `Sorteren` / `Nieuwste eerst`, `Naam A–Z` |
  | Empty state of a search without results | `Geen bestanden gevonden. Pas je zoekopdracht aan.` |

  Other messages (for example `NOT_FOUND`, `VALIDATION`) use the existing texts from `src/core/web/copy/errors.ts`.
- **Focus order and keyboard**: page title → upload button → search field → sort (→ "Filters wissen" when a search is active;
  part D) → table (per row download, delete). The dialog puts focus on the
  file field and gives it back to the upload button after closing; after a delete the focus goes to the table or the empty state. Everything works with Tab, Enter and Escape.

## Acceptance criteria

**Part A**

- **files/AC-1** — Given the contract test suite, when it runs against the local adapter, then upload, `stat`, download, idempotent
  `delete`, refusal of an expired URL and refusal of a second upload on the same key succeed; an adapter that accepts an expired URL,
  allows a second upload or leaves out `attachment` or `application/octet-stream` makes the suite fail. Test: `src/core/api/storage/local.test.ts`
- **files/AC-2** — Given `APP_ENV=staging` or `production`, when someone opens `/api/dev/files/<token>`, then 404 (integration test with the
  app built for that `APP_ENV`). Test: `src/core/api/server/compose-files.test.ts`
- **files/AC-3** — Given a token for key X, when it is used for key Y, with another method, with another type, after
  expiry, after a restart of the process or with a changed signature, then 403 with `{ code: 'FORBIDDEN', requestId }` and
  nothing is written or read. Test: `src/core/api/storage/local.test.ts`
- **files/AC-4** — Given an upload token for N bytes, when the body is larger than N, then 413 (`PAYLOAD_TOO_LARGE`) and the object does not
  exist; for an existing object 409 (`ALREADY_EXISTS`) and the content stays the same. Test: `src/core/api/storage/local.test.ts`
- **files/AC-5** — Given an adapter with `uploadOrigin` O, then `connect-src` in the headers of `createWebApp` contains exactly `'self'` and O;
  with `uploadOrigin` `null`, without an adapter and in `vite.config.ts` exactly `'self'`. Test: `src/core/api/http/security-headers.test.ts`
- **files/AC-6** — Given `FILE_LIMITS` with a value above a hard limit, `pendingTtlSeconds ≤ uploadUrlTtlSeconds` or an empty
  `allowedTypes` with an adapter, when the API starts, then `createApp` refuses with a message that names the key. Test: `src/core/shared/file-limits.test.ts`
- **files/AC-30** — Given a route with `prepare`:
  - during `prepare` there is no open transaction and the request holds no connection from the pool (the test measures the number of checked-out
    connections of the pool during `prepare`: 0 for this request);
  - the rate limit counts exactly once per request;
  - an error from `prepare` reaches the response only if the handler calls `ctx.prepared()`, so never before role, permission, MFA,
    `ensureAvailable()` and own-row check: a user without a role gets `FORBIDDEN` and an admin without MFA `MFA_REQUIRED`, also when
    `prepare` fails, never `STORAGE_UNAVAILABLE`. Test: `test/rails/check-storage-adapters.test.ts`

  A route without `prepare` behaves as before (existing route tests stay green). Given a `defineFileStorage` adapter without a
  test file with `fileStorageContract`, then `pnpm check:storage-adapters` fails.
- **files/AC-31** — Given an `:id` that is not a uuid (for example `..%2Fx` or `abc`), when `complete`, `download` or `DELETE` comes, then
  `VALIDATION` and `stat` is not called; given a key that does not match `^files/<uuid>$`, then `createFileService` does not call the
  adapter. Test: `src/core/api/storage/service.test.ts`

**Part B**

- **files/AC-7** — Given a `user`, when they upload an allowed file within the size, then it is in the list on `/bestanden` with name, size and
  upload date and a toast "Bestand geüpload." shows. Test: `src/web/features/files/upload-schema.test.ts`
- **files/AC-8** — Given a type outside `allowedTypes`, when `POST /api/files` comes, then `FILE_TYPE_NOT_ALLOWED` and no row. Test: `src/web/features/files/upload-schema.test.ts`
- **files/AC-9** — Given `sizeBytes` above `FILE_LIMITS.maxBytes` (also above `MAX_FILE_BYTES`), then `FILE_TOO_LARGE`, not `VALIDATION`, and
  no row; the UI already shows "Dit bestand is te groot." before the request. Test: `test/api/files.int.test.ts`
- **files/AC-10** — Given an object that the test puts directly in `FILES_LOCAL_DIR` under the key, with a different size than the request,
  when `complete` comes, then `FILE_UPLOAD_INCOMPLETE`, the row stays unchanged `pending` and it is not in the list. Test: `test/api/files.int.test.ts`
- **files/AC-11** — Given no object under the key, when `complete` comes, then `FILE_UPLOAD_INCOMPLETE` and the row stays unchanged `pending`. Test: `test/api/files.int.test.ts`
- **files/AC-12** — Given a `ready` file, when `complete` comes again, also twice at the same time, then each time 200 with the same
  file and `completed_at` and the other columns stay unchanged. Test: `test/api/files.int.test.ts`
- **files/AC-13** — Given users A and B and a file of A, when B does `complete`, `download` or `DELETE` on that id, then the same
  HTTP status and code (`NOT_FOUND`) as for an unknown id; `GET /api/files` of B does not contain it. Test: `test/api/files.int.test.ts`
- **files/AC-14** — Given `pending` rows, then they are not in `GET /api/files` and `download` gives `NOT_FOUND`. Test: `test/api/files.int.test.ts`
- **files/AC-15** — Given a download URL, then it expires after `downloadUrlTtlSeconds`, it delivers `Content-Disposition: attachment` with the
  original name and `Content-Type: application/octet-stream`, and `expiresAt` in the response lies no further than that period. Test: `test/api/files.int.test.ts`
- **files/AC-16** — Given 99 own files (`pending` and `ready` together), when two starts come in at the same time, then exactly
  one succeeds and the other gives `FILE_LIMIT_REACHED`; at 100 every start gives `FILE_LIMIT_REACHED`. Test: `test/api/files.int.test.ts`
- **files/AC-17** — Given a file, when the owner deletes it after confirmation, then it disappears from the list, a toast
  "Bestand verwijderd." shows, the key is in `app.file_deletions` and `download` then gives `NOT_FOUND`. Test: `test/api/files.int.test.ts`
- **files/AC-18** — Given an admin without MFA, then all five `/api/files` routes give `MFA_REQUIRED`, also without an adapter and also when
  `prepare` fails; anonymous `UNAUTHENTICATED`. Test: `src/shared/permissions.test.ts`
- **files/AC-19** — Given a request with a field that is not in the contract (also `ownerId`, `storageKey` or `status`), then `VALIDATION`. Test: `test/api/files.int.test.ts`
- **files/AC-20** — Given a file name with control characters, empty or above `MAX_FILENAME_LENGTH`, then `VALIDATION`; no name, not even `../x.pdf`,
  ever ends up in `storage_key` (which is always `files/<id>`). Test: `test/api/files.int.test.ts`
- **files/AC-21** — Given no adapter and a user with role, permission and (for an admin) MFA, then all five `/api/files` routes give
  `STORAGE_UNAVAILABLE`, also for an id of someone else, and the API starts without extra env. Without role, permission or MFA, AC-18 or AC-30 takes precedence. Test: `test/api/files.int.test.ts`
- **files/AC-22** — Given `/bestanden` at 375 and 1280 px with the default values, then no axe violations, the upload works with the
  keyboard alone and the help text reads "Toegestaan: PDF. Maximaal 10 MB.". Test: `e2e/files.spec.ts`
- **files/AC-23** — Given an upload that reached `complete`, when the old upload URL is used again, then it fails and
  the content stays the same (write-once, AC-4). Test: `test/api/files.int.test.ts`

**Part C**

- **files/AC-24** — Given a row in `app.file_deletions`, when `files.delete-blobs` runs, then it calls `delete` and the row disappears. Test: `test/jobs/files-delete-blobs.int.test.ts`
- **files/AC-25** — Given a `delete` that fails, then the row stays, `attempts` rises, and a next run picks it up only after `claimed_until`. Test: `test/jobs/files-delete-blobs.int.test.ts`
- **files/AC-26** — Given two runners at the same time, then only one of them claims a key. Test: `test/jobs/files-delete-blobs.int.test.ts`
- **files/AC-27** — Given a `pending` row with `upload_expires_at` in the past, when `app.purge_expired` runs, then the row disappears
  and the key is in `app.file_deletions`; a `ready` row stays. Test: `db/tests/file_deletions.sql`
- **files/AC-28** — Given an account with files, when `better_auth."user"` of that account disappears (cascade, also through
  `app.delete_account` once ST-05 delivers it), then all its keys are in `app.file_deletions` and after one run of the job the objects no longer exist. Test: `test/jobs/files-delete-blobs.int.test.ts`
- **files/AC-29** — Given no adapter, then the API does not register the job `files.delete-blobs`; with an adapter it does. `ServerConfig.jobs`
  as a function gets the `FileService` of `composeFiles`; as a list it works as before (core test, R-ARCH-02).
  Test: `src/core/api/server/compose-jobs.test.ts`, `test/jobs/files-delete-blobs.int.test.ts`.
- **files/AC-32** — Given a row in `app.file_deletions` with `queued_at` less than `uploadUrlTtlSeconds + FILE_DELETION_MARGIN_SECONDS`
  ago, when `files.delete-blobs` runs, then it does not claim it and does not call `delete`; after that period it does. `app.claim_file_deletions`
  refuses a `p_min_age_seconds` outside 0 to `MAX_FILE_URL_TTL_SECONDS`. If `uploadUrlTtlSeconds + FILE_DELETION_MARGIN_SECONDS`
  is greater than `MAX_FILE_URL_TTL_SECONDS`, then `deletionMinAgeSeconds`, and with it `appJobs`, throws at registration, with or without
  an adapter (startup error, not only in the first round); equal to the limit is allowed.
  Test: `test/jobs/files-delete-blobs.int.test.ts`, `db/tests/file_deletions.sql`, `src/api/jobs/files.test.ts`,
  `src/api/jobs/index.test.ts`.
- **files/AC-33** — Given a PUT to the local adapter with a token that is valid at the start, when the token expires before the
  body is in, then 403 `FORBIDDEN`, no object exists under the key and nothing is left behind in the temporary folder.
  Test: `src/core/api/storage/local.test.ts`.

**Part D**

- **files/AC-34** — Given users A and B with `ready` files, when A requests `GET /api/files?q=<part>`, then the list holds exactly
  the own `ready` files of A whose name contains that part, case-insensitive (`OFF` finds `offerte.pdf`); `%`, `_` and `\` in `q`
  match only themselves; a matching file of B or a matching `pending` file of A is never in it; a `q` of only spaces gives the
  whole list and a `q` above `MAX_SEARCH_LENGTH` gives `VALIDATION`. Test: `test/api/files-search-sort.int.test.ts`
- **files/AC-35** — Given files with names that differ in case and files with the same name, when `GET /api/files?sort=name-asc`
  comes, then the order is by name A–Z without regard to case, equal names newest first (and on an equal time by id
  descending); without `sort` the order is newest first as before. Paging with `limit` and the cursor over several pages, with and
  without `q`, gives each file exactly once in the same order as one long page, for both sorts; a cursor of the other sort, a
  tampered cursor or an unknown `sort` gives `VALIDATION`. Test: `test/api/files-search-sort.int.test.ts`
- **files/AC-36** — Given `filesSearch`, then the contract loads (the cursor budget of `name-asc` fits `MAX_CURSOR_LENGTH`), a
  `name-asc` cursor for a name of `MAX_FILENAME_LENGTH` characters that all need JSON escaping round-trips through
  `decodeListCursor`, and `filesSearch.web` drops the default sort from the URL and turns an unknown `sort` or a too long `q` into
  the default; on the real stack a `name-asc` page that ends on such a name gives a cursor that the route decodes into the next
  page. Test: `src/shared/contracts/files-search.test.ts`, `test/api/files-search-sort.int.test.ts`
- **files/AC-37** — Given `/bestanden`, when the user types in "Zoeken" or chooses "Naam A–Z" under "Sorteren", then the URL holds
  `q` and `sort=name-asc` and the list is requested with them; opening `/bestanden?q=offerte&sort=name-asc` shows both values in the
  toolbar and requests the list with them; while the new list loads, the old rows stay with `aria-busy="true"` on the table;
  "Nieuwste eerst" removes `sort` from the URL; "Filters wissen" removes `q` and keeps `sort`. Test: `src/web/features/files/files-search.test.tsx`
- **files/AC-38** — Given a search without results, then the page shows "Geen bestanden gevonden. Pas je zoekopdracht aan." and not
  "Je hebt nog geen bestanden."; without files and without `q` it shows "Je hebt nog geen bestanden."; on the real stack, at 375
  and 1280 px without axe violations, a user searches and sorts their uploaded files with the keyboard alone and sees only the
  matching ones in the chosen order. Test: `src/web/features/files/files-search.test.tsx`, `e2e/files-search-sort.spec.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Upload URL expired before the upload | adapter refuses; `complete` finds no object | `FILE_UPLOAD_INCOMPLETE` |
| Upload URL expires while the body is coming in | local adapter refuses before the rename (AC-33); with a provider the margin of part C covers it | adapter `FORBIDDEN`; `complete` → `FILE_UPLOAD_INCOMPLETE` |
| Upload within the URL period, `complete` never called | row expires after `pendingTtlSeconds` (> URL period), object gone through the queue | — |
| Differing upload | row stays `pending`; user starts a new upload; the old one expires | `FILE_UPLOAD_INCOMPLETE` |
| `complete` twice at the same time | one sets `ready`, the other touches 0 rows, reads again and also returns 200 | — |
| Download URL already issued, file then deleted or account blocked | URL works until it expires, at most 60 s (ADR 0060 Gevolgen) | — |
| Double `DELETE` | second gives `NOT_FOUND` | `NOT_FOUND` |
| Two uploads with the same name | two rows; the name is not a key | — |
| Provider unreachable at `complete` (`stat`) | row unchanged | `STORAGE_UNAVAILABLE` |
| User closes the dialog during the upload | upload finishes or aborts; `pending` row expires | — |
| Local API restarts between start and upload | token invalid (403); `complete` fails; new upload | `FILE_UPLOAD_INCOMPLETE` |
| Search or sort changes while "Meer laden" is busy (part D) | the new search starts at the first page; the old cursor is not reused | — |
| A file is uploaded or deleted between two pages of `name-asc` (part D) | keyset paging: no duplicate and no gap for the rows that stay; a new row before the cursor shows after a refresh | — |
| Upload while a search is active (part D) | the search stays (as inviting on the accounts list); a new file that does not match `q` is not shown, the toast still confirms the upload | — |
| Shared URL with an old or unknown `sort` (part D) | the page falls back to "Nieuwste eerst"; the API would give `VALIDATION`, but the web never sends it | — |

## Also affects

- **Database**: `check:migrations` (two migrations: part B and part C), `check:secdef` (`app.enqueue_file_deletion`,
  `app.claim_file_deletions`, `app.finish_file_deletion`), `pnpm test:db` with pgTAP on every policy (`files_select_own`, `files_insert_own`,
  `files_update_own`, `files_delete_own`, `files_definer_select`, `files_definer_delete_expired`, `file_deletions_definer_all`),
  `db/tests/functies.sql` (all three functions), the invariant on `app.retention` and the table pattern (`db/tests/invarianten.sql`).
- **Security suite** (tester): `test/security/resources.ts` with `routeClassificatie` `POST /files` → `create`, `GET /files` → `list`,
  `GET /files/:id/download` → `read`, `POST /files/:id/complete` → `update`, `DELETE /files/:id` → `delete` (scope `eigenaar`); samples with
  `status = 'ready'` (otherwise list and download hide them), `createTweede` with two `ready` files per user. The suite runs with
  the local adapter connected: `test/security/fixtures.ts` and `test/api/account-harness.ts` (which build `buildApp` with services) get
  `files` passed in.
- **Permissions**: test per forbidden role in `src/shared/permissions.test.ts` (`files:read`, `files:write`: anonymous, admin without MFA);
  `src/web/routes.test.tsx` (menu per role).
- **Core** (part A; protected, owner approval or an exact task mandate): `src/core/api/storage/` (new), `src/core/api/route/kit.ts` and
  `src/core/api/http/create-app.ts` (pre-step `prepare`, startup checks, dev route), `src/core/api/http/security-headers.ts` with
  `src/core/api/http/web.ts`, `src/core/shared/limits.ts`, `src/core/shared/errors.ts` and `src/core/web/copy/errors.ts` (only
  `STORAGE_UNAVAILABLE`), `src/core/web/lib/format.ts` (`format.bytes`), `src/core/web/lib/api-client.ts`, `src/core/web/ui/input.tsx` and the catalog.
  Part C (owner approval 2026-11-29): `src/core/api/server/compose.ts` (`ServerConfig.jobs` as a function with `{ files }`) with its core test.
- **Other protected paths**: `vite.config.ts`, `src/api/server.ts`, `src/api/env.ts` (new, `FILES_LOCAL_DIR`), `scripts/` and
  `package.json` (`check:storage-adapters`, included in `gate:fast` and the gate registry), `docs/framework.md`, `docs/roadmap.md`, and the
  test files above.
- **App**: `src/api/app.ts`, `src/api/services.ts`, `src/shared/permissions.ts`, `src/shared/errors.ts` and `src/web/copy/errors.ts` (four codes),
  `src/shared/limits.ts`, `src/web/copy/ui.ts` (texts, `fileTypeLabels`), `db/ids.json`, `src/web/lib/nav.ts`.
- **`docs/framework.md` §3** (build PR of part A, by the build or main session): a row "File storage" in the ports table; the rule about a
  direct data API of the provider: for storage only signed URLs from the API, Storage policies, public buckets and listing stay off, and
  the smoke test proves that a browser session without a signed URL reads or writes nothing; a row in the exception table for
  `/api/dev/files/:token`. §1 point 2 (enforce rather than agree) is the ground for `check:storage-adapters`.
- **`docs/roadmap.md`** (by the main session, along in the build PR of part A; a decision PR holds only `docs/adr/` and `docs/specs/`, ADR 0046): the storage part of ST-11 becomes active with a reference to this
  spec and ADR 0060; notifications stays parked. Three differences from "Done when": (1) the template does add tables, routes and a
  screen to every app, which are inert without an adapter (`STORAGE_UNAVAILABLE`, no env, no job); (2) the provider ADR and
  dependency approval belong to the app, not to the template; (3) "cleaning up orphaned files" covers objects with a row (queue
  and retention catalog), not a reconciliation of objects without a row (see "Out of scope").
- **Part D**: `src/shared/contracts/files.ts`, `src/shared/limits.ts` (`FILE_ID_LENGTH`), `src/api/routes/files.ts`,
  `src/web/routes/_app/bestanden.tsx`, `src/web/features/files/` (page and `queries.ts`), `src/web/copy/ui.ts`; the section "Files"
  of `docs/gouden-pad.md` and a fragment in `docs/template-changelog.d/`. No core, no database, no permission, no security-suite
  declaration change (`GET /files` stays `list`).
- **Other docs** in the build PRs: `docs/gouden-pad.md` (section "Files", OV-12), a runbook for an app adapter (CORS, conditional
  writes, lifecycle, region), `CHANGELOG.md` with "Bij een update".

## Out of scope

- A production adapter or provider: per app an ADR in `docs/adr/`.
- Sharing files or linking them to another resource; virus scanning; content checks on magic bytes; previews and thumbnails; versions.
- A reconciliation that searches the storage for objects without a row (the port has no `list`); such objects arise only outside
  this flow and then call for an app ADR.
- Progress bar while uploading (no `XMLHttpRequest`; only a busy state).
- Notifications (another part of ST-11).

## Test plan

- **pgTAP** (tester): every policy by name; B sees, changes and deletes 0 rows of A; insert with the `owner_id` of someone else → `42501`;
  no privilege on `id`, `owner_id`, `storage_key`, `created_at`; `storage_key` is always `files/<id>`; CHECK limits equal to `limits.ts`;
  the status CHECK refuses `ready` with `upload_expires_at` and `pending` without it; `files_definer_select` and `files_definer_delete_expired` see and
  touch no `ready` row and no `pending` row within the period (AC-27); the trigger fills the queue on delete and on cascade (AC-28);
  `app_authenticated` has no access to `app.file_deletions`; `app_jobs` only `execute` on the two job functions.
- **Unit**: contract test suite against the local adapter with an injectable clock (AC-1, AC-3, AC-4, AC-23); CSP (AC-5); startup checks (AC-6);
  route kit with `prepare` (AC-30: pool measurement on `createWithUser` with an instrumented pool (counting `connect`/`release`), not with the test kit `beginTestDb` (one fixed connection with savepoints), one rate-limit count, user without a role and admin without MFA with a failing `prepare`);
  key check and timeout of `createFileService` (AC-31); fixtures of `check:storage-adapters` (AC-30); `format.bytes`; form derivation from `File`; `Input` variant in the catalog.
- **Integration** (`test/api/files.int.test.ts`, real local stack, local adapter): AC-2, AC-8 to AC-21 and AC-31, with race tests for AC-12 and
  AC-16 (two simultaneous requests); AC-10 by writing directly into `FILES_LOCAL_DIR`; per forbidden role and admin without MFA; a test that
  the advisory-lock namespace of files differs from that of the jobs.
- **Security suite**: `files` in `test/security/resources.ts` (see "Also affects").
- **E2E** (`e2e/files.spec.ts`, axe at 375 and 1280 px): AC-7, AC-17, AC-22, plus the error messages of AC-8 and AC-9 in the UI.
- **Part C**: integration with `runJobsOnce` (AC-24 to AC-26, AC-28, AC-29, AC-32), with an adapter that can give an error; AC-27 and the
  limits of the claim functions in pgTAP (`db/tests/file_deletions.sql`).
- **Part D** (no separate tester: not risk work, the isolation does not change; the developer writes the failing tests first, in new
  files): integration AC-34 and AC-35 against the real stack (rows inserted directly as `ready` through the test kit, two users);
  unit AC-36 on the contract; web AC-37 and AC-38 with a mocked API through the app router (like `files-page.test.tsx`); e2e AC-38
  with axe at 375 and 1280 px. The existing part B tests stay unchanged and green.

## Open questions

A question without a recommendation (the owner chooses) blocks `goedgekeurd`; a question with a recommendation may stay. `check-docs` counts every line in this section with the warning sign and "open" (also with U+FE0F or a capital letter, also without a bullet).

Owner decisions on 2026-10-27: OV-1 to OV-5 and OV-16 chosen, OV-6 to OV-15 according to the recommendation; after the first spec review
OV-17, OV-18 and the dev route outside CSRF and `bodyLimit`; after the second OV-19, OV-20 and OV-21; after the third the shape of OV-20 (two `withUser()` calls).

- **OV-1 ✅ decided** — `MAX_FILE_BYTES = 26_214_400` (25 MB) in core; `FILE_LIMITS.maxBytes` default `10_485_760` (10 MB).
- **OV-2 ✅ decided, changed by OV-16** — Every app specifies `allowedTypes`; `createApp` refuses an empty list with an adapter (AC-6).
  The template does supply one example (OV-16).
- **OV-3 ✅ decided** — `uploadUrlTtlSeconds` 300, `downloadUrlTtlSeconds` 60, `pendingTtlSeconds` 86400; hard limits
  `MAX_FILE_URL_TTL_SECONDS` 900 and `MAX_FILENAME_LENGTH` 255.
- **OV-4 ✅ decided** — All texts verbatim as in "Reuse and UX".
- **OV-5 ✅ decided** — `maxPerUser` default 100 files, no quota in bytes; `FILE_LIMIT_REACHED` and AC-16 stay.
- **OV-6 ✅ decided** — Upload directly to the storage with a signed URL and a `complete` step with `stat`, not through the API (ADR 0060 point 3).
- **OV-7 ✅ decided** — Local adapter behind `/api/dev/files/:token`, only with `APP_ENV=local`/`test`, outside CSRF and `bodyLimit` with the
  replacing protection from "Local adapter and dev route" (ADR 0060 point 6). No default storage: elsewhere the route does not exist (AC-2).
- **OV-8 ✅ decided** — Storage folder `FILES_LOCAL_DIR`, default `<os.tmpdir()>/app-files-local`; never in `src/`.
- **OV-9 ✅ decided** — Routes and `/bestanden` belong to the starting content of the app (ADR 0040 point 13), like account management; without an adapter
  they give `STORAGE_UNAVAILABLE` (AC-21); an app without files removes the feature.
- **OV-10 ✅ decided** — An admin does not see or delete files of others; only account deletion cleans them up (AC-28).
- **OV-11 ✅ decided** — File picker as a variant of `Input` (`type="file"`); no new component, no drag and drop.
- **OV-12 ✅ decided** — Now a section "Files" in `docs/gouden-pad.md` that points to `/bestanden` as an example, plus how an app links a
  file to its own resource (column `file_id` with a foreign key and owner check); a generator option only when a second app
  needs that pattern (framework §1, P1), under ST-06.
- **OV-13 ✅ decided** — Rate-limit category `schrijven` for `POST /api/files`, `complete` and `DELETE`; `lezen` for the list and `download`.
- **OV-14 ✅ decided** — No audit of upload and delete in the template; an app can register actions with `defineAuditActions`.
- **OV-15 ✅ decided** — Once ST-05 delivers the exporter, the metadata (name, type, size, date) is in the GDPR export; the content through the
  existing download.
- **OV-16 ✅ decided** — The template supplies `allowedTypes: ['application/pdf']` as an example that an app adjusts; no separate test list.
- **OV-17 ✅ decided** — Differing upload: `FILE_UPLOAD_INCOMPLETE` without a change; the row stays `pending` and expires (AC-10). No status `rejected`.
- **OV-18 ✅ decided** — Error codes: only `STORAGE_UNAVAILABLE` in core; the four `FILE_*` codes in the app (ADR 0040 points 10 and 13).
- **OV-19 ✅ decided** — Signing key of the dev route: 32 random bytes per process, not derived from `AUTH_SECRET` or
  another existing secret.
- **OV-20 ✅ decided** — Route kit in two phases through two `withUser()` calls: first only the rate limit with an empty `work`, then
  `prepare` without an open transaction or a held connection, then the route without a second rate-limit count; `src/core/api/db` stays
  unchanged and the extra empty transaction is a deliberate cost. An error from `prepare` is kept as a value and thrown only through `ctx.prepared()`.
  Making a URL is synchronous local signing (ADR 0060 point 7).
- **OV-21 ✅ decided** — The contract test suite is exported, and `check:storage-adapters` ties every app adapter to it (ADR 0060 point 2).
- **OV-23 ✅ decided** (part D, from the brief of the main session; where it is silent, the option closest to the admin accounts
  list): sort values `nieuwste` (unchanged default) and `name-asc`; name sort case-insensitive like `lower(naam)` of the accounts
  list, equal names newest first; the raw name in the cursor (budget, see "Search and sort"); `ListToolbar` without filters and
  without a count line (the files list keeps the "Meer laden" of `DataTable`); the empty state of a search has no own
  "Filters wissen" button, the one in `ListToolbar` does that, as the accounts page does today (spec lijstpagina asks for a
  button in the empty state; this follows the accounts code); an upload keeps the active search; texts in the table at "All visible text verbatim";
  no index and no migration (at most 100 rows per owner).
- **OV-22** — Value of `STORAGE_CALL_TIMEOUT_MS`, the timeout on `stat` in `createFileService`. Recommendation: 5000 ms: ample for one
  metadata call to a provider, short enough not to hold a request on a hanging provider; an overrun becomes
  `STORAGE_UNAVAILABLE`.
