---
status: approved
namespace: ui-weergave-basis
template: mini
scope: functionele-ui
---

# Avatar, Image and StatTile

## Goal

Give every new app three basic display components in the kit: an Avatar (photo or initials), a standalone Image with a fixed
aspect ratio and an error fallback, and a StatTile (KPI tile) for dashboards, with examples on `/design-system`.

## Roles and who sees what

No new roles or rights. The components know no accounts or session; the app passes name, source, text and link as
props. The examples are on the existing route `/design-system` behind the existing guard `design-system:read`, with
only local example data (R-WEB-08).

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|

n/a — exclusively UI components in the kit; no route, API, contract, permission or error code.

## Copy the shape of

- `src/core/web/ui/gallery.tsx` — the image error via state with the failed `src` (a new `src` tries again, no
  retry loop), `loading="lazy"`, `object-cover`, `rounded-lg` and the fallback `<p role="status">` with supplied text.
- `src/core/web/ui/topbar.tsx` — the initials function `initials()` and the round shape with `bg-secondary`/`text-secondary-foreground`.
- `src/core/web/ui/status-badge.tsx` — one CVA recipe with finite string variants and `cn()` for `className`.
- `src/core/web/ui/breadcrumbs.tsx` — an internal link via `NavLink` with `aria-current={undefined}` and a lucide icon with `aria-hidden`.
- `src/core/web/ui/description-list.tsx` — `assert()` on invalid input instead of silently rendering empty.
- `src/web/features/design-system/data-display-examples.tsx` — catalogue examples in a `Section` with `id`, `description` and `framed`.

## Acceptance criteria

Edge cases are criteria too. All components come from the app barrel `src/web/ui/index.ts`.

**Avatar**

- **ui-weergave-basis/AC-1** — Given `<Avatar name="Anna de Vries" />` without `src`, then there is one element with
  `role="img"` and accessible name "Anna de Vries", with visible text "AV" that is itself `aria-hidden="true"`; there is
  no `<img>` in the DOM. An empty `src` (`""`) behaves the same as no `src`. Test: `src/core/web/ui/avatar.test.tsx`
- **ui-weergave-basis/AC-2** — Given `src="/a.svg"` and `name="Anna de Vries"`, then an `<img>` renders with
  `src="/a.svg"` and `alt="Anna de Vries"`, without initials in the DOM. After an `error` event on the `<img>` the
  `<img>` disappears and the initials fallback from AC-1 appears; after a rerender with `src="/b.svg"` there is again an `<img>` with
  the new source. After an `error` no new `<img>` renders as long as `src` stays the same (a rerender with the same `src`
  shows the initials; no retry loop). Test: `src/core/web/ui/avatar.test.tsx`
- **ui-weergave-basis/AC-3** — Given `decorative`, then the Avatar has no accessible name: with an image
  `alt=""`, without an image or after an error the root has `aria-hidden="true"` and no `role="img"`. Test: `src/core/web/ui/avatar.test.tsx`
- **ui-weergave-basis/AC-4** — `size` is `sm`, `md` (default) or `lg` and gives `size-6`, `size-9` and
  `size-12` respectively; every size is round (`rounded-full`). Initials follow `initials()`: "  ada   van   dijk " gives "AD",
  "Élodie" gives "É". An empty name `""` and a name of only spaces `"   "` both fail with an
  assertion without `decorative`; with `decorative` they both show "?". Test: `src/core/web/ui/avatar.test.tsx`
- **ui-weergave-basis/AC-5** — `initials()` lives in `src/core/web/ui/avatar.tsx` and `topbar.tsx` re-exports it:
  the existing `src/core/web/ui/topbar-initials.test.ts` stays unchanged and green, and the profile button of Topbar renders
  the same DOM as before this change (existing `app-shell.test.tsx` and `e2e/shell.spec.ts` unchanged and green). Test: `src/core/web/ui/avatar.test.tsx`

**Image**

