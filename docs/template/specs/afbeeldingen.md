---
status: proposed # voorstel | goedgekeurd | vervallen — architect of hoofdsessie zet de status in het voorstel, de merge door de eigenaar is het besluit (ADR 0046); gebouwd volgt uit de AC-dekking (ADR 0104)
namespace: images
---

# Showing images: view URL and files on a resource

Extension of the spec [bestandsopslag](bestandsopslag.md) (`goedgekeurd`, not yet built). That spec covers uploading, an own
list, downloading as an attachment and deleting, and puts "bestanden delen of aan een andere resource koppelen" and "previews" out of
scope. This spec adds exactly those two, only for raster images. Trigger: request from the owner (2026-11-23),
app need: an app shows an image on a row (for example on an article) to everyone who may read the row.

**Needs a decision PR first.** [ADR 0060](../adr/0060-bestandsopslag-als-poort.md) point 2 and R-STOR-02 now require that every
download is an attachment with a neutral type. Showing an image on screen conflicts with that. The decision PR revises
ADR 0060 (new point: view URL for a fixed list of raster types) and R-STOR-02; only after that can this spec become `goedgekeurd`.

Build in two parts, each its own PR:

| Part | Content | Waits for | ACs |
|---|---|---|---|
| **A — view URL** | `createViewUrl` on the port and in the contract test suite, local adapter, `img-src` in the CSP, limits, field `view` in `GET /api/files`, preview on `/bestanden` | bestandsopslag parts A and B built; decision PR | AC-1 to AC-9 |
| **B — file on a resource** | the link pattern (column, foreign key, policy), the check on it, section in the golden path, example on `/design-system` | A | AC-10 to AC-15 |

Production follows the limit of the file storage: no storage in production until its part C is built (R-STOR-04).

## Goal

An app shows an uploaded image on screen to everyone who may read the row it belongs to, through a short-lived
view URL and without a public bucket.

## Roles and who sees what

| Role | Own image | Image on a row the role may read | Other images |
|---|---|---|---|
| anonymous | nothing (`UNAUTHENTICATED`) | nothing | nothing |
| every role with `files:read` | view URL, download, delete (as in bestandsopslag) | only a view URL, through the route of that resource; no download as an attachment, no delete | nothing: `NOT_FOUND` |
| an admin role | as above, with MFA | as above, with MFA | nothing |

Who may replace or remove the image on a row is decided by the permission of that resource (the link field is an ordinary
column of the row). The owner of the file stays the uploader (OV-3).

## Data changes (with grants)

**Part A**: no migration. Whether a file is an image follows from `content_type` and the fixed list in core.

**Part B**: the template gets no extra table. The pattern an app puts in its own migration per link:

- column `<naam>_file_id uuid references public.files(id) on delete set null` on the resource table, with the existing
  column grants of that table (`insert`/`update` on the column for whoever may write the row);
- one extra `select` policy on `public.files`, `to app_authenticated`:
  `using (exists (select 1 from public.<resource> r where r.<naam>_file_id = files.id))`. The subquery runs under the RLS of
  the resource table: the file is readable for exactly those who read a row that points to it. The name is
  `files_select_via_<resource>_<naam>`;
- a trigger on the resource table (through one core function `app.check_linked_image()`, `security definer`, owner `app_definer`,
  `set search_path = ''`, class `intern`) that refuses on `insert` or `update` of the column if the file is not `ready`,
  has no type from `VIEWABLE_IMAGE_TYPES` or does not belong to the actor (42501 → `FORBIDDEN`);
- no extra `update` or `delete` policy: writing and deleting stay with the owner of the file.

The function `app.check_linked_image()` comes in a core migration in part B, with a line in `db/tests/functies.sql`.

## Routes and error codes

