---
status: approved
namespace: foutreferentie
---

# Error reference for unexpected errors

## Goal

A user who sees an unexpected server error is shown the `requestId` from the error body (`{ code, requestId }`, R-SEC-02) as
"Referentie: <id>" with a copy button, so that support can link the report directly to the request log (R-SEC-08),
without ever showing a stack trace, SQL or server text.

## Roles and who sees what

No new role or permission. Every user who now sees an error display (RouteError, AsyncView, the form message of
`<Form>`) also sees the reference there, only for an error that meets the conditions of AC-6. The reference is the
server-generated `requestId` of their own request; it contains no personal data and grants access to nothing. The
user never sees the `code`, the HTTP status, a stack trace, SQL or a text from the server; the error sentence remains the text for
the code from the error texts (`useErrorText`).

## Data changes (with grants)

n/a — no migration, table, policy or grant; the `requestId` already exists in the error body, the log and `app.request_id`.

## Routes and error codes

n/a — no new or changed route, permission or error code. The existing error body `{ code, requestId }` of `createApp`
(`src/core/api/http/create-app.ts`, `onError`, `notFound`, CSRF and `bodyLimit`) stays unchanged; only the web client now also reads
`requestId`.

## Integration

n/a — no external service; everything stays within the own API and the browser.

## Copy the shape of

- `src/web/features/accounts/accounts-page.tsx` — kit components via the barrel `src/web/ui` and texts from a copy file,
  no loose strings in the component.
- `src/web/features/accounts/invite-dialog.tsx` — error handling via `<Form>` with the form message above the fields and
  focus on that message after a server error.

## Reuse and UX

- Existing components: `CopyButton` (`src/core/web/ui/copy-button.tsx`, with its own `label`, `copiedLabel` and default
  `errorLabel`), `RouteError` (`src/core/web/ui/route-error.tsx`), `AsyncView` (`src/core/web/ui/async-view.tsx`), `Form`
  (`src/core/web/ui/form.tsx`), `useErrorText` (`src/core/web/ui/error-texts.tsx`), `ApiError` (`src/core/web/lib/api-client.ts`).
  New is one small public component `ErrorReference` (`src/core/web/ui/error-reference.tsx`, prop `error: unknown`) that
  renders "Referentie: <id>" plus `CopyButton`, or nothing. RouteError, AsyncView and Form use it; an app can use it in its
  own error display via `src/web/ui/index.ts`. No new dependency, token, variant or colour; classes only
  existing tokens (`text-sm`, `text-muted-foreground`, `font-mono`, layout classes).
- Shape of the requestId (validation): a new module `src/core/shared/request-id.ts` exports `safeRequestId(value: unknown):
  string | null`. It returns the value only if it is a string of 1 up to and including `MAX_REQUEST_ID_LENGTH` (= 64, new
  in `src/core/shared/limits.ts`) characters that fully matches `^[A-Za-z0-9_-]+$`; otherwise `null`. The current server gives a
  UUID (36 characters, `hono/request-id` with `headerName: ''`), which matches this.
- `ApiError` gets `readonly requestId: string | null`; the constructor becomes `(code, status, requestId?: unknown)` and sets
  `this.requestId = safeRequestId(requestId)`. `message` stays equal to `code` (the requestId does not go into `message`).
  The client reads the error body once and takes `code` (as now, with `INTERNAL_ERROR` as fallback) and `requestId` from it; that
  applies to `call` and `devLoginAs`. Existing calls `new ApiError(code, status)` stay valid and give `requestId === null`.
- `supportReference(error: unknown): string | null` in `src/core/web/lib/api-client.ts` returns the requestId if `error`
  is an `ApiError` with `status >= 500` and `requestId !== null`; otherwise `null`. This is the only decision rule for showing it.
- Placement:
  - RouteError (only the "Er ging iets mis" branch, never the "no access" branch): directly after the error sentence (`<p role="alert">`) and
    before "Opnieuw proberen", as a sibling element, not inside the `<p>`.
  - AsyncView, error branch without retained data: inside the existing `<div role="alert">`, after the error sentence and before "Opnieuw proberen".
  - AsyncView, stale (`refresh` with retained data and an error ≥ 500): inside the existing `<div role="alert">`, after the sentence
    "<staleLabel> <error sentence>" and before "Opnieuw proberen".
  - Form: directly after the form message (`<p role="alert" tabIndex={-1}>`), as a sibling element, only if that message is shown.
    An error that goes to a field via `fieldForCode` shows no reference.
