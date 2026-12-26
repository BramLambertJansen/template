---
kind: changed
---

- Login comes from core (spec account-module, PR 6): `LoginPage` with `accountRoutes.login`, with the second step, enrolment and recovery codes. Screen, notices, return path, answers and order of steps are the same for an app that sets nothing. The last screens of the account module are now in core.
- `INVALID_CREDENTIALS`, `INVALID_TOTP` and `INVALID_BACKUP_CODE` are core error codes, with their texts in `src/core/web/copy/errors.ts`, and `loginInput`, `totpInput` and `backupCodeInput` are in `src/core/shared/account/schemas.ts`.
- The login policy is fixed: core makes it from `devLogin.roles`, and MFA is asked of every role with `beheer`.
- The server does not start when the app, or one of its routes, has another role registry than `devLogin`, or when the app has none.
- New for an app: own texts of the groups `login`, `totp`, `backupCode` and `totpSetup` through `overrideTexts`. `route-guard` has no exception by file name any more.

### When updating

- Something of its own on the login page, such as a link, has no place there any more: the page of core has no slot.
- Delete `src/web/features/login/`, and make `src/web/routes/login.tsx` the thin form, `createFileRoute('/login')({ ...accountRoutes.login, component: LoginPage })`.
- Delete `login-policy.ts` with its test in `src/api/`, and drop `loginRequiresMfa` with its import from `src/api/server.ts`. A configuration built in a variable first gives no type error, but an own policy has no effect any more. Its answer never demanded MFA. A policy that throws did refuse the sign-in, and that refusal is gone.
- A role that must use MFA gets `beheer: true` in `src/shared/roles.ts` and a migration with `select app.register_role('<role>', true);`. It then passes every admin check in the database, the audit log included. MFA without admin rights does not exist.
- Pass the same `roles` to `createApp` and `devLogin`, otherwise the server does not start.
- Remove the three codes from `src/shared/errors.ts` and their texts from `src/web/copy/errors.ts`, and the groups `login` (now with `visibilityLabel`), `totp`, `backupCode` and `totpSetup` from `src/web/copy/ui.ts`; an own wording goes in the second argument of `overrideTexts`.
- Take `loginInput`, `totpInput` and `backupCodeInput` from `src/core/shared/account/schemas.ts` and delete `src/shared/schemas/auth.ts`.
- Delete `src/web/lib/auth.ts`, or keep it when an own screen uses it.
- Delete these tests of the app, the kit brings them from core: `auth.test.ts`, `account-length-messages.test.ts`, `backup-code-input.test.ts` and `login-email-length.test.ts` in `src/shared/schemas/`.
- This note takes the place of these earlier ones: import `BackupCodesList` on the login page and keep `login.visibilityLabel`; the change for `sessie=verlopen` in `login.tsx`; `href` in `login.tsx` and in the login queries of the app; and `src/web/lib/auth.ts` as the import for own screens, which is now `createAuthApi` of `src/core/web/lib/auth.ts`.