| Method | Path | Permission | Change |
|---|---|---|---|
| GET | `/api/files` | `files:read` | every item gets `view: { url, expiresAt } \| null`: filled for a `ready` file with a type from `VIEWABLE_IMAGE_TYPES`, else `null` |
| GET | `/api/files/:id/download` | `files:read` | unchanged; stays an attachment, also for an image |

No new route and no new error code. A resource route of the app includes the view URL in its own response:
`ctx.services.files.viewOf(file)` returns `{ url, expiresAt } | null` for a row from `public.files` that the query (under RLS)
has read. Creating a URL is synchronous local signing (ADR 0060 point 2), so a list with images costs no
call to the storage and no prior step. Without an adapter `viewOf` returns `null`; the resource route itself keeps working.

**Port** (`src/core/api/storage/`): `defineFileStorage` gets a fifth method
`createViewUrl({ key, contentType, ttlSeconds })` → `{ url }`, synchronous. The response has exactly the given
`Content-Type`, `Content-Disposition: inline` without a file name, `X-Content-Type-Options: nosniff`,
`Cache-Control: private, max-age=<ttlSeconds>` and, where the provider allows it, `Content-Security-Policy: sandbox`.
`viewOrigin`: the origin for `img-src`, or `null` if the URLs are on `APP_ORIGIN`. `createFileService` calls
`createViewUrl` only for a type from `VIEWABLE_IMAGE_TYPES` and a key that matches `^files/<uuid>$`.

**Limits**. Hard in `src/core/shared/limits.ts`: `VIEWABLE_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif']`
(no `image/svg+xml`: SVG can contain script; no `image/gif`, OV-2) and the existing `MAX_FILE_URL_TTL_SECONDS`. In
`FILE_LIMITS` of the app: `viewUrlTtlSeconds` (default `300`). An app that allows images puts the desired types in
`allowedTypes`; `createApp` refuses `viewUrlTtlSeconds` above the hard limit.

**CSP**: `contentSecurityPolicy` gets an optional extra origin for `img-src`, next to `'self' data:`. The production server
gets `viewOrigin` from the adapter; `vite.config.ts` uses the local adapter and passes nothing extra.

**Local adapter**: the token of the dev route gets a third kind (`view`), bound to key, expiry time and type; `GET`
with such a token responds with the headers above.

## Integration

n/a — the template calls no external service: the local adapter delivers the view URL. An app builds a production adapter
itself, with the provider in an app ADR (spec [bestandsopslag](bestandsopslag.md)).

## Copy the shape of

- `db/migrations/20261009194039_user_roles.sql` — policy and grants in the same migration.
- `db/migrations/20261012200000_account_blocking.sql` — function of `app_definer` with `set search_path = ''`.
- `db/tests/user_roles.sql` — pgTAP per policy by name.
- `src/core/api/http/security-headers.ts` — one place for the CSP; the optional `img-src` origin is added here.
- `src/core/web/ui/image.tsx` — existing component with a fixed ratio, mandatory `alt` and a text if the image does not load.
- `src/web/features/accounts/queries.ts` — key factory and refreshing.
- `e2e/ui-weergave-basis.spec.ts` — e2e of `Image` with axe at 375 and 1280 px.

## Reuse and UX

- **Existing components**: `Image` (`ratio`, `alt`, `unavailableText`), `DataTable`, `Gallery`, `AsyncView`. No new component.
- **Preview on `/bestanden`** (part A): an extra first column with `Image` (`ratio="square"`) for items with `view`; an
  item without `view` shows nothing in that column. `alt` is the file name.
- **Expired URL**: the query of a list with view URLs gets a `staleTime` of half of `viewUrlTtlSeconds` and
  refreshes on return to the tab; if an image still does not load, `Image` shows its `unavailableText`. No
  automatic retry per image.
- **Choosing an image for a row** (part B, pattern for apps): the existing upload flow from the file storage
  (`POST /api/files` → upload → `complete`), after which the mutation of the resource writes the `id` into the link field. The
  form shows the chosen image with `Image` and a button to remove it.
