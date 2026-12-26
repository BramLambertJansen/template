---
kind: changed
---

- The own account and the email confirmation come from core (spec account-module, PR 5): `AccountPage` with `accountRoutes.account` and `EmailConfirmPage` with `accountRoutes.emailConfirm`. The six other `/me` routes, their services, contracts and schemas are in core too, and `Section` is part of the base kit. Screens, links in the mails, answers and order of steps are the same for an app that sets nothing.
- `WRONG_PASSWORD`, `SESSION_NOT_FRESH` and `EMAIL_LINK_INVALID` are core error codes, with their texts in `src/core/web/copy/errors.ts`, and `me:update` is a permission of the kit.
- The server does not start when an app replaces an account service of the kit (`invitations`, `profile` or `sessions`).
- New for an app: the paths `account` and `emailConfirm` in `defineAccountPaths`, and own texts of both screens through `overrideTexts`. A changed path also needs the route file renamed, and confirmation links that are still open point to the old path and stop working.

### When updating

- First move an own section of the account page to a route of its own: the page of core does not show it.
- Delete `src/web/features/account/`, `me.ts` in `src/api/routes/` with its import and six names in `src/api/app.ts`, and `me.ts` in `src/shared/contracts/` with its six contracts in `src/shared/contracts/index.ts`.
- `section.tsx` in `src/web/ui/` is kit and goes with the update: own code that imports `#web/ui/section.tsx` takes `Section` from `#web/ui/index.ts`.
- Make `src/web/routes/_app/account.tsx` the thin form, `createFileRoute('/_app/account')({ ...accountRoutes.account, component: AccountPage })`, and `email-bevestigen.tsx` there the same with `accountRoutes.emailConfirm` and `EmailConfirmPage`.
- Reduce `src/api/services.ts` to `AppServices extends AccountServices` with the services of the app only, and return `{ ...createAccountServices(auth), files }`. With an own `invitations`, `profile` or `sessions` the server does not start, also when the app only added a function to one: such a function goes to a group with a name of its own.
- Remove the row `me:update` from `ownPermissions` in `src/shared/permissions.ts`: with it API and web do not start. Give an own role that stood in it `me:update` through `kitGrants`, otherwise it loses its account page without an error.
- Remove the three codes from `src/shared/errors.ts`: with them the API does not start. Remove their texts from `src/web/copy/errors.ts`, and the groups `account` and `backupCodes` from `src/web/copy/ui.ts`; an own wording goes in the second argument of `overrideTexts`. Keep `login.visibilityLabel`.
- Take `changePasswordInput`, `changeEmailInput` and `generateBackupCodesInput` from `src/core/shared/account/schemas.ts`, and remove them from `src/shared/schemas/auth.ts`.
- On the login page import `BackupCodesList` from `#core/web/account/own-account/backup-codes-list.tsx`.
- Delete these tests of the app, the kit brings them from core: `me.test.ts` and `me-sessions.test.ts` in `src/shared/contracts/`, `change-password.test.ts` in `src/shared/schemas/`, `sessions-typografie.test.tsx` in `src/web/features/account/`.
- Move `account-deel2.test.tsx` and `refresh-failure.test.tsx` from `src/web/features/account/` to `src/web/` before deleting that folder.
- Change the import path in `accounts-cursor.test.ts` in `src/shared/contracts/`, `email-length.test.ts` in `src/shared/`, `account-length-messages.test.ts` in `src/shared/schemas/` and `me-export.int.test.ts` in `test/api/`.
- `typografie-en-layout.test.ts` in `test/ui/` reads `Section` and the sessions section from their place in core.
- In `permissions.test.ts` in `src/shared/` the row `me:update` leaves the table `own`; an own role that stood in it goes to `ownRoles`.
