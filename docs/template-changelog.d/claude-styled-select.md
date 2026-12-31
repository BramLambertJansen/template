---
kind: changed
---

- The open list of a `Select` has the look of the app, also on a phone, where the browser has the customizable select;
  elsewhere the closed field stays and the browser draws its own list (spec `docs/template/specs/field-as-one.md`).
  A long chosen text is cut off before the arrow. `SelectOption` has `disabled`.
- What belongs to one field stands inside it, as an icon with a name: the eye of `PasswordInput`, the calendar of
  `DateInput`, and in `Combobox` a cross that empties the choice and an arrow that opens the list. New core text
  `showList`.
- The lists of `Select`, `Combobox` and `DropdownMenu` share one active row, visible in high contrast mode; `Select` and
  `Combobox` mark the chosen row with a check mark.
- In `ListToolbar` every filter and the sort field have one fixed width from `md`, so the bar stands still.

### When updating

- A full language set of the app needs `showList`.
- `disabled` on an option of a filter that is not searchable now works.
- A width or margin goes around `PasswordInput`, `DateInput` and `Combobox`, not on `className`. Padding on `className`
  takes away the room for the button: leave it out.
- A `Select` in a row that shrinks to its content is as wide as its chosen text: give it a width.
- An app test that looks for the visible text of the clear button looks for its name.
- To keep the browser's own list, add `select { appearance: none; }` to `src/web/styles/theme.css`. The buttons beside
  the field do not come back; an app that wants them makes its own component in `src/web/ui`.
