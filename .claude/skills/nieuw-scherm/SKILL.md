---
name: nieuw-scherm
description: Build a new screen with existing kit components, queries, guard and e2e with axe. Use for every new page or route in the frontend.
allowed-tools: Bash(node scripts/kit/feiten.mjs *)
---

# New screen

A new page or interaction is at least full work (framework §8), even with a small diff: first the brief (skill `spec`). The steps below are
the build part of that workflow.

Components that exist (build nothing beside them; if none fits, stop and propose a variant):

!`node scripts/kit/feiten.mjs componenten`

Routes and permissions:

!`node scripts/kit/feiten.mjs routes permissies`

A new resource starts with `pnpm new:resource <naam> --rollen …` (main session): queries, a list screen, the route and
the menu item. Then, or for a single screen, `docs/gouden-pad.md`, steps 8 to 11:
1. Queries in `src/web/features/<resource>/queries.ts` (key factory, hooks, mutations that invalidate). `useQuery`/`useMutation` only there (lint).
2. Screen in `src/web/features/<resource>/` with components from `#web/ui/index.ts`; in `features/` only layout classes. Loading, empty and error through `<AsyncView>`, forms through `<Form>`.
3. All visible text in `src/web/copy/ui.ts`, in Dutch according to the word list (`src/web/copy/woordenlijst.test.ts`).
4. File route in `src/web/routes/` as a child route of the layout route where the screen belongs (existing: `_app`), with `beforeLoad: guard('<permissie>')`; a menu item per role in the navigation list of that shell in `src/web/lib/nav.ts`. If the screen belongs in a new layout route (another shell): follow `docs/gouden-pad.md`, section "Een tweede schil".
5. E2E in `e2e/` per acceptance criterion with `scanAxe` at 375 and 1280 px and without horizontal scrolling (example: `e2e/accounts.spec.ts`). For the reviewer in UX mode: `uxScreenshot(page, testInfo, naam)` from `e2e/support/ux.ts` (375 and 1280 px).
6. Proof while building: the unit tests of the screen (`pnpm exec vitest run <pad>`), `pnpm typecheck`,
   `pnpm check:catalogus` and `pnpm ui:check`. The pre-push hook runs `pnpm gate:push` (scoped) and CI (`pnpm pr:verify`) the full `pnpm gate:fast`.