- States per screen:
  - loading: unchanged, no reference.
  - empty: unchanged, no reference.
  - error ≥ 500 with a valid requestId: error sentence, below it "Referentie: <id>" and the button "Referentie kopiëren".
  - error < 500, error without a (valid) requestId, or an error that is not an `ApiError`: exactly the current display, no extra
    element, no empty line, no empty copy button.
  - busy (copying): the button of `CopyButton` shows "Bezig…" (existing behaviour).
  - success (copying): status line "Referentie gekopieerd."; the clipboard contains exactly `<id>` (without "Referentie: ").
  - copying fails: "Kopiëren is niet gelukt. Selecteer en kopieer de tekst zelf." (existing default text); the id is shown as
    plain, selectable text on the screen.
  - stale: see placement; the reference disappears as soon as the query succeeds again.
  - Form submitted again: on submit the message and reference disappear together; a new error shows the new reference.
- All visible text verbatim (new in `src/core/web/copy/ui.ts`):
  - `errorReference: 'Referentie:'` — display: `Referentie: ` followed by the id in `font-mono`, in one `<p>`, for example
    "Referentie: 3f6c2a9e-1b4d-4c8e-9a7f-2d5e8b1c0a64".
  - `copyErrorReference: 'Referentie kopiëren'` — label of the `CopyButton`.
  - `errorReferenceCopied: 'Referentie gekopieerd.'` — `copiedLabel` of the `CopyButton`.
  - Failed copying uses the existing `uiTexts.copyFailed`; "Bezig…" the existing `uiTexts.busy`.
  - No other new text; error sentences, "Er ging iets mis" and "Opnieuw proberen" stay unchanged.
- Focus order and keyboard:
  - RouteError: title → error sentence (not focusable) → reference text (not focusable) → "Referentie kopiëren" → "Opnieuw proberen".
  - AsyncView: error sentence → reference text → "Referentie kopiëren" → "Opnieuw proberen".
  - Form: after a server error the form message gets the focus (unchanged); the next Tab goes to "Referentie
    kopiëren", then to the first field.
  - "Referentie kopiëren" is a `Button` (via `CopyButton`): operable with Enter and Space, existing focus ring and
    touch target of 44 px (R-UI-06). After copying the focus stays on the button.
  - The reference text itself is not in a live region: only the existing messages are announced; in AsyncView it falls
    within the existing `role="alert"` container and is read along with the error sentence.

## Acceptance criteria

- **foutreferentie/AC-1** — Given an API response with status 500 and body `{"code":"INTERNAL_ERROR","requestId":"3f6c2a9e-1b4d-4c8e-9a7f-2d5e8b1c0a64"}`,
  when `call` fails, then it throws an `ApiError` with `code` `INTERNAL_ERROR`, `status` 500 and `requestId`
  `3f6c2a9e-1b4d-4c8e-9a7f-2d5e8b1c0a64`, and `message` is `INTERNAL_ERROR`. Test: `src/core/web/lib/api-client-request-id.test.ts`
- **foutreferentie/AC-2** — Given an error body in which `requestId` is missing, is not a string (number, `null`, object), is empty,
  is 65 characters long, or contains a character outside `[A-Za-z0-9_-]` (space, `<`, `/`, line break, `'`), when `call` fails, then
  `requestId` of the `ApiError` is `null` and `code` is as today. Test: `src/core/web/lib/api-client-request-id.test.ts`
- **foutreferentie/AC-3** — Given an error response that is not JSON (e.g. HTML from a proxy), when `call` fails, then
  `code` is `INTERNAL_ERROR` and `requestId` is `null`. Test: `src/core/web/lib/api-client-request-id.test.ts`
- **foutreferentie/AC-4** — Given an id of exactly 64 characters from `[A-Za-z0-9_-]`, when `safeRequestId` receives it, then it
  returns it unchanged; with 1 character too; with 0 or 65 characters `null`. Test: `src/core/shared/request-id.test.ts`
- **foutreferentie/AC-5** — Given `devLoginAs` with an error response ≥ 500 and a valid requestId, then the thrown `ApiError` has
  that `requestId`. Test: `src/core/web/lib/api-client-request-id.test.ts`
- **foutreferentie/AC-6** — `supportReference` gives the id only for an `ApiError` with `status >= 500` and `requestId !== null`;
  for status 499, for status 500 without a requestId, for a plain `Error` with a property `requestId`, for `ForbiddenError` and
  for `undefined` it gives `null`. Test: `src/core/web/lib/api-client-request-id.test.ts`
