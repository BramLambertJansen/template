---
status: approved # #715
namespace: rollenregister
---

# Roles as a registry of the app (ST-16)

## Goal

An app adds roles without changing `src/core`; the MFA requirement and the last admin hang on `beheer`, not on the name `admin`.

## Roles and who sees what

Fixed `user` and `admin` (beheer) (OV-1), plus roles of the app. Admin role: `mfa` on every allowed permission (`can()`, `app.is_mfa_admin()`, login policy). Account management (`app.assign_role`, `app.set_account_blocked`, `app.set_account_deactivated`, `app.accounts`, `app.audit_log`) stays behind `app.is_mfa_admin()`; if the permission table gives it to a role without `beheer`, only the database refuses (`42501` → `FORBIDDEN`), closed. One role per account.

## Design

- **Registry.** `defineRoles` (`src/core/shared/roles.ts`) adds `user`/`admin`; the app supplies `src/shared/roles.ts` (`roles = defineRoles({ planner: { beheer: false } })`, `type Role`). Throws on `user`/`admin` as an extra, a name outside `^[a-z][a-z0-9_]*$` or above `ROLE_NAME_MAX_LENGTH` (32). `roles.isBeheer(onbekend)` = false, `roles.parse(onbekend)` = null.
- **Core gets the registry as an argument** (R-LAYER-02): `definePermissions(roles, table)` (the route kit reads `permissions.roles`), `createApp({ roles, devLogin })`, `createDevLogin(steps, { roles, seedAccounts })`, set in `src/api/kit.ts`, `src/api/app.ts`, `src/api/server.ts`. `ROLES`/`Role` gone from core; `withUser` gives `role: string | null`; `asUser` takes any role from `app.roles`, `mfa` with `beheer`.
- **The app reads the registry:** `src/api/login-policy.ts` (`roles.isBeheer`), `actorFromMe` (beheer → `mfa`); `homeFor(actor)` = `/admin` if `can(actor, 'accounts:read')`, otherwise `/`.
- **Divergence** (guarded by AC-13). Role only in the registry → assigning fails (FK); only in the database → `FORBIDDEN`; `beheer` only in the registry → the database refuses account management. `beheer` only in the database → that role counts as admin, so the last one according to the registry can go (availability, no leak; emergency exit `pnpm admin:create`).
- **Laatste beheerder.** `app.has_counted_beheer()`: admin role, credential account, no `blocked_at`/`deactivated_at`; always after the lock `public.user_roles:last_admin`. Trigger `public.user_roles`: `old` beheer and (delete or `new` not beheer) and not `has_counted_beheer()` → `LAST_ADMIN` (`admin`→`admin` and `eigenaar`→`admin` succeed). Trigger `roles_keep_one_beheer` (`after update or delete for each row` on `app.roles`, no `WHEN` clause): if `old.beheer` and (delete or not `new.beheer`), the trigger function first takes the lock and then evaluates both conditions: `old.name` has countable holders and not `has_counted_beheer()` → `LAST_ADMIN`. Blocking and deactivating use the same function, also after the lock.
- **Dev.** Seed to `src/api/dev/seed-accounts.ts` (`Record<Role, SeedAccount>`, same addresses); one TOTP key (`SEED_ADMIN_TOTP_SLEUTEL`) for every admin role; the role switcher and `roleLabels` read `roles.names`.
- **Adding or removing a role:** golden path in `docs/gouden-pad.md`.

## Data changes (with grants)

One migration (expand and contract together: old code writes only `user`/`admin`):