- **States**: loading (`AsyncView` of the list), empty (no image: nothing or the empty state of the feature), error
  (`unavailableText`), busy (`busy` on the upload button), success (toast of the feature), stale (refresh as above).
- **All visible text verbatim** (`src/web/copy/ui.ts`):

  | Place | Text |
  |---|---|
  | Preview column header | "Voorbeeld" |
  | `unavailableText` | "Afbeelding niet beschikbaar" |
  | Button in a form with a linked image | "Afbeelding kiezen" / "Afbeelding verwijderen" |

- **Focus order and keyboard**: an image is no Tab stop; the buttons follow the order of the form.

## Acceptance criteria

**Part A**

- **images/AC-1** — Given the contract test suite, when it runs against the local adapter, then a view URL delivers the
  given `Content-Type`, `Content-Disposition: inline` without a file name and `X-Content-Type-Options: nosniff`, and it
  refuses after `ttlSeconds`; an adapter that returns another type, leaves out `nosniff` or accepts an expired URL makes the
  suite fail. Test: `src/core/api/storage/contract-view.test.ts` (new)
- **images/AC-2** — Given a file with a type outside `VIEWABLE_IMAGE_TYPES` (also `image/svg+xml` and `text/html`), then
  `createFileService` does not call `createViewUrl` and `view` is `null`. Test: `src/core/api/storage/file-service-view.test.ts` (new)
- **images/AC-3** — Given a view token for key X, when it is used for key Y, as an upload, as a
  download, after expiry or with a changed signature, then 403 and nothing is read or written. Test: `test/api/images-dev-route.int.test.ts` (new)
- **images/AC-4** — Given an adapter with `viewOrigin` O, then `img-src` holds exactly `'self'`, `data:` and O; with `null`,
  without an adapter and in `vite.config.ts` exactly `'self'` and `data:`. Test: `src/core/api/http/security-headers-img.test.ts` (new)
- **images/AC-5** — Given `viewUrlTtlSeconds` above `MAX_FILE_URL_TTL_SECONDS`, when the API starts, then `createApp` refuses
  with a message that names the key. Test: `src/core/api/http/create-app-images.test.ts` (new)
- **images/AC-6** — Given an own `ready` image and an own `ready` pdf, then in `GET /api/files` only the
  image has a `view` with `expiresAt` no further than `viewUrlTtlSeconds`; a `pending` image is not in it. Test: `test/api/images.int.test.ts` (new)
- **images/AC-7** — Given users A and B and an image of A without a link, then no response to B holds a
  view URL for it. Test: `test/api/images.int.test.ts` (new)
- **images/AC-8** — Given no adapter, then `viewOf` is `null` and a route that uses it returns its ordinary response. Test: `test/api/images.int.test.ts` (new)
- **images/AC-9** — Given `/bestanden` with an image and a pdf at 375 and 1280 px, then the row of the image shows
  a preview with the file name as `alt`, the row of the pdf none, and axe finds no violations. Test: `e2e/images.spec.ts` (new)

**Part B**

- **images/AC-10** — Given a resource table with the link pattern, a row that points to an image of A and a
  user B who may read the row, then B reads the row from `public.files` and nothing else of A; if B may not read the row, then
  not the file either. Test: `db/tests/linked_image.sql` (new)
- **images/AC-11** — Given B from AC-10, then `update` and `delete` by B on the file of A fail (0 rows), and
  `GET /api/files/:id/download` and `DELETE /api/files/:id` return `NOT_FOUND` for B. Test: `test/api/images-linked.int.test.ts` (new)
- **images/AC-12** — Given a writer of the resource, when they set the link field to a file of someone else, a
  `pending` file or a type outside `VIEWABLE_IMAGE_TYPES`, then `FORBIDDEN` and the row stays unchanged. Test: `db/tests/linked_image.sql` (new)
