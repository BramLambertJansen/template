# Avatar, Image and StatTile

Three basic display components from [the spec](template/specs/ui-weergave-basis.md), with working examples on
`/design-system?vak=gegevens`. Import components and types from the app barrel `src/web/ui/index.ts`. The components
have no fixed text of their own: name, alt, fallback text, label and link come as a prop from the copy of the app.

## Avatar

`<Avatar name="Anna de Vries" src={profiel.foto} />` shows the photo, or the initials when there is no (or an empty)
`src`.
After a load error it shows the initials; a different `src` tries again, the same `src` does not
(`src/core/web/ui/avatar.tsx:38`). Only the last failed `src` is remembered: if `src` goes from A (failed) to a
working B and back to A, A does not try again; if B fails too, it does. Image works the same way
(`src/core/web/ui/image.tsx:32`). `size` is `sm`, `md` (default) or `lg`. The initials come from `initials()`
(`src/core/web/ui/avatar.tsx:7`), the same function as the profile button of Topbar.

Use `decorative` when the name is already next to the avatar as text: the avatar then has no accessible name.
Without `decorative` an empty name is a programming error and fails with an assertion (`src/core/web/ui/avatar.tsx:39`).

## Image

`<Image src alt unavailableText ratio />` is a standalone image with a fixed aspect ratio: `video` (default, 16:9),
`square` or `portrait` (3:4). It loads lazily and fills the width of its container. On a load error or an empty `src`
it shows `unavailableText` in the same area, so the page does not jump.

Use `decorative` with `alt=""` for ornamental images; the fallback is then hidden from screen readers. An empty alt
without `decorative`, or `decorative` with a non-empty alt, fails with an assertion (`src/core/web/ui/image.tsx:29`).
That is only a runtime check. Gallery stays a separate component with its own behaviour (preview, any alt).

## StatTile

`<StatTile label value description trend link />` is a KPI tile for a dashboard. `value` is a string: format the
value with `format.number` or `format.cents` from `src/core/web/lib/format.ts`. `trend` has a `direction`
(`up`, `down` or `flat`) and a `label`; the direction is in icon and text, in one neutral colour, because rising is not
always good. `link` (`href`, `label`) is a router link at the bottom of the tile (`src/core/web/ui/stat-tile.tsx:58`).

Empty texts fail with an assertion (`src/core/web/ui/stat-tile.tsx:35`). There is no loading state: loading, empty and
error stay in `AsyncView` around the grid. The grid is layout in the feature, for example
`grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4`.

## Acceptance criteria and tests

| AC | Test |
|---|---|
| AC-1 to AC-5 Avatar, initials and Topbar | `src/core/web/ui/avatar.test.tsx`; existing `topbar-initials.test.ts`, `app-shell.test.tsx` and `e2e/shell.spec.ts` |
| AC-6 to AC-10 Image and unchanged Gallery | `src/core/web/ui/image.test.tsx`; existing `gallery.test.tsx` and `e2e/ui-data-display.spec.ts` |
| AC-11 to AC-15 StatTile | `src/core/web/ui/stat-tile.test.tsx` |
| AC-16 barrel, index and facts | `pnpm check:catalogus`, `test/scripts/feiten-weergave-basis.test.ts` and `e2e/ui-weergave-basis.spec.ts` |
| AC-17 examples and Toon buttons | `e2e/ui-weergave-basis.spec.ts`; existing `e2e/design-system-coverage.spec.ts` |
| AC-18 375/1280 px, axe, fallbacks and grid | `e2e/ui-weergave-basis.spec.ts` |
