---
kind: added
---

- Four values make more of the look adjustable, with defaults that change nothing on screen (spec
  `docs/template/specs/app-thema.md`, part D): `--button-background-image` (the `primary` button at rest),
  `--dialog-border-width` (the modal dialog), `--toast-border-width` (both toasts) and `--font-family-heading` (`h1` to
  `h4`).
- Button, dialog, card and shell may now have ten component tokens each; the other components stay at six.

### When updating

- An app that already declares `--button-background-image`, `--dialog-border-width`, `--toast-border-width` or
  `--font-family-heading` itself sees it take effect.
- An app can set them in `src/web/styles/theme.css`, for the whole app or per theme: the three component values on
  `:root, [data-app-theme]`, `--font-family-heading` on `:root` with the font files served by the app. The button image
  is `none` or a `linear-gradient` whose colors, and the steps between them, keep 4.5:1 against `--primary-foreground`.
