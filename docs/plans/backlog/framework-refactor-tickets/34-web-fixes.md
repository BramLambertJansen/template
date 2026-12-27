# 34: Small fixes in the web app

**What to build:** a failed action never looks like a successful one, and a background error never throws away what the
user sees or typed. Independent of the refactor.

**Blocked by:** None (can start immediately)

**Lands:** the main session for `src/web/**`; the owner for `src/core/web/**`

**Status:** done (#1654); the small leftovers in #1657 are done too (#1747, #1814). All six points were reproduced with a failing test first

**Source:** review of 22 December 2026, read in the code and not reproduced

- [x] A failed logout shows an error and keeps the user on the page (`src/web/features/session/queries.ts:15-21`); a test
      with a failing sign-out
- [x] A failed background refresh keeps the account page, with typed input and new recovery codes, also on a 429
      (`src/web/features/account/account-page.tsx:21`, `src/core/web/ui/async-view.tsx:79-83`). The files and accounts
      lists have the same gap
- [x] Block and deactivate with a status filter: focus returns to a sensible place, and the error of a block stays
      visible (`src/web/features/accounts/row-actions.tsx:164`)
- [x] Closing the invite or upload dialog while it submits hides no failure and never closes a newly opened dialog. Spec
      `bestandsopslag` allows closing during an upload: there a toast, not a blocked dialog
- [x] "Meer laden" uses `busy` instead of `disabled`, so the focus stays (`src/core/web/ui/data-table.tsx:168`,
      `src/web/features/accounts/accounts-page.tsx:244`)
- [x] Another user in a second tab clears the cached data and forms of the first tab