- **ui-weergave-basis/AC-6** — Given `<Image src="/a.svg" alt="Groene bergen" unavailableText="Afbeelding niet beschikbaar." />`,
  then one `<img>` renders with `alt="Groene bergen"`, `loading="lazy"`, `w-full`, `object-cover` and `aspect-video`
  (default ratio). Test: `src/core/web/ui/image.test.tsx`
- **ui-weergave-basis/AC-7** — `ratio="square"` gives `aspect-square`, `ratio="video"` `aspect-video` and
  `ratio="portrait"` `aspect-3/4`; the fallback gets the same aspect class as the `<img>`, so that the space does not
  jump on an error. Test: `src/core/web/ui/image.test.tsx`
- **ui-weergave-basis/AC-8** — After an `error` event Image shows `<p role="status">` with the text "Afbeelding niet beschikbaar."
  (the supplied `unavailableText`) and no `<img>`; a rerender with another `src` shows an `<img>` again. An empty
  `src` shows the fallback directly without an `<img>`. Test: `src/core/web/ui/image.test.tsx`
- **ui-weergave-basis/AC-9** — An empty or spaces-only `alt` without `decorative` fails with an assertion; `decorative`
  with a non-empty `alt` fails too. With `decorative` and `alt=""` `<img alt="">` renders; the fallback then has
  `aria-hidden="true"` and no `role="status"`. This check is runtime only (assertion); the type does not enforce it,
  because `''` is just a `string`. Test: `src/core/web/ui/image.test.tsx`
- **ui-weergave-basis/AC-10** — `src/core/web/ui/gallery.tsx` and `src/core/web/ui/gallery.test.tsx` stay unchanged;
  Gallery behaves as before (existing Gallery tests and `e2e/ui-data-display.spec.ts` unchanged and green). Test: `src/core/web/ui/image.test.tsx`

**StatTile**

- **ui-weergave-basis/AC-11** — Given `<StatTile label="Actieve accounts" value="1.234" />`, then there is a `role="group"`
  with accessible name "Actieve accounts" (via `aria-labelledby` to the visible label), containing the visible
  text "Actieve accounts" before "1.234" in DOM order; without `description`, `trend` or `link` no empty
  element renders for them. Test: `src/core/web/ui/stat-tile.test.tsx`
- **ui-weergave-basis/AC-12** — With `trend={{ direction: 'up', label: '12% meer dan vorige maand' }}` the text
  "12% meer dan vorige maand" is visible with an icon with `aria-hidden="true"`: `up` an arrow up, `down` an arrow
  down, `flat` a horizontal dash (three different icons). The trend text has the same color class for all three directions
  (`text-muted-foreground`); so the direction is never conveyed by color alone. Test: `src/core/web/ui/stat-tile.test.tsx`
- **ui-weergave-basis/AC-13** — With `description="Taken zonder eigenaar tellen niet mee."` that text is visible after the value. Test: `src/core/web/ui/stat-tile.test.tsx`
- **ui-weergave-basis/AC-14** — With `link={{ href: '/admin/accounts', label: 'Bekijk accounts' }}` there is exactly one link
  with name "Bekijk accounts" and `href="/admin/accounts"`, without `aria-current`; an ordinary click navigates via the router
  (NavLink), and the tile itself is not a link or button. The link has the classes `text-card-foreground`, `underline`,
  `underline-offset-4`, `hover:bg-transparent`, `hover:text-card-foreground`, `aria-[current=page]:bg-transparent` and
  `aria-[current=page]:text-card-foreground`, and after `cn()` not a single class with `sidebar` remains, not even with a
  variant prefix (`hover:`, `aria-[current=page]:`), also when the current route is `/admin/accounts`. Test: `src/core/web/ui/stat-tile.test.tsx`
- **ui-weergave-basis/AC-15** — An empty or spaces-only `label`, `value`, `trend.label` or `link.label`, or an empty or
  spaces-only `link.href`, fails with an assertion. A value of 40 characters without a space breaks within the tile (`break-words`,
  `min-w-0` on the value). That the tile gives no horizontal overflow at 375 px is tested by the e2e (AC-18). Test: `src/core/web/ui/stat-tile.test.tsx`

