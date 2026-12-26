---
soort: gewijzigd
---

- The tests of the account module are `kit` (spec account-module, "Closing (PR 7)"; `.kit/starter.json`, `test/starter/account-classes.test.ts`). They take paths, texts, role labels and limits from the app and the kit.
- `loginRequiresMfa` is a required field of `AuthConfig` (`src/core/api/auth/options.ts`).
- The web examples in the golden path, the starter golden path and the skill `new-screen` point to the files feature.
- The example links of the design system to the account screens follow `accountPaths` (`src/web/features/design-system/`): with an own path they led nowhere.

### Bij een update

- The tests of the account module are kit from now on. By pattern, in `e2e/`: `account*.spec.ts`, `backup-codes.spec.ts`, `eigen-account*.spec.ts`, `lijstpagina*.spec.ts`, `login-idle-sign-out.spec.ts`, `login-password-visibility.spec.ts`, `login-second-step.spec.ts`, `mail-outbox.spec.ts`, `me-export.spec.ts`, `rate-limit.spec.ts`; in `src/`: `shared/contracts/accounts-cursor.test.ts`, `web/account*.test.tsx`, `web/email-change-mail-failure.test.tsx`, `web/refresh-failure.test.tsx`, `web/session-expiry.test.tsx`; in `test/`: `api/account*.test.ts`, `api/e-maillengte.int.test.ts`, `api/eigen-account*.int.test.ts`, `api/me*.int.test.ts`, `api/mail-outbox*.int.test.ts`, `api/review-transactions.int.test.ts`, `ui/typografie-en-layout.test.ts`. An update takes over an untouched file and stops on an edited one.
- Take the kit version when your edit was only a text, path, role or heading. Move an own case to a file with a name outside these patterns, for example `src/web/own-account-rule.test.tsx`.
- Four new files are of the app: `e2e/start-screens.spec.ts`, `src/web/profile-menu.test.tsx`, `src/web/files-refresh-failure.test.tsx` and `test/api/files-export.int.test.ts`. An app with other start screens, another menu or no files feature changes or deletes them, and moves its edits of the same cases there.
- Kit helpers for tests changed. `openAccount` is gone from `e2e/support/eigen-account.ts`: open `accountPaths.account` with `page.goto`, or take the function over from `e2e/start-screens.spec.ts`. `signIn` there ends when the login path is left and no longer waits for the profile menu: a test that needs the menu waits for it itself. `createTestApp` in `test/auth/harness.ts` always uses the highest limits (`RATE_LIMIT_MAX`): an own test of a lower limit calls `buildApp` with its own `rateLimits`.
- An own call of `createAuth` passes `loginRequiresMfa`: `createLoginPolicy(roles, withUser)` where users sign in, `() => Promise.resolve(false)` in a script that handles no sign-in.
- The account screens render inside the layout of the app, so a layout that shows nothing without an answer of its own API turns the kit unit tests of those screens red. Report that to the template instead of editing the test.
