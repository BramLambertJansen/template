# 0124 — Account module in core

Status: accepted

Changes [0040](0040-template-app-en-grens-core-app.md) points 10 to 14, [0042](0042-database-en-datapad.md) points 9 and 13 and
[0115](0115-beheeroverzichten-in-de-template.md) point 7. Threshold: A1 (contract between the zones) and A4.
The move itself is an owner decision of 22 December 2026 (D45, roadmap ST-17). Details, signatures and PRs: spec [account-module](../specs/account-module.md).

## Context

Login, invitation, own account and account management live in the app zone, so a security fix in them reaches an app only by
hand. Core cannot simply take the files: they import the app's roles, permissions, texts, router and generated schema.

## Decision

1. **Border.** The account code is one module in three folders: `account/` under `src/core/shared`, `src/core/api` and `src/core/web`.
   The app registers it and chooses paths, menu, theme, texts and which of its own roles hold a kit permission. Anything else
   is a lesson (D27). HTTP paths, contracts, error codes, permission names, audit actions and default texts stay as they are.
2. **Factories with arguments.** The app passes roles, permissions, texts and paths to factories in core; screens read them from
   one React context. No global registration and no singleton (0040 point 9). The module makes its own typed API client from the same
   core factory, so it does not depend on the type of the app's client.
3. **Kit part of the registers in core.** Permissions, error codes, limits and texts of the module stand next to the base entries
   that core already has. A duplicate key in the app stops at startup; only a text may be overridden. An app gives its own role
   a kit permission per role. It cannot name `user` or `admin` there, and a role without `beheer` cannot get a permission that only `beheer`
   roles have: it would pass without MFA. There is one role registry; a second one stops the API at startup.
4. **The app owns the thin route file, core owns its options.** A route file holds the path, one spread of the options from core
   (`beforeLoad`, `validateSearch`) and the screen from core. A fix in guard or search schema therefore reaches every app. The lint rule
   `route-guard` accepts exactly this form and loses its two file name exceptions.
5. **One path choice.** `src/shared/account.ts` in the app sets the paths; without a choice the present ones apply. Screens, guard, mail
   links and kit tests read that value. A malformed or double path stops the API at startup. A kit test fails when a path has no route, or a
   route without the options or the screen of core.
6. **Core gets its own generated schema.** `pnpm db:generate` writes `src/core/api/db/schema.ts` from a fixed list of kit tables, the same bytes in
   every app. The schema of the app re-exports it and adds the other tables. It is a permitted import from `src/core/api/db` (0042 points 9 and 13).
7. **Core routes use the query builder.** `src/core/api/account` may use `drizzle-orm` with the `tx` of the request, like jobs and privacy;
   never a driver. Every rail that looks at an app path covers the module too.
8. **The overviews of ST-22 belong to the module.** What is built before the move goes along; the rest is built in core directly.

## Alternatives

- **Same files, kit-owned at their present path:** less work, but the border then runs through the app zone. Rejected by the owner (D45).
- **Route files in core with virtual routes:** a new dependency, and the router plugin writes the chosen path into the file, so core
  would differ per app.
- **Guard and search schema in the route file of the app:** the present lint rule would do, but a fix would stop at the seed file.
- **Module augmentation or a registry that screens import:** hides the dependency and makes tests depend on order (0040).
- **Passing the app's API client:** its generic type does not fit a narrower one without a cast.
- **Any kit permission for any own role, as the update design says:** a role without `beheer` could then invite and learn which addresses exist.
- **Paths as an environment variable:** the browser build and the route files would not follow it.
- **A database with only the kit migrations for the core schema:** a second build per run; a list does the same and an app change to a kit
  table still shows up as a difference.
- **The whole app schema again, next to that of core:** two definitions of one table.

## Consequences

- `createApp` returns the role registry next to `fetch`, read-only, so the server can compare it (0040 point 14).
- Screens of the module import the base kit of core, not the app's `src/web/ui`: an app variant of a button does not reach them; tokens do.
- An app can no longer edit the page size, the name length, form messages or the login policy of the module.
- Moving a path breaks links in mails that are already out, at most for the lifetime of the link.
- The move is a breaking change for an app that already exists, so it lands before the first one.
- `check-core` protects the module without a change (0040 points 16 and 17).