**Catalogue and quality**

- **ui-weergave-basis/AC-16** — `Avatar`, `Image` and `StatTile` with the types `AvatarProps`, `ImageProps`, `StatTileProps`,
  `StatTileTrend` and `StatTileLink` are in `src/web/ui/index.ts`;
  `node scripts/kit/feiten.mjs componenten` shows them as public, with `size=lg|md|sm` for Avatar and `ratio=portrait|square|video`
  for Image; `pnpm check:catalogus` is green without exception. Test: `test/scripts/feiten-weergave-basis.test.ts`
- **ui-weergave-basis/AC-17** — On `/design-system?vak=gegevens` there are the sections "Avatar", "Image" and "StatTile" with the
  examples from "Reuse and UX"; the button "Toon Avatar", "Toon Image" and "Toon StatTile" in the Componentenindex opens
  that tab and puts the focus on the section (existing `e2e/design-system-coverage.spec.ts` unchanged and green). Test: `e2e/ui-weergave-basis.spec.ts`
- **ui-weergave-basis/AC-18** — The new e2e at 375 and 1280 px: no page overflow on the tab Gegevens tonen,
  `scanAxe(page)` without findings in light and dark, within `#example-image` (first scrolled into view with
  `scrollIntoViewIfNeeded()`, because Image loads lazily, as in the Gallery example) the error example of Image shows
  "Afbeelding niet beschikbaar.", within `#example-avatar` the error example of Avatar shows "BJ" (text checks only
  within the own section: the Gallery example on the same tab also uses `/gallery-missing.svg`), within
  `#example-stat-tile` tile 2 shows the value `€\u00a012.345,67` (non-breaking space), no tile gives horizontal overflow
  at 375 px, and the grid shows four tiles in one column at 375 px and four columns at 1280 px. Test: `e2e/ui-weergave-basis.spec.ts`

## Reuse and UX

- Existing components: `NavLink` (link in StatTile), `Section`, `Stack`, `Inline`, `Text` (examples),
  `cn()` and `class-variance-authority` (recipes), lucide icons `ArrowUp`, `ArrowDown` and `Minus` (already a dependency),
  `assert()` from `#core/shared/assert.ts`. No new tokens or dependency. Colors only existing pairs:
  Avatar initials `bg-secondary`/`text-secondary-foreground` (as Topbar), Image fallback `bg-muted`/`text-muted-foreground`
  (as Gallery), StatTile `bg-card`/`text-card-foreground` with a border and `shadow-sm` (as Card), label and trend
  `text-muted-foreground` (pair muted-foreground on card), link `text-card-foreground` (pair card-foreground on card).
  The link overrides the sidebar colors of NavLink (see StatTile below); no new color pair arises.
- Reusing Gallery: not without a behavior change. Gallery accepts any `alt` (also spaces) and has an enlarged
  mode with `object-contain`; if we let GalleryImage lean on Image, the assertion on `alt` changes the behavior. Therefore
  `gallery.tsx` stays unchanged and Image takes over the pattern (AC-10). Reusing Topbar: only `initials()` moves;
  the profile button keeps its own markup (AC-5).
