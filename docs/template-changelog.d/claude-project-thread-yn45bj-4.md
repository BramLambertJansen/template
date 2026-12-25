---
kind: changed
---

- `/design-system` and the UI barrel have a kit part and an app part (spec kit-and-app-parts, ticket 51): the kit exports in `src/web/ui/kit.ts`, which `src/web/ui/index.ts` passes on, and own examples in `src/web/features/app-examples/examples.tsx`, shown in the tab `Eigen onderdelen`. `check:catalogus` refuses an own export with the name of a kit export, and a core component that `kit.ts` does not export. `eslint-suppressions.json` in the starter only lists files that are in it. No behaviour, text or permission changes for an app without own examples.

### When updating

- Make `src/web/ui/index.ts` the line `export * from './kit.ts';` plus only your own exports. An own export with the name of a kit export is red in `check:catalogus`: rename your own.
- Add `src/web/features/app-examples/examples.tsx` if the update did not bring it: `export const appExamples: readonly AppExample[] = [];`, with `import type { AppExample } from '../design-system/app-example.ts';`. The type check fails without it.
- Move the examples of your own components from `src/web/features/design-system/` to that list and take the kit version of that folder. Kit screens import from `#web/ui/kit.ts`; your screens keep `#web/ui/index.ts`.
- Own examples count in `bundleBudgetKb.catalogus` in `src/web/bundle-budget.ts`; raise your own number if you go over it.
