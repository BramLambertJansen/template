# Error reference

On an unexpected server error (status ≥ 500) the kit shows "Referentie: <id>" below the error sentence, with the button
**Referentie kopiëren**. The id is the `requestId` from the error body `{ code, requestId }` (R-SEC-02); support uses it
to look up the line in the request log (R-SEC-08). Spec: [foutreferentie](template/specs/foutreferentie.md). No
dependency, route, permission or migration.

## Where it appears

- `RouteError`: after the error sentence, before **Opnieuw proberen**; never with "geen toegang".
- `AsyncView`: inside the existing `role="alert"` container, also in the stale notice of `refresh` and in the notice
  for a failed next page (spec web-kit-correctheid).
- `ConfirmDialog`: below the error message in the dialog, when the parent passes `error` (spec web-kit-correctheid).
- `Form`: right after the form message; not for an error that goes to a field via `fieldForCode`.
- Custom error display in an app: `<ErrorReference error={error} />` from `src/web/ui/index.ts`. The component renders
  nothing when there is no reference, so no empty line.

## When to use it and when not

- `ApiError.requestId` (`src/core/web/lib/api-client.ts`) is only set when the body holds a string of 1 to
  `MAX_REQUEST_ID_LENGTH` (64, `src/core/shared/limits.ts`) characters from `[A-Za-z0-9_-]` (`safeRequestId`,
  `src/core/shared/request-id.ts`); otherwise `null`. `new ApiError(code, status, id)` validates too.
- `supportReference(error)` is the only decision rule: an `ApiError` with `status >= 500` and `requestId !== null`. For
  4xx, network errors, `ForbiddenError` or any other error there is no reference.
- Code, status, `message`, stack trace and other fields from the body never reach the screen. Texts are in
  `src/core/web/copy/ui.en.ts` and `ui.nl.ts` (`errorReference`, `copyErrorReference`, `errorReferenceCopied`);
  copying uses `CopyButton`.

## Acceptance evidence

| Criterion | Tests |
| --- | --- |
| AC-1, AC-2, AC-3, AC-5, AC-6 client and decision rule | src/core/web/lib/api-client-request-id.test.ts |
| AC-4 shape of the id | src/core/shared/request-id.test.ts |
| AC-7, AC-8 RouteError | src/core/web/ui/route-error-reference.test.tsx |
| AC-9, AC-15 copying, nothing else in the DOM | src/core/web/ui/error-reference.test.tsx |
| AC-10, AC-11 AsyncView | src/core/web/ui/async-view-reference.test.tsx |
| AC-12, AC-13, AC-14 Form | src/core/web/ui/form-reference.test.tsx |
| AC-16 shape of the server id | src/core/api/http/request-id-shape.test.ts |
| AC-17 barrel and catalog | src/web/features/design-system/error-reference-example.test.tsx; also check:catalogus, ui:check (CI) |