- API (props):
  - `Avatar`: `name: string`, `src?: string`, `size?: 'sm' | 'md' | 'lg'`, `decorative?: boolean`, `className?: string`.
    Image `object-cover`, no `loading` attribute (default eager: avatars are often above the fold).
    Initials text: `sm` `text-xs`, `md` `text-sm`, `lg` `text-base`, `font-semibold`.
  - `Image`: `src: string`, `unavailableText: string`, `ratio?: 'square' | 'video' | 'portrait'` (default `video`),
    `className?: string`, `alt: string`, `decorative?: boolean`. Without `decorative` `alt` must not be empty, with
    `decorative` `alt` must be `''`; both only via `assert()` (AC-9), no type union. Always `rounded-lg`.
  - `StatTile`: `label: string`, `value: string` (the app formats the value with `format.number` or `format.cents`),
    `description?: string`, `trend?: { direction: 'up' | 'down' | 'flat'; label: string }`,
    `link?: { href: string; label: string }`. No own grid component: the grid is layout in the feature
    (`grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4`).
    Shape: root `flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-6 text-card-foreground shadow-sm`. Label
    `text-sm font-medium text-muted-foreground`; value `text-2xl font-semibold min-w-0 break-words`; description and
    trend `text-sm text-muted-foreground`, trend as `flex items-center gap-1` with icon `size-4`. Link as the last
    element: NavLink with `className="self-start px-0 text-card-foreground underline underline-offset-4 hover:bg-transparent hover:text-card-foreground aria-[current=page]:bg-transparent aria-[current=page]:text-card-foreground"`
    and `aria-current={undefined}` (as Breadcrumbs, but with the card pair); `nav-link.tsx` sets sidebar colors for
    both `hover:` and `aria-[current=page]:`, so each variant gets its own override; on hover text color, underline
    and background stay the same, only the cursor changes (default for a link). `cn()` (tailwind-merge) lets these classes
    win over the sidebar classes of NavLink.
- States per screen: Avatar — image, initials (no `src`), error (initials), new `src` after an error. Image — loaded
  (browser), error/empty `src` (fallback with text), decorative. StatTile — basic, with trend (three directions), with
  description, with link, long value. Loading, empty and error of data stay in `AsyncView` outside the components; there is
  no own loading state (no skeleton).
- All visible text verbatim. The components have no own fixed text; everything comes as a prop. No change in
  `src/core/web/copy/ui.ts`. Texts of the catalogue examples (tab Gegevens tonen):
  - Section "Avatar", description "Profielfoto of initialen, in drie maten." Examples: "Anna de Vries" in `sm`, `md` and
    `lg` without an image (initials "AV"); "Élodie" (initials "É"); "Anna de Vries" with image `/gallery-architecture.svg`;
    "Bert Jansen" with the missing image `/gallery-missing.svg` (fallback "BJ"); a decorative Avatar of
    "Anna de Vries" in an `Inline` next to the text "Anna de Vries".
  - Section "Image", description "Losse afbeelding met vaste beeldverhouding." Three images `/gallery-landscape.svg`
    with alt "Groene bergen met een gele zon" and below them the text "Vierkant", "Breed (16:9)" and "Staand (3:4)";
    an error example `/gallery-missing.svg` with alt "Ontbrekend voorbeeld" and `unavailableText` "Afbeelding niet beschikbaar.";
    a decorative `/gallery-architecture.svg` with below it the text "Decoratief (lege alt)".
  - Section "StatTile", description "KPI-tegels voor een dashboard, in een raster." Four tiles:
    1. label "Actieve accounts", value `format.number(1234)` ("1.234"), trend `up` "12% meer dan vorige maand",
       link "Bekijk accounts" to `/admin/accounts`;
    2. label "Omzet deze maand", value `format.cents(cents(1234567))` with `cents()` from `#core/shared/money.ts`
       ("€ 12.345,67", with a non-breaking space U+00A0 after the euro sign; a test compares with `'€\u00a012.345,67'`),
       trend `flat` "Gelijk aan vorige maand";
    3. label "Openstaande taken", value `format.number(8)` ("8"), trend `down` "3 minder dan vorige week", description
       "Taken zonder eigenaar tellen niet mee.";
    4. label "Langste wachtrij", value "Klantenservice-Noordoost-Nederland" (a long value without a space), without trend.
  - Locator texts in `example-targets.ts`: Avatar "Initialen in drie maten, een foto en een mislukte foto.";
    Image "Drie beeldverhoudingen, een ontbrekende en een decoratieve afbeelding."; StatTile "Vier KPI-tegels met trend,
    toelichting en link; versmal het venster voor één kolom."
- Focus order and keyboard: Avatar and Image are not focusable (no `tabIndex`). In StatTile only the link is
  focusable, with the focus ring and the touch target of NavLink (`min-h-control`, 44 px); Tab goes in DOM order through the
  links of the grid. Enter on the link navigates. No own key handling.