1. `app.roles (name text primary key check (name ~ '^[a-z][a-z0-9_]*$' and length(name) <= 32), beheer boolean not null, check ((name <> 'admin' or beheer) and (name <> 'user' or not beheer)))`; rows `user`, `admin` and `app.retention` (`keep` null) before `enable`/`force row level security` (R-DB-17).
2. Grants: `select` to `app_authenticated` (`roles_select_authenticated`, only with a logged-in actor: `using ((select app.current_user_id()) is not null)`, owner 2026-11-15); `select, insert, update, delete` to `app_definer`: `roles_definer_select` `using (true)`, `roles_definer_insert` `with check (true)`, `roles_definer_update` `using (true) with check (true)`, `roles_definer_delete` `using (name not in ('user', 'admin'))`. Only the delete policy excludes the base roles; on update the CHECK guards them. `app_migrator` inherits these rights via `app_definer`.
3. `select app.assert_roles_registered()`: fails (`P0001`) with "registreer eerst rol <naam>" if `public.user_roles` holds a role that is not in `app.roles` (an app with its own CHECK).
4. `user_roles_role_fkey` to `app.roles(name)` (restrict); `drop constraint if exists user_roles_role_check`.
5. Security definer, `search_path = ''`, owner `app_definer`, `revoke all from public`, no grants, `intern`: `app.register_role(text, boolean)` (upsert; `22023` for `user`/`admin`; no audit, OV-4), `app.unregister_role(text)` (`22023` for a base role, `23503` with holders), `app.assert_roles_registered()`, `app.has_counted_beheer()`, `app.roles_keep_one_beheer()`. `create or replace` with `beheer`: `app.is_mfa_admin()` (OV-3), `app.user_roles_keep_one_admin()`, `app.set_account_blocked`, `app.set_account_deactivated`.

## Routes and error codes

No new ones. `POST /api/dev/login-as`, `GET /api/me`, account contracts: `z.enum(roles.names)`.

## Integration

n/a — no external service.

## Copy the shape of

- `src/shared/permissions.ts`: registering in `src/shared` with a `define…` function from core.
- `db/tests/user_roles.sql`: pgTAP per policy and the LAST_ADMIN cases.
- `db/tests/integration_switches.sql`: a table that only definer functions fill.

## Reuse and UX

- Existing components: `DevRoleSwitcher`, one button per role. No new screens or texts.

## Acceptance criteria

Test registry: `planner` (no beheer), `eigenaar` (beheer) and `toezicht` (beheer). Test table: `eigenaar` has `accounts:read` and `accounts:manage`, `toezicht` `me:read`, `planner` `me:read`. Race tests commit their roles and clean them up idempotently in `beforeAll` and in `finally` (holders of test roles to `user`, then `app.unregister_role`). The four existing race tests (`test/auth/roles.int.test.ts`, `test/api/account-blocking.int.test.ts`, `account-lifecycle.int.test.ts`, `accounts-audit.int.test.ts`) stay unchanged.

