---
kind: changed
---

- A pressed button with words shrinks less (1.5 % instead of 4 %); an icon button shrinks as before (spec
  `docs/template/specs/app-thema.md`, part E). Both are now values, `--button-press-scale` and
  `--button-press-scale-icon`.
- More of the look is adjustable: how opaque the surface of the top menu is (`--shell-glass-opacity`), the height and
  stripes of a `Meter` (`--meter-height`, `--meter-background-image`) and the number of items in the top menu
  (`inlineItems` of `TopbarShell`).
- `/design-system` has a section "Adjust the look": try a main color, rounding and space on the page and copy the lines
  for `src/web/styles/theme.css`. Nothing is stored.

### When updating

- For the old shrinking of a button with words, add to `src/web/styles/theme.css`:
  `:root, [data-app-theme] { --button-press-scale: 0.96; }`.
- An app that wants another number of items in its top menu adds `itemsBeforeMore` to `src/web/lib/nav.ts` and passes it
  as `inlineItems` in `src/web/features/layout/app-layout.tsx`; otherwise nothing is needed.