- **foutreferentie/AC-7** — Given RouteError with `new ApiError('INTERNAL_ERROR', 500, '<id>')`, then after the error sentence there is the
  text "Referentie: <id>" and a button with the accessible name "Referentie kopiëren", before the button "Opnieuw proberen". Test: `src/core/web/ui/route-error-reference.test.tsx`
- **foutreferentie/AC-8** — Given RouteError with a `ForbiddenError`, an `ApiError` with status 404 and a valid id, or an
  `ApiError` with status 500 without an id, then the display contains no text "Referentie" and no button "Referentie kopiëren", and the
  number of elements in the container equals that without this feature (no empty line). Test: `src/core/web/ui/route-error-reference.test.tsx`
- **foutreferentie/AC-9** — Given the display of AC-7, when the user presses "Referentie kopiëren" (mouse, Enter or
  Space), then the clipboard contains exactly `<id>` and "Referentie gekopieerd." appears; if the clipboard refuses,
  "Kopiëren is niet gelukt. Selecteer en kopieer de tekst zelf." appears and "Referentie: <id>" stays visible. Test: `src/core/web/ui/error-reference.test.tsx`
- **foutreferentie/AC-10** — Given an AsyncView query that fails with an `ApiError` 500 with a valid id, then
  "Referentie: <id>" and "Referentie kopiëren" are inside the `role="alert"` container, after the error sentence and before "Opnieuw proberen"; with
  an `ApiError` 400 or 500 without an id they are not there. Test: `src/core/web/ui/async-view-reference.test.tsx`
- **foutreferentie/AC-11** — Given AsyncView with `refresh`, retained data and a refetch that fails with an `ApiError` 503 with a
  valid id, then the reference is in the stale message; after the refetch succeeds, the reference is gone. Test: `src/core/web/ui/async-view-reference.test.tsx`
- **foutreferentie/AC-12** — Given a `<Form>` whose `onSubmit` throws an `ApiError` 500 with a valid id and the code is not in
  `fieldForCode`, then the form message gets the focus, "Referentie: <id>" is directly after it, and the next Tab goes to
  "Referentie kopiëren". Test: `src/core/web/ui/form-reference.test.tsx`
- **foutreferentie/AC-13** — Given a `<Form>` whose `onSubmit` throws an `ApiError` 500 with a valid id and the code is in
  `fieldForCode`, then the error is shown at the field and "Referentie" appears nowhere. Test: `src/core/web/ui/form-reference.test.tsx`
- **foutreferentie/AC-14** — Given the form message with reference of AC-12, when the user submits again and that
  succeeds, then the message and reference are gone; if it fails again with a different id, only the new id is shown. Test: `src/core/web/ui/form-reference.test.tsx`
- **foutreferentie/AC-15** — In no display of this spec does `code`, HTTP status, `message` or any property of the error other
  than the validated requestId appear: a test with an `ApiError` 500 whose body also contains `message`, `stack`
  and `detail` with the text "geheim" does not find "geheim" in the DOM. Test: `src/core/web/ui/error-reference.test.tsx`
- **foutreferentie/AC-16** — An error from the real `createApp` (route that throws, unknown route) has a `requestId` for which
  `safeRequestId(requestId) === requestId` holds; that way the test fails if the server ever chooses a shape the web client refuses. Test: `src/core/api/http/request-id-shape.test.ts`
- **foutreferentie/AC-17** — `ErrorReference` is in `src/web/ui/index.ts` and the catalogue on `/design-system` shows an example
  with a fictitious server error (reference and copy button). Test: `src/web/features/design-system/error-reference-example.test.tsx`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Body without `requestId` (e.g. Better Auth error or proxy) | No reference, no empty line | unchanged (`code` from body or `INTERNAL_ERROR`) |
| `requestId` with HTML, space, line break or > 64 characters | Rejected (`null`), no reference | unchanged |
| `requestId` not a string (number, object, array, `null`) | Rejected (`null`) | unchanged |
| Status 4xx with a valid id (e.g. `RATE_LIMITED`, `NOT_FOUND`) | No reference: the error sentence is enough for the user | unchanged |
| Network error (fetch throws, no `ApiError`) | No reference | n/a |
| Error that is not an `ApiError` but has `requestId` | No reference (`instanceof ApiError` required) | n/a |
| App itself builds `new ApiError(code, 500, '<script>')` | Constructor validates: `requestId` `null` | n/a |
| `navigator.clipboard` missing or refuses | Existing `copyFailed` text; id stays selectable | n/a |
| Fast double click on "Referentie kopiëren" | One copy action (existing `pending` behaviour of `CopyButton`) | n/a |
| AsyncView stale with an error < 500 | Existing behaviour: data not retained, error branch without reference | n/a |
| Narrow viewport (375 px) | Id does not break out of the container (`break-all` on the id) | n/a |

