---
name: new-screen
description: Build a new screen with existing kit components, queries, guard and e2e with axe. Use for every new page or route in the frontend.
---

# New screen

Read [`.claude/repo.md`](../../repo.md), the repo file, first, together with your other first reads: it says what holds in this repository.

A new page or interaction is at least full work, also with a small diff: first the brief or the spec (skill `spec`), reviewed and without an open blocking finding.

Look up the components, routes and permissions that exist ("Facts" in the repo file). Build nothing beside the components; if none fits, stop and propose a variant (skill `new-component`). A new resource starts with `pnpm new:resource <name> --roles <roles>` (main session only): queries, a list screen, the route and the menu item. Then, or for a single screen, steps 8 to 11 of `docs/gouden-pad.md`, in this order:

1. **Queries** in `src/web/features/<resource>/queries.ts`: key factory, hooks, mutations that invalidate. `useQuery` and `useMutation` only there, data only through `src/web/lib/api.ts`.
   - **One request per list.** No query hook in a row or card: what a row shows comes with the list. Missing there: add it to the contract (skill `new-route`).
   - **Sent twice.** The button that writes is `busy` while its mutation runs. After an error the list is fetched again, because the first try may have worked: `useUploadFile` in `src/web/features/files/queries.ts`.
2. **Screen** in `src/web/features/<resource>/` with components from `#web/ui/index.ts`; in `features/` only layout classes. Loading, empty and error through `<AsyncView>`, forms through `<Form>`.
3. **Text.** All visible text in `src/web/copy/ui.ts`, in the language of the app, by the word list in `src/web/copy/woordenlijst.test.ts`.
4. **Route** in `src/web/routes/` under the layout route where the screen belongs (existing: `_app`), with `beforeLoad: guard('<permission>')` and an ErrorBoundary; a menu item per role in the navigation list of that shell in `src/web/lib/nav.ts`. Another shell: the part on a second shell in `docs/gouden-pad.md` ("A second shell", in the template still "Een tweede schil").
5. **E2E** in `e2e/` per acceptance criterion, with `scanAxe` at 375 and 1280 px and without horizontal scrolling (shape: `e2e/accounts.spec.ts`). For the reviewer: `uxScreenshot(page, testInfo, name)` from `e2e/support/ux.ts`, at both widths.
6. **Proof while building.** `pnpm exec vitest run <path>`, `pnpm typecheck`, `pnpm check:catalogus` and `pnpm ui:check`.

## Sources

`backend-design`. Licences: `plugins/THIRD-PARTY-NOTICES.md`.
