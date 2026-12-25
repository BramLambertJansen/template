---
kind: changed
---

- The account module starts in core (spec account-module, ADR 0124, ticket 53). `GET /api/me`, the account list and the ten account contracts are in `src/core` and the app registers them: `src/shared/account.ts` (paths and contracts) and `createAccountApi` in `src/api/app.ts`. The permissions `me:read`, `accounts:read`, `accounts:invite` and `accounts:manage` and the limits `ACCOUNTS_PAGE_SIZE` and `MAX_NAME_LENGTH` are kit rows now. HTTP paths, error codes and texts do not change.
- The account list screen with its dialogs, `useMe`, `useLogout`, the session part of the guard and the screen texts are in core too (`src/core/web/account/`, `src/core/web/copy/account.ts`). Behaviour, focus order and texts do not change. An app no longer edits these screens; it changes a text in `src/web/copy/ui.ts` and a path in `src/shared/account.ts`.
- The lint rule `route-guard` also accepts the thin route file of a module screen.
- `pnpm new:resource` refuses a name that a text group has in any file of `src/core/web/copy`.

### When updating

- Remove `me:read` and `accounts:*` from `ownPermissions` in `src/shared/permissions.ts`; an own role gets them through `kitGrants`. Remove `ACCOUNTS_PAGE_SIZE` and `MAX_NAME_LENGTH` from `src/shared/limits.ts`. Core refuses both as own entries.
- Add `src/shared/account.ts`, spread `accountContracts.all` in `src/shared/contracts/index.ts` and `createAccountApi` in `src/api/app.ts`, and drop the app's own `src/shared/contracts/accounts.ts`, `meContract` and the two routes.
- Add `src/web/lib/account.ts` (`createAccountWeb`), take `guard`, `meQuery`, `expireSession`, `actorFromMe`, `homeFor` and `RouterContext` in `src/web/lib/session.ts` from it, and put `AccountProvider` around the outlet in `src/web/routes/__root.tsx`.
- `src/web/copy/ui.ts`: replace the groups `accounts` and `inviteDialog` with `...overrideTexts(accountTexts, {})` and move own wording into the second argument. An old group that stays below the spread wins without an error, and then a later text fix of the kit does not arrive. `copy.accounts.roleName` and `roleLabel` are gone; role names stay in `roleLabels`.
- Make `src/web/routes/_app/admin/accounts.tsx` the thin form: `{ ...accountRoutes.accounts, component: AccountsPage }`. Delete `src/web/features/accounts/` and `src/web/features/session/`; own screens import `useMe`, `useLogout` and `useSameUser` from `#core/web/account/queries.ts`.
- `homeFor` gives a `string` now: go there with `href`, not `to` (`src/web/routes/login.tsx`, `src/web/features/login/queries.ts`, `src/web/dev/switch-role.ts`); `safeRedirect` comes from `account` and `LOGIN_PATH` is gone.
- Take over `useCleanUpOnLeave` and `useLeaveWhenUnfinished` in `src/web/features/layout/app-layout.tsx` (#1657): the guard of core sends an unfinished admin to sign-in, and only the layout of the app then clears the data of the previous user.
- A test that renders a component with `useLogout` or a module screen puts `AccountProvider` around it.
