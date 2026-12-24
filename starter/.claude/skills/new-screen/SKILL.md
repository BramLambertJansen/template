---
name: new-screen
description: Build a new screen with existing kit components, queries, guard and e2e with axe. Use for every new page or route in the frontend.
---

# New screen

Also read `docs/app-skills/new-screen.md` with your first reads: what this app adds to this text. Not there: go on without a word. Limits: "App rules" in `CLAUDE.kit.md`.

A new page or interaction is at least full work (brief first, skill `spec`), even with a small diff. Read `src/shared/permissions.ts` and the components in `src/web/ui/index.ts` and `src/core/web/ui`. Build nothing beside them; if no component fits, stop and propose a variant.

A new resource starts with `pnpm new:resource <name> --roles ...` (queries, list screen, route, menu item). Then, or for a single screen, follow `docs/gouden-pad.md` steps 8 to 11:

1. Queries in `src/web/features/<resource>/queries.ts` (key factory, hooks, mutations that invalidate). `useQuery` and `useMutation` only there; data only through `src/web/lib/api.ts`.
2. Screen in `src/web/features/<resource>/` with components from `#web/ui/index.ts`. In `features/` only layout classes: no raw `<button>`, `<input>`, `<a>`, no colors, no arbitrary values. Loading, empty and error through `<AsyncView>`, forms through `<Form>`.
3. All visible text in `src/web/copy/ui.ts`.
4. File route in `src/web/routes/` under the right layout route (existing: `_app`), with `beforeLoad: guard('<permission>')` and an ErrorBoundary; a menu item per role in `src/web/lib/nav.ts`.
5. E2E in `e2e/` per acceptance criterion with `scanAxe` at 375 and 1280 px and no horizontal scrolling (copy `e2e/accounts.spec.ts`).
6. Proof: `pnpm exec vitest run <path>`, `pnpm typecheck`, `pnpm check:catalogus`, `pnpm ui:check`.
