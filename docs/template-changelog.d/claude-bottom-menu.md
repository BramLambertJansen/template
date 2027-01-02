---
kind: changed
---

- On a phone (20rem up to `md` wide and at least 24rem high) the main menu is a floating bar at the bottom, in place of
  the menu button: all items when there are four or fewer, otherwise the first three and "More", which slides the rest
  up in a list (spec `docs/template/specs/schillen.md`, part D). Both shells have it. On a computer nothing changes in a normal window; one as narrow as a phone, zoomed in or
  with very large text, shows the bar too.
- While typing with a finger the bar moves out of view. Messages, `BulkActions` at the bottom, the end of the page and
  keyboard focus stay clear of it.
- `Dialog` has the variant `sheet-bottom`. The token `--shell-bottom-menu-height` (4rem) sets the height of the bar, and
  `--shell-glass-opacity` now counts for both menus. The default look record gains the lines of the bar, the room it takes
  and the new variant.

### When updating

- The order of `navItems` in `src/web/lib/nav.ts` now decides what stands in the bar: put the most used first.
- Your own `e2e/start-screens.spec.ts`, test "narrow screen": use a window of 667 x 375 instead of 375 x 900, expect the
  sheet to be 375 high, and click beside it at `(500, 190)` instead of `(365, 450)`.
- Your own `src/web/features/layout/two-shells.test.tsx`: the links "Portal" and "Back to app" are now found twice, so
  ask for them inside the `aside` and the `header`; the first shell now has a navigation "Main navigation" (the bottom
  menu), so the test that there is none looks for any navigation inside the `header`.
- An own e2e test that opens the menu button at a phone width uses a window of 667 x 375 or `mainMenu(page)`. An own unit
  test that looks for a menu link or "More" without its menu can find two, and one that tells the shells apart by the
  absence of "Main navigation" or "Main menu" breaks: look inside the `header` or the `aside`.
- Something of your own that is fixed at the bottom adds `var(--bottom-menu-room)`.
- The bundle grows by about 1 kB per screen behind the shell (the start bundle by 0.2 kB); the budget in
  `src/web/bundle-budget.ts` is your own.
