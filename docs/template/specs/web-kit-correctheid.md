---
status: approved
namespace: web-kit-correctheid
template: mini
scope: functionele-ui
---

# Correctness of the web kit: one main, errors in ConfirmDialog, kept lists

## Goal

Fix four errors from the review of 1 December 2026 (WP14, the removed review `2026-12-01-solidificeren-bevindingen` (git history):
`nested-main-in-shell`, `confirmdialog-error-handling-per-caller`, `infinite-list-error-wipes-table`,
`hardcoded-dutch-in-core-ui`), so that an agent gets the right pattern from the kit instead of rediscovering it per
screen.

## Roles and who sees what

All existing users of the screens involved; no change in rights.

## Routes and error codes

n/a — existing components and screens, no new API, permission or error code.

## Copy the shape of

- `src/core/web/ui/shell-frame.tsx` — `InsideFrameContext` already exists; `useInsideFrame()` reads it.
- `src/core/web/ui/async-view.tsx` — the error view with `ErrorReference` and "Opnieuw proberen".
- `src/web/features/accounts/account-status-dialog.tsx` — the only caller that did it right (error in the dialog).

## Acceptance criteria

- **web-kit-correctheid/AC-1** — Given a signed-in user inside the shell (`_app`), when the guard refuses
  (`/design-system` as user) or the screen uses a CenteredCard (`/email-bevestigen`), then there is exactly one
  main on the page. Test: `src/web/routes.test.tsx`
- **web-kit-correctheid/AC-2** — Given NotFound or CenteredCard inside a ShellFrame, then they render a div (and
  CenteredCard without `min-h-dvh` and `bg-muted`); without a frame they stay their own main. Test:
  `src/core/web/ui/inside-frame.test.tsx`
- **web-kit-correctheid/AC-3** — Given ConfirmDialog with `error`, then the dialog holds a Notice (`role="alert"`)
  with the text for the error code and, for a server error with a requestId, the error reference; with `error` null no message.
  Test: `src/core/web/ui/confirm-dialog-error.test.tsx`
- **web-kit-correctheid/AC-4** — Given an error in an open ConfirmDialog, when the dialog closes and opens again
  without the parent resetting the mutation, then the old error is gone; a new error appears again. Test:
  `src/core/web/ui/confirm-dialog-error.test.tsx`
- **web-kit-correctheid/AC-5** — Given an `errorMessage` that gives a text for an expected error, then the dialog shows
  that text; if it gives `undefined`, then the text for the error code. Test: `src/core/web/ui/confirm-dialog-error.test.tsx`
- **web-kit-correctheid/AC-6** — Given an infinite query whose next page fails, then the loaded
  rows stay with an alert below them "Meer laden is niet gelukt." plus the error text, the error reference and "Opnieuw
  proberen", which fetches only that page (`fetchNextPage`); with `refresh` the error is in the existing stale message
  (resource-generator/AC-6), and its "Opnieuw proberen" also fetches only that page; if the first page fails, the
  ordinary error view stays.
  Test: `src/core/web/ui/async-view-next-page.test.tsx`
- **web-kit-correctheid/AC-7** — Given `/bestanden` and `/account` (Sessies), when deleting or ending fails,
  then the error is in the open dialog (not on the inert page behind it); after Annuleren and opening for another file
  there is no error. Test: `src/web/features/files/files-page.test.tsx`, `src/web/features/account/account-deel2.test.tsx`
- **web-kit-correctheid/AC-8** — Given `/bestanden` with a next page, when "Meer laden" fails, then the
  table stays and "Opnieuw proberen" fetches only the next page, not the first one again. Test:
  `src/web/features/files/files-page.test.tsx`
- **web-kit-correctheid/AC-9** — DataTable and Gallery without `emptyContent`, Dialog without `closeLabel` and ListToolbar
  show their default text from `uiTexts` (`noResults`, `close`, `clearFilters`). Test:
  `src/core/web/ui/ui-texts-defaults.test.tsx`

## Reuse and UX

- **One main.** `useInsideFrame()` (export of `shell-frame.tsx` and the barrel) is true inside a ShellFrame. RouteError,
  NotFound and CenteredCard render a div there; the frame renders the only main (WCAG 1.3.1, landmark rules of axe).
  CenteredCard in a shell leaves out the full-screen height and the muted background: the shell gives the background.
- **ConfirmDialog.** New props `error?: unknown` (pass `mutation.error`) and
  `errorMessage?: (error) => string | undefined` (own text for an expected code, such as `ALREADY_ACTIVE`). The dialog
  shows the error above the children: Notice `tone="error"` with `useErrorText` and below it `ErrorReference`. When the
  dialog closes, the error that was there no longer counts; a next attempt gives a new error object and that does appear.
  That holds for every error that was visible while it was open, also when the error source switches (AccountStatusDialog:
  block or deactivate); the parent does not need to reset the mutation. `children` stays available for other content. Callers migrated:
  `files-page.tsx`, `sessions-section.tsx` (the error was behind the modal), `account-status-dialog.tsx`,
  `reset-link-dialog.tsx`, `revoke-invitation-dialog.tsx`.
- **AsyncView.** On `isFetchNextPageError` of an infinite query with data: the children stay, below them an alert
  with `uiTexts.loadMoreFailed`, the error text, `ErrorReference` and "Opnieuw proberen" (`fetchNextPage`, busy while
  fetching). With `refresh` the stale message shows the error (as resource-generator/AC-6 records) and its "Opnieuw proberen" then calls `fetchNextPage` instead of `refetch`. The list's own "Meer laden" stays; both fetch the same next page. A failed background refresh keeps the data too, with and without `refresh`: on a server or network error
  and on a 429 (`async-view-retain.test.tsx`); any other 4xx replaces the data with the error view (`async-view-refresh.test.tsx`).
  Without `refresh` an alert with `uiTexts.refreshFailed` and "Opnieuw proberen" is above the children.
  While a new fetch runs after a failure, the notice keeps naming the action that failed, and a list whose next page failed stays (`async-view-retain.test.tsx`).
- **Texts.** New in `src/core/web/copy/ui.ts`: `noResults` ("Geen resultaten."), `clearFilters` ("Filters wissen"),
  `loadMoreFailed` ("Meer laden is niet gelukt."). `close` already existed. Used in `data-table.tsx`, `dialog.tsx`,
  `gallery.tsx` (two places) and `list-toolbar.tsx`.

## Also affects

- Spec foutreferentie, "Out of scope": "`ConfirmDialog`: geen referentie" is dropped; the dialog now shows it for a
  server error. `docs/ui-error-reference.md` names ConfirmDialog and the failed next page.

## Out of scope

- The axe landmark rules (`landmark-main-is-top-level`, `landmark-no-duplicate-main`) in `e2e/support/axe.ts`: protected
  path, owner decision.
- Busy idiom and the selection pattern for lists (WP15, B6).

## Data changes (with grants)

n/a — no table or migration; only existing components and screens.

## Open questions

None — the owner assigned WP14 as functional UI (R-WORK-18). The merge assesses this proposal.
