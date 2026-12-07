---
status: approved # #297
namespace: latere-serverveldfouten
template: mini
scope: functionele-ui
---

# Focus on server field errors received later

## Goal

Make the existing error summary usable when a server field error arrives after client validation.

## Roles and who sees what

All existing form users; no change in permissions.

## Routes and error codes

n/a — existing React Hook Form field errors, no new API or error code.

## Copy the shape of

- `src/core/web/ui/form-error-summary.tsx` — keep the existing summary with its title and field buttons.

## Acceptance criteria

- **latere-serverveldfouten/AC-1** — A server field error received later, after valid client validation, focuses the summary.
  Test: `src/core/web/ui/form-summary-late-errors.test.tsx`
- **latere-serverveldfouten/AC-2** — Ordinary field corrections and manual non-server errors do not steal the focus.
  Test: `src/core/web/ui/form-summary-late-errors.test.tsx`

## Reuse and UX

Reuse FormErrorSummary, Form and Button. Title, field texts and presentation stay determined by the existing caller.
A new submit attempt or new server errors give the existing deferred focus, after RHF's field focus.
Corrections during input get no new automatic summary focus.
The existing form and focus tests keep guarding client errors on submit and server errors during the normal cycle.

## Data changes (with grants)

n/a — no table and no migration; only the existing error summary in the UI changes.

## Open questions

None — this restores the accessibility contract from the approved hardening assignment. The owner assesses the merge.
