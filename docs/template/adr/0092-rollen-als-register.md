# 0092 — Roles as a registry of the app

Status: accepted

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Changes [0040](0040-template-app-en-grens-core-app.md) points 10 and 11 (roles are an extension point),
[0043](0043-accounts-uitnodigen-mfa-en-beheer.md) points 13, 15 and 16 (dev login, blocking and the countable administrator depend on
`beheer`) and [0052](0052-accountstatus-en-laatste-login.md) point 6 (one definition of the last administrator). Threshold: A1
(new contract between core and app), A2 (role model, migration on existing rows) and A4. Decisions of the owner,
2026-11-06 and 2026-11-14. Worked out in: [spec](../specs/rollenregister.md).

## Context

`user` and `admin` were fixed in core (`ROLES` in `src/core/shared/can.ts`, the seed accounts, the test kit) and in SQL (the text
`'admin'` in functions and a CHECK on `public.user_roles.role`). The rulebook said for a new role "pas core aan" (adjust core)
(R-ARCH-03), but `check-core` forbids an app to change `src/core`. An app with a third role was therefore stuck. The
definition of the last administrator was in three places.

## Decision

1. **The app registers its roles.** `defineRoles` in core, `src/shared/roles.ts` in the app. Per role the flag `beheer`. Core
   gets the registry as an argument (`definePermissions(roles, …)`, `createApp({ roles })`, `createDevLogin`) and itself
   no longer knows any role names.
2. **`user` and `admin` are fixed base roles**; an app adds roles and can remove them again. The emergency command
   `pnpm admin:create` and the seed depend on `admin`.
3. **`beheer` decides, not the name.** Every permission of an admin role requires an MFA session, in `can()`, in the login policy
   and in `app.is_mfa_admin()`. Account management stays behind `app.is_mfa_admin()`: if the permission table grants it to a role
   without `beheer`, the database refuses.
4. **The database knows the same roles.** Table `app.roles`; `public.user_roles.role` references it instead of a CHECK.
   A role goes in and out via `app.register_role` and `app.unregister_role`, only in a migration. A CHECK keeps
   `admin` on `beheer` and `user` without.
5. **One definition of the last administrator:** `app.has_counted_beheer()` (admin role, credential account, not blocked or
   deactivated), always evaluated after the advisory lock. Demoting, blocking, deactivating and removing the flag `beheer` from a role
   use it.
6. **Two sources, guarded by a test.** Registry and `app.roles` can diverge; each layer refuses on its own source
   and `test:db` fails on a difference. No check at startup.

## Alternatives

- **Roles only in the database, core reads them at startup:** the types of `can()` and the permission table are then only known at
  run time, and a typo in a role name does not become a type error.
- **Free roles, also without `admin`:** requires a different emergency command and a way to guard the last admin role; more
  design than an app needs now.
- **A startup check on a difference between registry and database:** also catches an error in the rollout order, but requires an
  extra export from `src/core/api/db` (R-LAYER-06); a difference fails closed, so the test suffices.
- **Renaming `app.is_mfa_admin()`:** affects every policy and pgTAP test that uses the name, without different behaviour. "Admin" in
  that name from now on means admin role.

## Consequences

- If `beheer` is on only in the database, that role counts as administrator and the last administrator according to the registry can
  be removed. That costs availability, not access; `pnpm admin:create` is the emergency exit.
- An existing app, at the template update, adjusts the files that took `ROLES` or `Role` from core; the list is in
  `CHANGELOG.md`. An app with its own CHECK on the role gets, in the migration, the message which role must be registered
  first.
- A role change gets no audit line of its own: it can only happen via a reviewed migration.
- R-ARCH-02, R-ARCH-03, R-AUTH-03, R-AUTH-07 and R-DB-15 follow this ADR; the golden path is in `docs/gouden-pad.md`.
