---
kind: changed
---

- While a list loads, gray rows in its own shape show instead of the word "Loading…" (spec
  `docs/template/specs/loading-and-messages.md`). New component `Skeleton` and new option `skeleton` of `AsyncView`; the
  account list, the file list and a page of `pnpm new:resource` use a table shape.
- A message slides in and out and fades, and a success message has a line that shows how long it still stays.
- The skill `design` says that a list, table or card that loads shows its own shape.

### When updating

- Every `AsyncView` shows gray lines after 300 ms; the word "Loading…" is there only for a screen reader. Give a list,
  table or card its own shape with `skeleton`.
- An app test that waits for the visible word keeps working, but one that asks for it within 300 ms in a browser must
  wait.
- Messages slide and fade; a browser test that allows motion waits until a message is in place before it measures it.
- An error message stays until it is closed, with one exception: a fourth error pushes out the oldest. A success no
  longer pushes out an error, so four messages can show.
- After closing a message with the keyboard the focus goes back to where it was; after a click or a tap nothing changes.
- The catalogue page is 2.3 kB larger. `src/web/bundle-budget.ts` belongs to the app: when
  `test/ui/bundle-budget.test.ts` turns red on `/design-system`, set `catalogus` to 320 there, as the template did. What
  every screen loads grows by 1 kB; an app with more lists of its own can go over `entry`, and raises that too.
- New tokens `--toast-line-height`, `--toast-line-color`, `--toast-enter-duration`, `--skeleton-color`,
  `--skeleton-radius`, `--skeleton-delay` and `--skeleton-duration`. Look at the gray rows in your own colors, and set
  `--skeleton-color` when they are too faint.
