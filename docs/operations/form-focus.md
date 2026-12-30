# Focus of the error summary

`src/core/web/ui/form-error-summary.tsx` focuses the summary after a failed submit attempt and on new server field errors
after client validation. The server errors are told apart by the existing RHF type `server`, as Form uses it.
The focus follows the deferred field focus of RHF. Changing ordinary field errors during input do not pull the focus back.

`form-summary-late-errors.test.tsx` guards errors added later and focus retention. The existing
`form-summary-focus.test.tsx` guards client validation and server errors during the normal submit cycle.
