# 52: Account module in core: decision and spec

**What to build:** the ADR and the spec for moving the account code into `src/core`, so the build does not have to choose anything.

**Blocked by:** None. Reading and writing only; it changes nothing in the starter

**Lands:** the owner (ADR, core). The architect writes both

**Status:** ready-for-agent

**Source:** ST-17 in `docs/roadmap.md`; owner decision 22 December 2026 (D45); `../app-updates.md` §5

- [ ] An ADR that sets the border between core and app for this module and revises R-LAYER-01, R-DB-12 with ADR 0042, and R-WEB-05
- [ ] How core gets its own generated schema from the kit migrations, without importing `src/api/db/schema.ts`
- [ ] What the app registers and may change: path, navigation, theme, texts, roles that hold the account permissions. Everything else is a lesson (D27)
- [ ] Where the kit part of permissions, error codes, limits, audit actions and texts lives in core, and what a duplicate key in the app does
- [ ] The admin screens of ST-22 go along (ADR 0115); only the owner can leave them out
- [ ] The split into PRs, each green on its own; the spec keeps paths, contracts, error codes and texts unchanged
