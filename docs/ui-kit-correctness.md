# One main, errors in a confirmation and a failed next page

The extension follows [the spec](template/specs/web-kit-correctheid.md). Import via `src/web/ui/index.ts`.

## One main inside a shell

The ShellFrame renders the only `<main>`. RouteError, NotFound and CenteredCard see with `useInsideFrame()` that they
are inside a shell and then render a `div` (`src/core/web/ui/route-error.tsx`, `src/core/web/ui/centered-card.tsx`).
A custom screen that can be outside and inside a shell does the same:
`const Container = useInsideFrame() ? 'div' : 'main'`.
CenteredCard inside a shell (such as `/email-bevestigen`) has no full-screen height or background of its own.

## Error in a confirmation

Pass the error of the mutation to ConfirmDialog; the dialog shows it itself, with the error reference on a server
error:

```tsx
<ConfirmDialog
  open={file !== null}
  onOpenChange={(open) => {
    if (!open) onClose();
  }}
  busy={remove.isPending}
  error={remove.error}
  onConfirm={() => {
    if (file !== null) remove.mutate(file.id, { onSuccess: onDeleted });
  }}
  …
/>
```

- No `<Notice>` as children and no `reset()` on close: after closing, the old error no longer counts, also when the
  dialog then opens for another item.
- An expected code with its own text: `errorMessage={(error) => error instanceof ApiError && error.code === 'X' ?
  copy.… : undefined}` (`src/core/web/account/accounts/revoke-invitation-dialog.tsx`).
- Never put an error in a notice on the page while the dialog is open: under `showModal()` that page is inert.

## A next page that fails

With an infinite query (`useInfiniteQuery`), AsyncView keeps the loaded rows when only the next page fails.
Below the content, "Meer laden is niet gelukt." appears with the error text, the error reference and
"Opnieuw proberen", which fetches only that page (`src/core/web/ui/async-view.tsx`). With `refresh` the error is in the
stale notice of `refresh`, and that "Opnieuw proberen" too fetches only the next page. The feature has to do nothing. A
failed background refresh keeps the data too, with its own notice (`docs/ui-ux-patterns.md`).

## Default texts

Default texts of the kit are in the sets `src/core/web/copy/ui.en.ts` and `ui.nl.ts`; a component reads them with
`useUiTexts()` (`src/core/web/ui/ui-language.tsx:29`), so the app picks the language through `UiLanguageProvider`
(`src/web/main.tsx`): `uiTexts.noResults` (empty DataTable and Gallery),
`uiTexts.close` (Dialog, Gallery preview), `uiTexts.clearFilters` (ListToolbar), `uiTexts.loadMoreFailed` (AsyncView).
