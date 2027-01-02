---
kind: changed
---

- The two sample themes `strak` and `zacht` are replaced by one, `podium` ("Podium"): poster letters, one field of
  wine red, flat blocks without shadow and two fonts of its own (Sofia Sans, and Sofia Sans Extra Condensed for h1 to
  h4; SIL OFL, fetched only when the theme is used).
- The trial screen (`/design-system/example`) has a picker at its end that sets the theme of the whole app in this
  browser (spec `docs/template/specs/trial-screen.md`).
- Every element with `data-app-theme` takes the font and text color of its theme. The default look record gains that
  rule.

### When updating

- Your app keeps its own `theme.css`, `themes.ts`, fonts and texts; the trial screen offers the themes of your app, and
  has no picker without themes.
- Plain text in a `ThemeScope` now takes the font and text color of the theme of the scope. The scope paints no
  background: give the part one where the theme needs it.
