---
kind: changed
---

- The account module starts in core (spec account-module, ADR 0124, ticket 53). `GET /api/me`, the account list and the ten account contracts are in `src/core` and the app registers them: `src/shared/account.ts` (paths and contracts) and `createAccountApi` in `src/api/app.ts`. The permissions `me:read`, `accounts:read`, `accounts:invite` and `accounts:manage` and the limits `ACCOUNTS_PAGE_SIZE` and `MAX_NAME_LENGTH` are kit rows now. HTTP paths, error codes and texts do not change.
- `pnpm new:resource` refuses a name that a text group has in any file of `src/core/web/copy`.

### When updating

- Remove `me:read` and `accounts:*` from `ownPermissions` in `src/shared/permissions.ts`; an own role gets them through `kitGrants`. Remove `ACCOUNTS_PAGE_SIZE` and `MAX_NAME_LENGTH` from `src/shared/limits.ts`. Core refuses both as own entries.
- Add `src/shared/account.ts`, spread `accountContracts.all` in `src/shared/contracts/index.ts` and `createAccountApi` in `src/api/app.ts`, and drop the app's own `src/shared/contracts/accounts.ts`, `meContract` and the two routes.
