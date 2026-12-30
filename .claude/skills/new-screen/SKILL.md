---
name: new-screen
description: Build a new screen with existing kit components, queries, guard and e2e with axe. Use for every new page or route in the frontend.
---

# New screen

Read [`.claude/repo.md`](../../repo.md), the repo file, first, together with your other first reads: it says what holds in this repository.

A new page or interaction is at least full work, also with a small diff: first the brief or the spec (skill `spec`), reviewed and without an open blocking finding.

Which parts the screen has and where each comes from stands in the table of the skill `design`, with the brief or spec. No table: the main session makes it first with that skill, a subagent asks for it. Build each part as the table says, an adapted or new one through the skill `new-component`; build nothing beside the components. Read the style book, `docs/design/style-book.md`, before you build; step 5 of `design` holds while you build. Look up the permissions that exist ("Facts" in the repo file) and the contracts in `src/shared/contracts/index.ts`. A new resource starts with `pnpm new:resource <name> --roles <roles>` (main session only): queries, a list screen, the route and the menu item. Then, or for a single screen, steps 8 to 11 of `docs/golden-path.md`, in this order:

1. **Queries** in `src/web/features/<resource>/queries.ts`: key factory, hooks, mutations that invalidate. `useQuery` and `useMutation` only there, data only through `src/web/lib/api.ts`.
   - **One request per list.** No query hook in a row or card: what a row shows comes with the list. Missing there: add it to the contract (skill `new-route`); when it asks another permission than the list does: stop and ask.
   - **Sent twice.** The button that writes cannot be used again while its mutation runs: `busy`, or `<Form>` with `await mutateAsync(…)` in `onSubmit`. That does not stop every second request, the route does (skill `new-route`, "Sent twice."): when a second one costs something and the route lets it through, stop and ask. After an error the list is fetched again, because the first try may have worked: `onSettled`, as `useUploadFile` in `src/web/features/files/queries.ts`; a generated hook has `onSuccess`, so change it.
2. **Screen** in `src/web/features/<resource>/` with components from `src/web/ui/index.ts`; in that folder only layout classes. Loading, empty and error through `<AsyncView>`, forms through `<Form>`.
3. **Text.** All visible text in `src/web/copy/ui.ts`, in the language of the app, by its word list: `src/web/copy/word-list-en.test.ts` (English) or `src/web/copy/word-list.test.ts` (Dutch).
4. **Route** in `src/web/routes/` under the layout route where the screen belongs (existing: `_app`), with `beforeLoad: guard('<permission>')`; the router gives it the ErrorBoundary, do not switch that off. A menu item per role in the navigation list of that shell in `src/web/lib/nav.ts`. Another shell: the part on a second shell in `docs/golden-path.md` ("A second shell").
5. **E2E.** An entry in `e2e/screens.ts` that opens the screen with data in it; the kit checks it at every width, in light and dark and with text at 200 %. A test in `e2e/` per acceptance criterion (shape: `e2e/files.spec.ts`), with `checkScreen(name, shows)` for an empty state, an error or an open dialog where it matters. One test does the main task of the screen with the keyboard alone.
6. **Proof while building.** `pnpm exec vitest run <path>`, `pnpm typecheck`, `pnpm check:catalog` and `pnpm ui:check`. Then steps 6 and 7 of the skill `design`.

## Sources

`backend-design`. Licences: `plugins/THIRD-PARTY-NOTICES.md`.
