---
kind: changed
---

- The nine actions on accounts (invite, invite again, revoke, reset link, block, unblock, deactivate, activate, delete) come from core, with their services and error translation (spec account-module, PR 3): `createAccountApi` gives eleven routes, and `createAccountServices(auth)` from `src/core/api/account/services.ts` gives `invitations` and `sessions.revokeAll`. Routes, rights, answers and audit rows are the same.
- `ALREADY_ACTIVE`, `LAST_ADMIN`, `OWN_ACCOUNT`, `ACCOUNT_INVITED`, `ACCOUNT_BLOCKED` and `ACCOUNT_DEACTIVATED` are core error codes, with their texts in `src/core/web/copy/errors.ts`.
- The example of a route in the golden path, the skill `new-route` and the spec templates is `src/api/routes/files.ts`.

### When updating

- Delete the route file `accounts.ts` in `src/api/routes/`, with its import and its nine names in `src/api/app.ts`. With them the API does not start: `createApp` refuses the double routes.
- In `src/api/services.ts` let `AppServices` extend `AccountServices`, spread `createAccountServices(auth)` and drop the own `invitations` and `sessions.revokeAll`. Without this step nothing turns red, but the app keeps running its old copy and gets no later fix in core.
- Remove the six codes from `src/shared/errors.ts`: with them the API does not start.
- Remove their texts from `src/web/copy/errors.ts`. An own wording goes in the second argument of `overrideTexts`; an old text left below the spread wins without an error.