- **images/AC-13** — Given a linked image, when the owner deletes the file or their account disappears,
  then the link field is null, the row keeps existing and the key is in `app.file_deletions`. Test: `db/tests/linked_image.sql` (new)
- **images/AC-14** — Given a migration with a foreign key to `public.files` without `on delete set null`, without the
  policy `files_select_via_<resource>_<naam>` or without the trigger, then the check fails and names table and column; fixtures
  prove each of the three. Test: `test/rails/check-linked-image.test.ts` (new)
- **images/AC-15** — Given the example on `/design-system` (example data only, R-WEB-08), then it shows a row with and
  a row without an image and the state "Afbeelding niet beschikbaar". Test: `e2e/images.spec.ts` (new)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The object has bytes other than an image (the type was right at `complete`) | the browser shows nothing (`nosniff`); `Image` shows `unavailableText` | |
| Two rows point to the same file | allowed; readable through either of them | |
| The link field is cleared | the file keeps existing with the owner and is no longer shared | |
| View URL forwarded to someone else | works until the expiry time, like every signed URL; hence a short term | |
| List with more images than the page size | each page signs only its own rows | |

## Also affects

- `check:migrations`, `check:secdef`, `check:policies`, `db/tests/functies.sql`; the new check from AC-14 in `gate:fast`.
- `docs/framework.md`: R-STOR-02 (view next to attachment) and the CSP rule; `docs/gouden-pad.md`: section "Een afbeelding bij een rij".
- `test/security/resources.ts`: a resource with a link field gets the case "reader without ownership" in its samples.
- The spec bestandsopslag: AC-1 and the port description get the fifth method through a spec change (decision route).
- After ST-05: the owner's GDPR export holds the metadata of a shared file, not of those who can only see it.

## Out of scope

- Resizing, cropping, thumbnails, multiple sizes and `srcset`.
- Content check on magic bytes and virus scan (stays out of scope as in the file storage).
- Showing other types inline (pdf, video, SVG).
- Images for anonymous visitors or in e-mail; public buckets stay off (ADR 0060 point 3).
- Files without a personal owner (OV-3).

## Test plan

- Part A: contract test suite against the local adapter; integration tests against the real stack; e2e on `/bestanden`.
- Part B: pgTAP with a temporary resource table in the test (the template has no app resource); fixtures for the check;
  integration test with a test route from the fixture of the route kit.
- `pnpm gate:fast`, `pnpm gate:slow`, `pnpm ratchet` and `pnpm check:storage-adapters` green; result in the PR.

## Open questions

A question without a recommendation (the owner chooses) blocks `goedgekeurd`; a question with a recommendation may stay. `check-docs` counts every line in this section with the warning sign and "open" (also with U+FE0F or a capital letter, also without a bullet).

- **OV-1** — Revision of ADR 0060 point 2 and R-STOR-02 so that a view URL is allowed next to the attachment. Recommendation: yes, limited
  to the fixed list of raster types in core, with `nosniff` and an own `img-src` origin; without this decision the spec lapses.
- **OV-2** — Which types go in `VIEWABLE_IMAGE_TYPES`. Recommendation: JPEG, PNG, WebP and AVIF; no SVG (script) and no GIF (large,
  motion clashes with `prefers-reduced-motion`).
- **OV-3** — Owner of a linked file. Recommendation: the uploader stays owner and the link lapses
  (`on delete set null`) when their account disappears; consequence: an image on a row can disappear when the uploader is
  deleted. The alternative (files without a personal owner) needs a nullable `owner_id`, an own policy set and an
  own decision on the GDPR export, and is a separate spec.
- **OV-4** — Default for `viewUrlTtlSeconds`. Recommendation: 300 seconds: long enough for a list screen, short enough for a
  forwarded link.
- **OV-5** — An own maximum size for images next to `FILE_LIMITS.maxBytes`. Recommendation: no; one limit per app until
  an app needs both kinds with different limits.
