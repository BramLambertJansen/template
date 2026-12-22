# 52: Account module in core: decision and spec

**What to build:** the ADR and the spec for moving the account code into `src/core`, so the build does not have to choose anything.

**Blocked by:** None. Reading and writing only; it changes nothing in the starter

**Lands:** the owner (ADR, core). The architect writes both

**Status:** done; ADR 0124 and spec `account-module` (`docs/template/specs/account-module.md`), in force once the owner lands them

**Source:** ST-17 in `docs/roadmap.md`; owner decision 22 December 2026 (D45); `../app-updates.md` §5

- [x] An ADR that sets the border between core and app for this module and revises R-LAYER-01, R-LAYER-05, R-DB-12 with ADR 0042, and R-WEB-05. It lists
      every lint and layer rule that looks at a path and must also cover the module
- [x] How core gets its own generated schema from the kit migrations, without importing `src/api/db/schema.ts`
- [x] What the app registers and may change: path, navigation, theme, texts, roles that hold the account permissions. Everything else is a lesson (D27)
- [x] For the path: who owns the thin route file, and how the chosen path reaches the core screens, the mail links (`INVITATION_PATH`, `EMAIL_CONFIRM_PATH`), the
      exceptions of the `route-guard` rule and the kit tests
- [x] Where the kit part of permissions, error codes, limits, audit actions and texts lives in core, and what a duplicate key in the app does
- [x] The admin screens of ST-22 go along (ADR 0115); only the owner can leave them out
- [x] The split into PRs, each green on its own; the spec keeps paths, contracts, error codes and texts unchanged