- **rollenregister/AC-1**: Default registry: all existing tests green; only those under "Also affects" change. Test: `src/shared/roles.test.ts`
- **rollenregister/AC-2**: Routes via the test kit (`asUser('planner')`), without a core change: `app.use` and `me:read` succeed, the rest `FORBIDDEN`. Test: `test/auth/roles-routes.int.test.ts`
- **rollenregister/AC-3**: `eigenaar` with `password`: allowed routes `MFA_REQUIRED`, `app.is_mfa_admin()` false. Test: `test/auth/roles-routes.int.test.ts`
- **rollenregister/AC-4**: `eigenaar` with `mfa`: `app.assign_role` and `app.set_account_blocked` succeed, `app.audit_log` readable. Test: `test/auth/roles-routes.int.test.ts`
- **rollenregister/AC-5**: `planner` with `mfa`: `42501` on the three account functions, nothing in `app.accounts` and `app.audit_log`. Test: `test/auth/roles-routes.int.test.ts`
- **rollenregister/AC-6**: Logging in as `eigenaar` requires MFA; `actorFromMe` gives `mfa`, `homeFor` `/admin`, the guard of `/admin` lets it through. `toezicht` (beheer, without `accounts:read`) and `planner`: `homeFor` `/`. `isBeheer('baas')` false, `parse('baas')` null. Test: `src/web/lib/session-roles.test.ts`
- **rollenregister/AC-7**: Blocking, deactivating, demoting to `user` or deleting the last countable admin (`eigenaar`): `LAST_ADMIN`, rolled back, no audit row; blocked, deactivated and invited ones do not count. `eigenaar` → `admin` succeeds. Test: `db/tests/roles.sql`
- **rollenregister/AC-8**: `app.register_role('eigenaar', false)` when only `eigenaar` has countable holders: `LAST_ADMIN`, `beheer` stays true; with a countable `admin` added: succeeds. Test: `db/tests/roles.sql`
- **rollenregister/AC-9**: Without accounts `register_role('planner', false)`, `register_role('eigenaar', true)`, then `register_role('eigenaar', false)` and `unregister_role('eigenaar')` succeed; registering `planner` also succeeds next to countable admins. Test: `db/tests/roles.sql`
- **rollenregister/AC-10**: Concurrently (a) two admins with different admin roles demote or block each other; (b) `register_role('eigenaar', false)` against blocking the last `admin`; (c) T1 `register_role('eigenaar', false)` without holders, open; T2 `assign_role(X, 'eigenaar')` for a countable account; T3 demotes the last `admin`. In (a) and (b) exactly one succeeds, the other gives `LAST_ADMIN`; in (c) `has_counted_beheer()` gives true afterwards, and every refused transaction gives `LAST_ADMIN` (with T1 first: T3 refused). Test: `test/auth/roles-races.int.test.ts`
- **rollenregister/AC-11**: `register_role`/`unregister_role` as `app_authenticated` (also `admin` with MFA): `42501`; with `'user'`/`'admin'`: `22023`; `Baas` or 33 characters: CHECK. As `app_migrator` directly `update app.roles set beheer = false where name = 'admin'`: CHECK; `delete` of `admin` touches 0 rows. Test: `db/tests/roles.sql`
- **rollenregister/AC-12**: `assign_role(id, 'baas')` without `baas` in `app.roles`: `23503`; `unregister_role` with holders: `23503`. A role in `app.roles` but not in the registry: `FORBIDDEN` on every route, also `app.use`. Test: `test/auth/roles-routes.int.test.ts`
- **rollenregister/AC-13**: `compareRoles` reports a role only in the registry, only in the rows, a different `beheer` (unit per direction); `test/auth/roles-register.int.test.ts` fails on a difference. Test: `src/core/shared/compare-roles.test.ts`
- **rollenregister/AC-14**: `defineRoles` throws on `user`/`admin` as an extra, an invalid name, 33 characters; a test keeps `ROLE_NAME_MAX_LENGTH` equal to the CHECK (R-CODE-07). Test: `src/core/shared/roles.test.ts`
- **rollenregister/AC-15**: The role switcher shows every role; dev login as an admin role `mfa`, otherwise `password`; unknown role `400 VALIDATION`; a role in the registry without a row in `app.roles` fails in the seed (`23503`), the dev login gives `INTERNAL_ERROR`. Test: `src/web/dev/role-switcher-roles.test.tsx`
- **rollenregister/AC-16**: If a role gets `beheer`, allowed routes for a `password` session give `MFA_REQUIRED`; if it loses it, an `mfa` session keeps only the permissions of the role and the database refuses account management. Test: `test/auth/roles-routes.int.test.ts`
- **rollenregister/AC-17**: In a transaction that rolls back (pgTAP): drop `user_roles_role_fkey`, add a row with role `baas`, call `app.assert_roles_registered()` → `P0001` "registreer eerst rol baas". Without such a row the call succeeds. That existing rows are kept is checked only by the review: the migration changes and deletes no rows in `public.user_roles`. Test: `db/tests/roles.sql`

## Edge cases

n/a — the edge cases are criteria under Acceptance criteria (AC-7 up to and including AC-12, AC-15 up to and including AC-17) and under Ontwerp, "Divergence" and "Laatste beheerder".

## Also affects

