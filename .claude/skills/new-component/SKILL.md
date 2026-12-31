---
name: new-component
description: Add a component or variant to the kit (src/web/ui or src/core/web/ui), with catalogue, contrast and tests. Only when no existing component fits.
---

# New component or variant

Read [`.claude/repo.md`](../../repo.md), the repo file, first, together with your other first reads: it says what holds in this repository.

A new capability, interaction or component API is full work (skill `spec`): a new component in `src/core/web/ui` with a spec, the rest with a brief. Only a limited fix to an existing component can be lite; a small variant is not lite by itself.

1. **Does a variant fit?** Search on what it must do, twice with other words ("Facts" in the repo file), unless the table of the skill `design` already calls this part adapted or new. A wish that one of them covers already builds nothing: name it. Otherwise a variant, derived from the variant map of core; do not fork. Nothing near enough: a new one, from tokens and existing parts, so that a second screen can use it; call it new with its reason in the PR, where the owner decides. Only a layout for the whole app: propose it and wait for the yes. A hit under `in a screen` that fits: move that one, and let its screen use it from `src/web/ui`; never copy it.
2. **Place.** For this app: `src/web/ui/`. For every app: `src/core/web/ui/`; if you may change that here says "Core" in the repo file, and who lands it "Landing" in the repo file. Export the first through `src/web/ui/index.ts`, the second through `src/web/ui/kit.ts`. Directly above it one line: `/** @purpose <what it is for>. Also: <other words>. */`. An own component also gets its row in the style book: "Own component" in `docs/design/_style-recipes.md`.
3. **Form.** Only tokens (no hex or named colours), a 44 px touch target and the focus ring from the recipe; native elements only here.
4. **Example** on the page `design-system`. For this app: an entry in `src/web/features/app-examples/examples.tsx`. For every app: the matching `*-examples.tsx` in `src/web/features/design-system/` (section from `sections.ts`, panel in `section-panels.tsx`, location in `example-targets.ts`), not in `design-system-page.tsx`. `pnpm check:catalog` asks a reachable example for every component and every finite variant; there is no list of exceptions.
5. **Contrast.** A new Button variant gets a row in `test/ui/contrast.test.ts`.
6. **Tests.** A component test (`*.test.tsx`, jsdom) for behaviour and accessible name; `pnpm ui:check` for axe in light and dark.
