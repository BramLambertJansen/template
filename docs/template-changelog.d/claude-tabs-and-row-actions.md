---
kind: changed
---

- `Tabs` are words on a line, with a thick line under the chosen one that slides along, instead of a filled pill, also
  where an earlier line of this release says pill (spec `docs/template/specs/tabs-and-row-actions.md`). New tokens
  `--tabs-indicator-color` and `--tabs-row-width`.
- `Accordion` is one whole: headings from edge to edge of the box, a chevron that turns, no button shape.
- New component `RowActions`: the actions of a table row as icons with a tip, the rest behind three dots. The account
  list shows the dots, the file list a download icon and the dots. New core text `rowActions`.
- The skill `design` says when to use a tab, a pill, a button or a link, and where actions in a table row and the
  controls of a field go.

### When updating

- An app that set `--tabs-indicator-width` gets that value as the thickness of the sliding line: remove `0px`.
  `--tabs-radius` now rounds only the focus ring.
- No token brings the pills back: an app that wants them makes its own component in `src/web/ui`.
- The class `border-tabs-indicator` is gone.
- A full language set of the app needs the core text `rowActions`.
- An app test that looks for the visible text of a menu button in the account list looks for its name.
- For the row buttons of its own tables an app can use `RowActions`.
