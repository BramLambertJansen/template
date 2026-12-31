---
kind: changed
---

- The default look is new, light and dark. Changed value groups: the colors (ink greys, an ink `--primary`, an indigo
  accent and ring, from new `--p-ink-*` and `--p-indigo-*` primitives); `--radius` 0.5rem to 1.25rem, with every
  component radius computed from it (buttons, badges and tabs are pills; `--radius: 0rem` squares everything); the
  typeface Figtree, served by the app (`src/core/web/styles/fonts`, SIL OFL), before the system stack; `--type-2xl` 2rem
  and letter spacing on large titles; `--density-control` 2.75rem to 3rem (controls are 48 px); `--motion-ease-out`.
- Component values: a highlight and shadow on the `primary` button only; fields on the card color; cards, dialogs,
  toasts and notices without a border (high contrast mode draws one); softer, larger shadows; tables with 4.5rem rows
  (new `--table-row-height`); the selected tab is a filled pill; soft status colors for badges and notices.
- Recipes: disabled and busy buttons have one flat look instead of lowered opacity; list, accordion, table, tile, framed
  section, empty state and the other boxes share the card's surface, and have a border and no shadow inside a card or a
  dialog; menus and the Combobox popup, dialog padding and backdrop, field labels and titles changed.
- `--success` and `--warning` are slightly darker in light, so that they stay readable on the grey page.
- `/design-system` shows with each component what it is for, and its search finds words of that line.
- `TableCell` has `wrap` for a cell with a sentence. Screens without a menu use the page color behind their card.
- With large text on a phone, long words in headings and button labels break, and the top bar wraps to a second line.

### When updating

- An app with its own `--card-shadow: none` or `--toast-shadow: none` now also loses the edge of those boxes: set
  `--card-border-width` or `--toast-border-width` (and `--dialog-border-width` next to `--dialog-shadow: none`).
- A middle-dark `--primary` cannot carry the default highlight: set `--button-background-image: none`.
- An app with its own `--radius` now gets pill buttons, badges and tabs, and cards at 1.4 times that radius. Way back:
  `--button-radius`, `--badge-radius` and `--tabs-radius: calc(var(--radius) - 2px)`, and `--card-radius: var(--radius)`.
- An app with its own `--background` no longer gets fields in that color: set `--control-bg: var(--background)`.
- An app with its own `--destructive`, `--success` or `--warning` just above 4.5:1 can now fail the contrast test: that
  text sits on a 9 to 10 % tint (`--destructive` is not mixed darker there). Pick a darker color in light, a lighter one
  in dark.
- Values an app sets itself keep winning. Names are not removed.