## Also affects

Files the build touches (all in the template; in the template core changes with the owner's approval, R-REPO-03):

- Source:
  - `src/core/shared/request-id.ts` (new: `safeRequestId`)
  - `src/core/shared/limits.ts` (new: `MAX_REQUEST_ID_LENGTH = 64`)
  - `src/core/web/lib/api-client.ts` (`ApiError.requestId`, read the body once, `supportReference`)
  - `src/core/web/copy/ui.ts` (three new texts)
  - `src/core/web/ui/error-reference.tsx` (new: `ErrorReference`)
  - `src/core/web/ui/route-error.tsx`, `src/core/web/ui/async-view.tsx`, `src/core/web/ui/form.tsx` (placement)
- Tests (new, alongside; do not change any existing test):
  - `src/core/shared/request-id.test.ts` (AC-4)
  - `src/core/web/lib/api-client-request-id.test.ts` (AC-1, AC-2, AC-3, AC-5, AC-6)
  - `src/core/web/ui/error-reference.test.tsx` (AC-9, AC-15)
  - `src/core/web/ui/route-error-reference.test.tsx` (AC-7, AC-8)
  - `src/core/web/ui/async-view-reference.test.tsx` (AC-10, AC-11)
  - `src/core/web/ui/form-reference.test.tsx` (AC-12, AC-13, AC-14)
  - `src/core/api/http/request-id-shape.test.ts` (AC-16)
  - `src/web/features/design-system/error-reference-example.test.tsx` (AC-17)
- Barrel: `src/web/ui/index.ts` (export `ErrorReference`).
- Catalogue: `src/web/features/design-system/additional-examples.tsx` (example `ErrorReference` and RouteError with a
  fictitious `ApiError('INTERNAL_ERROR', 500, '<voorbeeld-id>')`; example data only, R-WEB-08).
- User doc: `docs/design-system-catalogue.md` (line at "RouteError en NotFound" and a line for `ErrorReference`).
- Checks: `pnpm check:catalogus`, `pnpm gate:fast`, `pnpm ui:check`. Not touched: `check:migrations`, `check:secdef`,
  `test:db`/policies, `test/security/resources.ts` and permission tests per forbidden role (no migration, function, resource or
  permission).

## Out of scope

- Server: no change to `createApp`, the error body, the requestId generator or the request log.
- Signing in and account actions via `src/core/web/lib/auth.ts` (Better Auth): their errors have no requestId in the body; no
  reference there.
- Reading the `X-Request-Id` header as a fallback: not in this spec.
- Toasts: no reference. `ConfirmDialog` does show it since the spec web-kit-correctheid (prop `error`).
- Sending the reference along in the client error log (R-SEC-08): no change.
- A support page, mailto link or form to send the reference.
- Changes to existing tests, rules, checks or dependencies.

## Test plan

- Unit (Vitest, project `web`, jsdom): the new test files from "Also affects" cover AC-1 to AC-15; `fetch` and
  `navigator.clipboard` stubbed as in `src/core/web/lib/api-client.test.ts` and `src/core/web/ui/copy-button.test.tsx`. AC-8
  compares the number of child elements of the container with and without a valid reference condition.
- Unit (API): AC-16 following the example of `src/core/api/http/hardening.test.ts` (route that throws and unknown route via
  `appWith`/`request`).
- Catalogue and accessibility: AC-17 has a unit test; in addition `pnpm check:catalogus` and `pnpm ui:check` (axe at 375 and 1280 px on `/design-system`) run as process evidence in CI.
- Regression (process evidence, no AC): `pnpm gate:fast` and `git diff --name-status origin/main` without `M` on an existing `*.test.ts(x)`.

## Open questions

- **OV-1** — Show the reference for 4xx errors too? Options: only ≥ 500, or for every `ApiError` with an id. Recommendation: only
  ≥ 500 (AC-6); for 4xx the error sentence itself is the explanation and a reference adds noise, and an app can use `ErrorReference` itself
  more broadly.
- **OV-2** — Read the `X-Request-Id` header as a fallback when the body has no requestId? Recommendation: no (see "Out of
  scope"); every error body of `createApp` already contains it, and one source keeps the validation simple.
