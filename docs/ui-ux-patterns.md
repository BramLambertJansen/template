# Forms, refreshing, detail view and bulk actions

Five reusable patterns for forms, data display and collections, available via `src/web/ui/index.ts`
and with working examples on `/design-system`. No new API route, permission, migration or dependency.

## Behaviour and reuse

- `Form` optionally gets `errorSummary`: a title and ordered field names/labels. `FormErrorSummary` uses the same
  RHF field errors as FormField, FormCheckboxField, FormRadioGroupField and FormComboboxField. Only after a submit
  attempt does the summary appear; every error button focuses the registered field. A new failed submit attempt
  focuses the summary; typing and blur steal no focus. Without this option the existing form behavior stays intact.
  The summary focus follows the deferred field focus of RHF; an unmount or a changed error selection cancels the timer.
  With pointer operation of the submit button the field keeps its focus until the click: blur validation may not move
  the button between pressing and releasing. Pointerdown alone submits nothing; keyboard operation stays native.
  The `secondaryAction`, such as Cancel, does the same in every form, also without a summary, and so does the close button
  of `Dialog`.
- `FormChanges` shows, on changed input, a status and a discard action that resets RHF to the saved defaultValues.
  After discarding, focus goes to the registered field `focusOnDiscard`; while submitting, discarding is disabled.
  The parent calls `form.reset(savedValues)` after actual save success;
  the kit does not do that based on a successful click alone. No autosave or storage in the browser.
- `UnsavedChangesGuard` links an explicit `when` to TanStack Router and the existing ConfirmDialog. On internal
  navigation the user can stay or discard changes and continue the original navigation. Reloading/
  closing uses the native browser warning. With `busy` the confirmation may not interrupt a running save.
  An expired session does not wait for it: the tab goes to the sign-in screen and the input is lost
  (`leaveExpiredSession`, `src/web/lib/router.ts`).
  Mount the guard as long as the form exists; local cancelling is confirmed explicitly in the detail recipe.
- A failed background refresh never throws away what `AsyncView` already shows (`src/core/web/ui/async-view.tsx`,
  `retainsData`): on a network or server error and on a 429 the content stays mounted; any other ApiError with a 4xx
  status replaces it with the error view. Without the option a `role="alert"` notice with "Verversen is niet gelukt.",
  the error text, the error reference and "Opnieuw proberen" stands above the content.
- `AsyncView` optionally gets `refresh`: labels for refreshing and stale content. First load/error/empty stay
  the same branches. Background refresh keeps the same mounted content and shows a status; after an error its own
  stale warning with retry replaces the default notice. Exception to the 4xx rule: if only the next page of an
  infinite list fails, the data always stays, also on a 4xx and without `refresh` ([one main, errors in a confirmation
  and a failed next page](ui-kit-correctness.md), spec web-kit-correctheid).
- While the first load runs `AsyncView` shows gray rows after 300 ms, by default three lines; give a list, table or
  card its own shape with `skeleton` (`src/core/web/ui/skeleton.tsx`, spec loading-and-messages). "Loading…" is only for
  a screen reader. One `AsyncView` for loads that follow each other, so it is heard once
  (`src/core/web/account/own-account/account-page.tsx`).
- `EditableSection` is a controlled detail/edit section: existing DescriptionList as summary, existing Form
  as editor. Opening focuses the section heading; closing restores focus to Bewerken if the editor focus is lost or is on
  its own heading, also when a confirmation dialog closes in the same render (then after the closing). A deliberate
  focus move to another field or control is kept, also before the deferred focus timer runs out.
  The parent manages data, cancelling and saving. The
  catalog recipe keeps the same route/search parameters and demonstrates discarding, confirming and save success.
  The existing back link goes to `/admin/accounts`; with changed input the leave confirmation applies first.
- `BulkActions` builds on the existing DataTable selection. The parent supplies count, summary, actions and outcome.
  With zero selected and when busy, clearing and actions are disabled; the status stays mounted. The example flow
  processes exclusively selected ids, keeps failed ids for a retry and reports successes/errors separately. Select-all
  still applies only to loaded rows; there is no fictitious selection of all server results.

All labels are passed by the caller. Example texts are next to the examples; examples contain exclusively
local data. New components are exported via the existing app barrel and get reachable catalog targets.
Multiselect belongs to a later concrete app need. Step forms: `Wizard` ([step form](ui-step-form.md));
files: the page `/bestanden` (`src/web/features/files/files-page.tsx`, [spec](template/specs/bestandsopslag.md)).

## Validation

New unit tests next to the code cover error focus/field links/reset, dirty state/busy, router cancel/continue,
refetch with success/error/loss of access, controlled detail focus and zero/busy/partial bulk outcomes. Real-stack e2e
in `e2e/ui-ux-patterns.spec.ts` covers the combined catalog flows, keyboard/focus, mobile/desktop, CSP and axe.
Existing tests stay unchanged. Checks run and limitations are reported when the work is shipped; test files
alone are no build evidence.