- `check:migrations`, `check:secdef`, `check:snapshot`, `test:db`: pgTAP per policy (`db/tests/roles.sql`), `db/tests/functies.sql`, `db/tests/retention.sql`.
- Changed tests (R-TEST-02); completeness can be checked with `git grep -l "definePermissions("` and `git grep -l "ROLES\|\bRole\b" -- src test scripts`:
  - A, reason `definePermissions(roles, …)`: `src/core/shared/can.test.ts`, `can-unknown-permission.test.ts`, `list-search.test.ts`; `src/core/api/http/partner-route.test.ts`, `request-id.test.ts`; `src/core/api/route/audit.int.test.ts`, `fixture.test-helper.ts`; `src/core/web/lib/guard.test.ts`; `src/core/web/ui/route-error.test.tsx`; `test/audit/ctx-audit.int.test.ts`; `test/datapad/request-id.int.test.ts`; `test/integrations/partner-step.int.test.ts`, `switch.int.test.ts`; `test/outbound/route-guard.int.test.ts`.
  - B, reason registry instead of `ROLES`/`Role`/`'admin'`: `src/shared/permissions.test.ts`; `src/web/lib/session.test.ts`; `src/web/dev/role-switcher.test.tsx`; `src/core/api/dev/login-as.test.ts`; `src/core/api/http/dev-login.test.ts`; `test/auth/dev-login.int.test.ts`; `test/security/routes.int.test.ts` (security/AC-4), `fixtures.ts`, `controles.ts`, `resources.ts`; `test/rails/new-resource.test.ts`.
  - C, reason CHECK → FK: `db/tests/user_roles.sql` (`'baas'`: `23514` → `23503`).
- Code in core: `src/core/shared/can.ts`, `src/core/shared/roles.ts` (new), `src/core/shared/limits.ts`; `src/core/api/http/create-app.ts` (`ROLES`, `Role`, `DevLogin`); `src/core/api/route/context.ts`; `src/core/api/db/types.ts`, `test-transaction.ts`; `src/core/web/lib/api-client.ts` (`devLoginAs`); `src/core/api/dev/login-as.ts` (TOTP per admin role), `totp.ts`; `src/core/api/dev/seed-accounts.ts` (seeds move, password and TOTP key stay).
- Code in the app: `src/shared/roles.ts` (new), `permissions.ts`, `contracts/accounts.ts`, `contracts/me.ts`; `src/api/kit.ts`, `app.ts`, `server.ts`, `login-policy.ts`, `routes/accounts.ts`, `dev/seed-accounts.ts` (new); `src/web/copy/ui.ts`, `lib/session.ts`, `dev/role-switcher.tsx`, `dev/switch-role.ts`, `features/accounts/invite-dialog.tsx`.
- Scripts: `scripts/seed.mjs`, `scripts/kit/new-resource.mjs`, `scripts/kit/feiten-secties.mjs`; `scripts/admin-create.mjs` and `scripts/kit/check-new-resource.mjs` keep `'user'`/`'admin'` (base roles).
- ADR 0092 revises ADR 0040 points 10–11, 0043 points 13, 15–16, 0052 point 6; R-ARCH-02 (+`roles.ts`), R-ARCH-03, R-AUTH-03, R-AUTH-07, R-DB-15, `.claude/rules/`, `docs/gouden-pad.md` follow.
- Release note for apps: the app files above and an own CHECK (AC-17). Adjust roadmap ST-16: before the trial app (owner 2026-11-11), no decision PR (ADR 0090), exception C.

## Out of scope

More roles per account; renaming; startup check; ST-17.

## Test plan

n/a — every criterion names its test file after Test:; the changed tests and the checks are under Also affects.

## Open questions

None. Decided by the owner on 2026-11-14:

- **OV-1**: fixed `user`/`admin`, the app adds roles.
- **OV-2**: no startup check; `test:db` is a mandatory check.
- **OV-3**: `app.is_mfa_admin()` keeps its name.
- **OV-4**: no audit row for `register_role`/`unregister_role`.
- **OV-5**: one PR, database commit first.
