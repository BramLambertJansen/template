# Storage adapter for an app

Runbook for [bestandsopslag](../template/specs/bestandsopslag.md) and [ADR 0060](../template/adr/0060-bestandsopslag-als-poort.md).
The template ships no production adapter; an app chooses a provider in its own ADR (`docs/adr/`) and builds the adapter itself.

## Shape

- One file in the app, for example `src/api/storage/<provider>.ts`, with the adapter as a named top-level declaration via
  `defineFileStorage({...})` from `src/core/api/storage/port.ts`. The port is in `src/core/api/storage/port.ts` (`FileStorage`).
- A test file that runs `fileStorageContract('<naam>', setup)` from `src/core/api/storage/testing.ts` on exactly that adapter,
  with a real bucket for tests and `globalThis.fetch` as `fetch` in the setup. Without it `pnpm check:storage-adapters` fails
  (`scripts/kit/check-storage-adapters.mjs`).
- Wiring in `src/api/server.ts`: `files: { limits: FILE_LIMITS, storage: <adapter> }`. `runServer` passes the service to
  `createServices(auth, { files })` (`ctx.services.files`), the limits and the dev route to `buildApp`, and the `uploadOrigin` to
  `connect-src` of the SPA (`src/core/api/server/compose.ts`).
- `createUploadUrl` and `createDownloadUrl` are synchronous: sign locally (presigned URL), no network call. A provider
  that needs a call for a URL does not fit the port.

## Setting up at the provider

- **CORS** on the bucket: only `APP_ORIGIN` as origin, method `PUT`, headers `Content-Type` (and whatever the adapter puts in
  `SignedUpload.headers`). No `GET` via CORS: the download is a navigation, not a `fetch`.
- **Conditional writes**: the upload URL writes only if the object does not exist yet (e.g. `If-None-Match: *` in the
  signed headers). The contract test refuses an adapter that allows a second upload on the same key (files/AC-1).
- **Download headers**: the signed GET sets `Content-Disposition: attachment` with `filename*` (RFC 6266),
  `Content-Type: application/octet-stream` and where possible `X-Content-Type-Options: nosniff` (response header overrides).
- **Lifecycle**: no own expiry rule that removes objects that have a row; purging goes through the queue
  `app.file_deletions`: the job `files.delete-blobs` calls `delete` as soon as a key has been in the queue for at least `uploadUrlTtlSeconds` plus
  `FILE_DELETION_MARGIN_SECONDS` (`src/api/jobs/files.ts`, runbook `docs/operations/achtergrondtaken.md`).
  A provider usually checks the upload URL only at the start of the PUT; that margin covers an upload that began just before
  the expiry. `delete` is idempotent: a missing object is not an error. A rule for unfinished multipart uploads is allowed.
- **Region**: the same region as API and database (R-ARCH-06); record it in the app ADR.
- **Access**: bucket private, no listing, no public objects, no Storage policies for the browser (R-PROV-02). The
  smoke test proves that a browser session without a signed URL reads or writes nothing.
- **Keys**: only `files/<uuid>`; `createFileService` (`src/core/api/storage/service.ts`) refuses every other key before
  the adapter. Provider secrets via `readEnv((ctx) => …)` with `secret(ctx, …)` in `src/api/env.ts`.

## Local

Without `storage`, `APP_ENV=local` or `test` uses the local adapter (`src/core/api/storage/local.ts`) on `FILES_LOCAL_DIR`
(default `<os.tmpdir()>/app-files-local`), with the dev route `/api/dev/files/:token`. Elsewhere there is then no adapter and the
file routes return `STORAGE_UNAVAILABLE`.