- Responsive: no `matchMedia`; sizes via classes. Images are `w-full` within their container and keep the ratio.
  Reduced motion: no animation or transition.

## Also affects

Source (new):

- `src/core/web/ui/avatar.tsx` — `Avatar`, `AvatarProps`, and `initials()` (moved from `topbar.tsx`).
- `src/core/web/ui/image.tsx` — `Image`, `ImageProps`.
- `src/core/web/ui/stat-tile.tsx` — `StatTile`, `StatTileProps`, `StatTileTrend`, `StatTileLink`.

Source (changed):

- `src/core/web/ui/topbar.tsx` — only: the definition of `initials()` replaced by an import plus a re-export from `./avatar.tsx`.
- `src/web/ui/index.ts` — exports of the three components and the types `AvatarProps`, `ImageProps`, `StatTileProps`,
  `StatTileTrend` and `StatTileLink`.
- `src/web/features/design-system/example-targets.ts` — three locators (`example-avatar`, `example-image`,
  `example-stat-tile`, panel `gegevens`) with the texts above.
- `src/web/features/design-system/vak-panels.tsx` — the three sections in the tab Gegevens tonen.
- `src/web/features/design-system/display-basics-examples.tsx` (new) — the three example sections.

Tests (new; each names the AC ids it covers):

- `src/core/web/ui/avatar.test.tsx` (AC-1 to AC-5), `src/core/web/ui/image.test.tsx` (AC-6 to AC-10),
  `src/core/web/ui/stat-tile.test.tsx` (AC-11 to AC-15), `test/scripts/feiten-weergave-basis.test.ts` (AC-16),
  `e2e/ui-weergave-basis.spec.ts` (AC-16 to AC-18).
- Existing tests are not changed or skipped, also not `topbar-initials.test.ts`, `gallery.test.tsx`,
  `component-index.test.tsx` and `e2e/design-system-coverage.spec.ts`. If an existing test still requires a change:
  stop and put it to the owner (R-TEST-02).

User documentation:

- `docs/ui-weergave-basis.md` (new) — use of the three components with `bestand:regel` references, when
  `decorative`, and that the app formats the value of StatTile with `format`; link to this spec.
- `docs/design-system-catalogue.md` — one sentence with a link to `docs/ui-weergave-basis.md`, next to the existing link to
  Data display and navigation.

Checks: `pnpm check:catalogus`, `pnpm ratchet` (with check-docs), lint/typecheck/format, `pnpm test:unit` (web project), `pnpm test:e2e`,
`pnpm ui:check` (375/1280 px, axe), `test/ui/contrast.test.ts` unchanged (only existing color pairs: secondary-foreground
on secondary, muted-foreground on muted and on card, card-foreground on card; the StatTile link deliberately uses no
sidebar pair, AC-14). Data changes: none (heading omitted per the mini template). Not touched:
`check:migrations`, `check:secdef`, `test:db`/policies, `test/security/resources.ts` and permission tests (no table,
route or permission).

## Out of scope

Gallery behavior and `gallery.tsx`; Topbar markup; avatar groups/stacks, a status dot on the avatar, upload or cropping
of a profile photo; `srcset`/responsive sources, zoom or lightbox for Image; charts, sparklines, skeleton or loading state
in StatTile, a separate grid component; new tokens, copy files, dependencies, routes, API or database; roadmap status.

## Data changes (with grants)

n/a — no table or migration; only display components with examples in the catalogue.

## Open questions

- **OV-1 ✅ decided** — Color of the trend in StatTile: the direction does not say whether it is good or bad (more costs is
  desirably falling). Therefore one neutral color for all directions, with icon and text (AC-12); a `tone` prop is a
  later extension if an app asks for it.
- **OV-2 ✅ decided** — Component name `Image`, as in the owner's assignment. If the name clashes during the build with a
  lint rule (global `Image`; the builder checks that with `pnpm lint`), the build stops and proposes another name to the owner; no lint exception.
