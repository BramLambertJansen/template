---
name: nieuw-component
description: Add a component or variant to the kit (src/web/ui or src/core/web/ui), with catalogue, contrast and tests. Only when no existing component fits.
allowed-tools: Bash(node scripts/kit/feiten.mjs *)
---

# New component or variant

A new capability, interaction or component API is full work (skill `spec`: a new component in `src/core/web/ui` with a spec, the rest with a brief); only a limited fix to an existing component
can be lite (framework §8). A small variant is not automatically lite.

Existing components:

!`node scripts/kit/feiten.mjs componenten`

First: does an existing component fit with a variant? Then a variant (derive it from the variant map of core, do not fork).
1. App-specific: `src/web/ui/`; for every app: `src/core/web/ui/` (gate path and owner path: the owner merges). Export through `src/web/ui/index.ts`.
2. Only tokens (no hex or named colours), a 44 px touch target and the focus ring from the recipe; native elements only here.
3. Put the example on `/design-system` in the matching `*-examples.tsx` in `src/web/features/design-system/` (section from `vakken.ts`, panel in `vak-panels.tsx`, location in `example-targets.ts`), not in `design-system-page.tsx`: `pnpm check:catalogus` demands a reachable example for every component and every finite variant (ADR 0048). No exception list.
4. New Button variant: a row in `test/ui/contrast.test.ts`.
5. A component test (`*.test.tsx`, jsdom) for behaviour and accessible name; `pnpm ui:check` for axe in light and dark.
