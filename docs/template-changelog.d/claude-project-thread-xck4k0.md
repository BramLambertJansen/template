---
soort: opgelost
---

- A failed logout shows the error and keeps you on the page, with the cache intact
  (`src/web/features/session/queries.ts`).
- A failed background refresh keeps what `AsyncView` shows, with typed input, also on a 429
  (`src/core/web/ui/async-view.tsx`).
- Blocking, deactivating, unblocking and activating under a status filter keep the dialog, its error and the focus when
  the row leaves the list (`src/web/features/accounts/account-status-dialog.tsx`).
- The invite dialog cannot be closed while it submits; an upload that fails after its dialog was closed shows a toast
  and never closes a newly opened dialog.
- "Meer laden" is busy instead of disabled, so the focus stays on the button.
- Another user in a second tab clears the cached data and forms of the first tab and runs the route guards again
  (`src/web/lib/session.ts`, `src/web/features/layout/app-layout.tsx`).

### Bij een update

- `AsyncView` now keeps loaded data by default after a network or server error and after a 429, with a notice above the
  content. A screen or test that expects the error view to replace the data must be changed; other 4xx errors still
  replace it.
- A test that renders the app router needs a `ToastProvider` (`#core/web/ui/toast.tsx`): logout now reports errors in a
  toast.
