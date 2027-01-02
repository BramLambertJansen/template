---
status: approved # proposed | approved | withdrawn — the architect or the main session sets the status in the proposal, the owner's merge is the decision (ADR 0046); built follows from the AC coverage (ADR 0104)
namespace: app-thema
---

# App theme: component tokens and multiple themes per app

First of three specs for the setup "Designsystem → Appstyling" (decisions of the owner, 2026-11-15): the design system sets the
base style through variables, an app layer adjusts them. The other two: [schillen](schillen.md) (two shells and own layouts) and
[style-book](style-book.md) (own components and style). Follow-up to the specs [semantische-tokens](semantische-tokens.md) and
[klassenrail](klassenrail.md), both built.

Current state: an app only adjusts semantic tokens in `src/web/styles/theme.css` (R-UI-01). That changes color, radius and
font for everything at once; styling one component differently (a squarer button, a card without a shadow) is only possible with a
new variant. And the kit itself still contains sizes outside tokens (for example `md:grid-cols-[16rem_1fr]` in
`src/core/web/ui/app-shell.tsx`), which an app therefore cannot adjust.

Changes R-UI-01 (the component layer also becomes an app layer): the build PR adjusts the rule; this is UI work, not a decision PR, unless
the reviewer marks it as critical.

Build in parts, each its own PR:

| Part | Content | ACs |
|---|---|---|
| **A — component tokens** | tokens per recipe in `src/core/web/styles/components.css`, recipes converted to them, limit of six per component, contrast test through the tokens, findable in the facts and on `/design-system`, baseline measurement | AC-1 to AC-7, AC-5b, AC-18, AC-19 |
| **B — rail on the kit** | profile `kit` of the lint rule `klassen` in `eslint.config.js` for `src/core/web/ui` and `src/web/ui` | AC-8 to AC-10 |
| **C — themes** | theme registry, `[data-app-theme]`, `ThemeScope`, contrast per theme, theme picker on `/design-system` | AC-11 to AC-17 |
| **D — adjustable look** (piece 6, ultra) | more values, limit ten for some components, source record of the default look, override example | AC-20 to AC-31 |
| **E — easy to adjust** (piece 17, ultra) | press, top menu surface, bar and number of menu items adjustable; color, rounding and space live in the catalogue | AC-32 to AC-64 |

## Goal

An app gives every base component and every part of the app its own look by only setting variables, in one or
more themes, without changing the kit and without ad hoc styling in screens.

## Roles and who sees what

No difference per role in production: a theme is style, not authorization, and may never hide or show anything. The theme picker
and the token overview are on `/design-system` behind `guard('design-system:read')` (R-WEB-08).

## Data changes (with grants)

n/a — no table and no migration; only tokens in CSS and components in `src/core/web` (see "Reuse and UX").

## Routes and error codes

n/a — no API route, permission or error code; the theme picker is on the existing page `/design-system` (see "Roles and who sees what").

## Integration

n/a — no external service.

## Reuse and UX

**Part A — component tokens**

- **Nothing is lost** (owner requirement): every token that exists now (`node scripts/kit/facts.mjs tokens`) keeps its
  name and default value, and what an app sets in `src/web/styles/theme.css` now works the same after the build. The existing
  base tokens in `components.css` (`--control-h`, `--focus-ring-width`, `--focus-ring-offset`, `--layer-*`, `--qr-*`) stay
  as they are.
- Every component in the first set takes shape and color from component tokens `--<component>-<eigenschap>` in
  `src/core/web/styles/components.css`. Every token has a default there: a reference to a semantic token or another
  component token, or a literal value if no semantic token exists for it (shadow, border width `1px`,
  `text-transform: none`, the current maximum width of the dialog). The look without an app theme does not change.
- **Component names**: a fixed list in `test/ui/component-tokens.test.ts`: `button`, `control`, `card`, `dialog`, `table`,
  `badge`, `tabs`, `notice`, `toast`, `shell` (spec [schillen](schillen.md)), `meter` (part E), `skeleton` (four tokens, spec [loading-and-messages](loading-and-messages.md)), plus the existing base groups `focus-ring`,
  `layer` and `qr`, which fall outside the limit of six. `--control-h` counts toward `control`.
- **Source file per component** (which the source test of AC-4 reads): `src/core/web/ui/button-recipe.ts`, `input.tsx` (and the
  other input fields), `card.tsx`, `dialog.tsx`, `table.tsx`, `status-badge.tsx`, `tabs.tsx`, `notice.tsx`, `toast.tsx`.
- **Derived tokens are computed within a partial theme** (owner, 2026-11-24): a custom property with `var()` is computed
  on the element where it is set and is then inherited as a fixed value. That is why the defaults in `components.css` are on
  `:root, [data-app-theme]`, and an app puts its component overrides in `theme.css` on the same selector. That way
  `--control-bg: var(--card)` inside a `ThemeScope` computes with the `--card` of that theme, and the same holds for
  `--control-h: max(var(--density-control), 2.75rem)`.
- An app overrides component tokens in `src/web/styles/theme.css`, in the block `:root, [data-app-theme]` or in a
  theme block (part C) that comes after that block (equal specificity). Primitive tokens (`--p-*`) stay forbidden as a target;
  as a value they are allowed.
- **Classes for the tokens**: where Tailwind has a `@theme` namespace, the token gets a class through `@theme inline`
  (`--radius-button` → `rounded-button`, `--shadow-card` → `shadow-card`, `--font-weight-button`, `--spacing-button-x`,
  `--container-dialog`). For border width and letter case no namespace exists; for those core defines its own classes
  with `@utility` in `src/core/web/styles/` (such as `border-button`, `border-control`, `case-button`) (owner,
  2026-11-24). No new `[…]` or `(…)` value in the kit; existing ones are in the baseline of part B until they are gone.
- **At most ten tokens for `button`, `dialog`, `card` and `shell`, six for every other component** (test; six for all
  until part D). If the need does not fit, it is a variant (skill `new-component`).
- **Shared tokens for input**: `Input`, `Select`, `Textarea`, `Combobox`, `DateInput` and `PasswordInput` share one set
  `--control-*` (next to the existing `--control-h`), so that fields stay alike.
- **First set** (OV-1): `button` (radius, font-weight, padding-x, border-width, shadow, text-transform), `control` (h,
  radius, border-width, bg, fg, padding-x), `card` (radius, shadow, border-width, padding-y), `dialog` (radius, shadow,
  max-width), `table` (header-bg, header-fg, row-border, cell-padding-y), `badge` (radius, font-weight), `tabs`
  (indicator-width, radius; since spec [tabs-and-row-actions](tabs-and-row-actions.md) also indicator-color, row-width), `notice` (radius, border-width), `toast` (radius, shadow; with the border width of part D and, since spec [loading-and-messages](loading-and-messages.md), line-height, line-color and enter-duration it has six). `--card-padding-y` replaces the
  current `py-6` in `card.tsx` with the same value. The shell gets its tokens in the spec schillen.
- **What a component token can never do**: a control lower than 44 px (the existing `max()` in `--control-h` stays), a
  focus ring narrower than 2 px, or a color pair below the contrast of R-UI-06. For the focus ring there will be an input token
  as for the height: an app sets `--density-focus-ring`, and `--focus-ring-width: max(var(--density-focus-ring), 2px)`
  (default `2px`, so equal to now). Whoever sets `--focus-ring-width` directly now keeps that working (the token stays),
  but the contrast test fails if the value drops below 2 px. A color token of a component only exists
  as a pair (`--<component>-bg` with `--<component>-fg`); the contrast test computes every pair.
- **Findable**: `node scripts/kit/facts.mjs tokens` shows per token the layer, the component and the default; the Tokens tab
  on `/design-system` gets a section "Componenttokens" with the same list and the computed value. The JSON form gets those
  fields added; existing fields (`licht`, `donker`, `bron`) stay, and `test/ui/component-tokens-catalog.test.ts` and `test/scripts/facts-tokens.test.ts` change along.
- **Baseline measurement**: before part A, the builder records from `main`: (1) every token declaration from
  `src/core/web/styles/primitives.css`, `semantic.css` and `components.css` with its resolved value (light and dark), in
  `test/ui/fixtures/tokens-for-app-theme.json`; (2) the computed style of every component in the first set, in
  `e2e/fixtures/app-theme-baseline.json` (new) (375 and 1280 px, light and dark, without an app theme and with the style variant from
  AC-18). AC-1, AC-18 and AC-19 compare against it.
- **Style variants in e2e**: a test that needs other token values (AC-2, AC-5b, AC-18) does not put them in
  `theme.css` but loads a fixture file from `e2e/fixtures/app-thema/` as an extra stylesheet of the same origin: it
  serves it with `page.route` and adds it with `page.addStyleTag({ url })`. No inline style, so the CSP
  (`style-src 'self'`) keeps applying; the baseline measurement on `main` uses the same method.

**Part B — rail on the kit**

- A separate lint rule `rails/klassen-kit` (the existing rule `klassen` is one `no-restricted-syntax` with one fixed message
  and stays unchanged) for `src/core/web/ui` and `src/web/ui`. It reads class strings in `className`, `cn(…)` and
  CVA recipes. Forbidden: arbitrary values (`w-[…]`, `grid-cols-[…]`, also with a `var()` in them, and the form `border-(--x)`),
  hex and `oklch` colors, `style` with a fixed value, `!` and `dark:`. Allowed: every token class from `@theme` and
  `@utility`, layout classes, and arbitrary variants (`[&_svg]:size-4`, `data-[active=true]:`, `aria-[invalid=true]:`).
- A size that is arbitrary now becomes a token and a class through `@theme` (for example `--shell-sidebar-width` →
  `grid-cols-shell`). Existing violations are at zero after the build; if that does not work for a file in this PR, it goes
  in the ratchet baseline with a roadmap line (R-CI-02), never in an exception list in the rule itself.
  `src/core/web/ui/app-shell.tsx` belongs to the spec schillen (part A): if that is built later than part B,
  `md:grid-cols-[16rem_1fr]` stays in the baseline until then.

**Part C — themes**

- **Registry**: `src/web/styles/themes.ts` (new) exports `themes = defineThemes({ … })` (`defineThemes` from
  `src/core/web/lib/theme.ts`). Every key is a theme name (kebab-case); the value has `label` (Dutch, for a
  picker). `defineThemes` is in core and gets the registry as an argument; `src/web/main.tsx` passes it to
  `applyStoredTheme` and `setAppTheme` (R-LAYER-02), so that core does not import the app's registry.
- **One example theme** (owner, 2027-01-02; two others before that): the template ships `podium` ("Podium": a concert
  night in wine red, poster letters, flat blocks without shadow, two fonts of its own), with a block in `theme.css` for light
  and dark. The values are those of the owner's design, with four differences: the light orange is a shade darker, as the design's
  misses 3:1 on the empty part of a bar; the large figure keeps the default size and the text font, the weight of headings is that of a button (700, the design 800), and the menu bars have the color of a
  popover. Every corner follows `--radius`. What the design does outside values stays out: lists as lines, icons
  without a disc, a chosen item that turns round, and the heavy card to the edge of the screen. It proves that two looks
  work in one app: the default and this one. The e2e and the contrast test compute with it. Without a choice `:root`
  applies: the default look stays the same. An app removes or replaces it.
- **CSS**: a theme is a block `[data-app-theme='<naam>'] { … }` in `src/web/styles/theme.css`, with optionally
  `[data-theme='dark'] [data-app-theme='<naam>'], [data-app-theme='<naam>'][data-theme='dark'] { … }` for dark. Light and
  dark (`data-theme`) stay a separate axis: every theme works in both.
- **Applying**: on the whole document with `setAppTheme(naam | null)` (stored in `localStorage` under `app-thema`, next to the
  existing `thema`; an unknown or removed name falls back to no theme), or on a part of the app with the new
  component `ThemeScope` (`<ThemeScope theme="…">`), which only renders a `div` with `data-app-theme` and `display: contents`.
  That way, for example, a second shell gets its own theme.
- **No picker for end users**: the template ships no theme picker for end users. `/design-system` gets a picker that
  shows the examples in a chosen theme (that page only, not stored). The trial screen (`/design-system/example`, admins only)
  gets the same picker at its end, but there it calls `setAppTheme`: the whole app in this browser, menus and sign-in screen
  included, also for whoever signs in there next, until someone picks "Default" there. The line below the picker:
  "For the whole app in this browser, until you choose Default here.", with the name of that option in the language of the app.
- **Text inside a scope**: `[data-app-theme]` sets the font and the text color of its theme (base rule in `index.css`);
  otherwise text without a color or font of its own keeps what `<body>` computed with the theme of the document.
- **Existing components**: `Select` for the picker on `/design-system`, `TokenSwatch`, `Tabs`. New: `ThemeScope` (reason:
  otherwise putting a theme on a subtree is only possible with a raw `div` and a `data-` attribute in a feature).
- **States per screen**: no data, so no loading, empty or error; the picker switches immediately.
- **All visible text verbatim** (`src/core/web/copy/ui.ts`): picker label "Thema"; first option "Standaard"; section heading
  "Componenttokens"; column headings "Token" / "Component" / "Standaard" / "Waarde".
- **Focus order and keyboard**: the picker is an ordinary `Select` before the tabs; a theme switch does not move the focus.

**Part D — adjustable look** (piece 6 of the [design track](../../plans/backlog/design-track.md); route **ultra**: core and
a new check; the owner lands it). The build changes nothing visible; piece 7 fills in new values.

A value is added only when the new design sets something differently from today on an existing component, an app cannot set
it now, and an app or theme would plausibly differ there. That leaves four:

| Component (count, limit) | Property | Today | Value name, default | Why needed |
|---|---|---|---|---|
| `button` (6 → 7, 10) | image on the `primary` variant at rest | none | `--button-background-image`: a highlight gradient since piece 7 (`none` at first) | the design puts a highlight on the ink surface; a flat theme wants it off |
| `dialog` (3 → 4, 10) | border width of the `modal` variant | 1px, fixed | `--dialog-border-width: 0px` since piece 7 (`1px` at first) | the design has no border; a theme without shadow needs one |
| `toast` (2 → 3, 6) | border width, both tones | 1px, fixed | `--toast-border-width: 0px` since piece 7 (`1px` at first) | as for the dialog |
| headings (semantic, no limit) | typeface of `h1` to `h4` | the surrounding text's | `--font-family-heading: initial` | the design and its themes each pick a heading face |

Unchanged counts: `control` 6 of 6, `card` 4 of 10, `shell` 6 of 10, `table` 4, `badge` 2, `tabs` 2, `notice` 2 of 6. The
plan's "panel" is read as `dialog` and "layout" as `shell`; other bordered boxes get no group of their own. Values for
things no component uses yet (heavy card, chart colors, figure size) and for the menus come with pieces 8, 11 and 14.

- **`--button-background-image`**: class through `@utility`, and `hover:` sets no image, so the flat hover color of today
  still shows (piece 7 may draw its own hover image). It may be `none` or a `linear-gradient` whose color stops are each a
  token, a hex or `oklch` color, or a `color-mix(in oklab, …)` of two of those; the contrast test computes every stop, and
  sixteen steps between two neighbouring stops as a browser blends them (in sRGB when every stop is a hex color, otherwise
  in oklab), against `--primary-foreground` and refuses anything else. Two good stops can have a middle that is too weak,
  or that passes the color of the text.
- **`--font-family-heading`**: in `semantic.css` on `:root`, with `initial`. One base rule in `index.css`,
  `h1, h2, h3, h4 { font-family: var(--font-family-heading); }`: unset, the declaration is invalid and the heading inherits
  as today, also inside `ThemeScope`. That covers `Heading`, `PageTitle`, the titles of `Section` (there is no
  `SectionHeading` component), `CardTitle` and `Dialog`, and an app's own headings. It is a semantic typeface token next to
  `--font-family-sans`, not a component token, hence its name. The app serves its font files (spec semantische-tokens).
- **Piece 7 changes the recipe** (built; it also changed default values by the owner's decision, so AC-1 and AC-18 were
  measured anew and the values in `tokens-for-app-theme.json` rewritten; no token name was removed): `Button` shadow on `primary` only (now on every variant), text size, icon size and gap, press shrink, disabled look, outline as
  inner shadow, focus outline; field label weight and border color on hover; card title size; dialog padding, title size and
  backdrop; header weight, row height, hover and the outer frame of `Table`; padding and soft tints of `StatusBadge` and
  `Notice`; padding and surface of `Toast`; selected tab as a filled pill (since spec tabs-and-row-actions a sliding line); heading letter spacing; the popup of
  `DropdownMenu` and `Combobox`; other bordered boxes (`StatTile`, framed `Section`, `List`, `EmptyState`,
  `EditableSection`, `Accordion`, `Gallery`) follow the card or control values that exist.
- **Override example** (item of the plan: an app starts with a working one). A sample theme already overrides
  component values inside a theme; missing is the whole app. `src/web/styles/theme.css` gets these two comments above the
  sample theme, so that no default is pinned that an update may change; recipe "Adjust" in `docs/design/_style-recipes.md`
  points to them. The sentence has its own comment, so removing the marks of the second leaves a valid rule:

  ```css
  /* Example: one value of one component, for the whole app. Remove the comment marks around the rule below to try it. */
  /*
  :root,
  [data-app-theme] {
    --button-radius: 0.25rem;
  }
  */
  ```

- **Record of the default look**, from the source, without a browser: `test/ui/fixtures/default-look.txt`, derived
  anew by a template-only unit test and compared with `toMatchFileSnapshot`. Every line names its file, so a diff line says
  where the change is. Two parts:
  - per file of `src/core/web/ui` (also in a subfolder; tests left out; files sorted), a line for the file and one per string that holds a class,
    both in source order (so swapped variants and the order that `cn` decides on show). `hover:`, `disabled:`, `placeholder:`, `data-[…]`,
    `dark:`, `md:` and closed parts are all in it. `src/core/web/account` is left out: it holds layout classes only
    (R-UI-04), no component look;
  - `primitives.css`, `semantic.css`, `components.css` and `index.css` of `src/core/web/styles` whole (every token default,
    `@theme`, `@utility` and base rules): without comments, white space collapsed, in source order.
- **What counts as a class** is Tailwind's own answer, not a guess about `className`: every word of every string literal,
  template part and JSX attribute string (TypeScript syntax tree) for which Tailwind with `index.css` generates CSS, plus
  the markers `group` and `peer`. A string that is a variant value of the source index (`components()` in
  `scripts/kit/catalog.mjs`, field `variants`) counts too, so another default (`defaultVariants`) or another fixed choice
  (`variant="ghost"`) shows, although no class changes. A recorded string that is the value of a property carries the name of
  that property, so two swapped variant keys show. Also recorded, each with its name: whatever `cn`, `cva` or a `className` gets by name (a constant, prop, recipe or variant map),
  and a number or boolean as JSX attribute or as default of a prop (`level={2}`, `framed = false`). So classes in constants, variant maps and lookups are seen. A harmless word such as
  `table` in another string is recorded too.
- **Reused**: the in-test Tailwind compile of `test/ui/semantic-tokens-3b.test.ts:19-29` (the public `compile`), comment stripping as `rules()` in `test/ui/token-resolve.ts:27-33`,
  and the string walk of `rails/eslint/classes-kit.mjs:105-119` as the shape to follow (that rule reads only `className`,
  `cn` and `cva`, so it is not the extraction).
- **Record anew** (an intended change): `pnpm exec vitest run test/ui/default-look-template.test.ts -u`. CI passes no `-u`
  and with `CI` set vitest 5.1.2 writes nothing: a difference or a missing file fails. Locally without `-u` a missing file
  is written and passes; the deletion and new content then show in the git diff. The failure message: "The default look
  changes. Name the component and the value in a changelog fragment (docs/template-changelog.d/), then record anew:
  pnpm exec vitest run test/ui/default-look-template.test.ts -u".
- **What the record does not see**: a changed DOM structure, a computed value, a condition that picks a class, two swapped keys that hold lists, a number as value inside a recipe, the merge logic of `cn`, Tailwind itself, the browser, layout classes of the account screens.
  The measured baseline (AC-1, AC-2, AC-18) and the screen check stay for that. A refactor of classes without a visible
  change also asks for a new record.
- **Floors stay**: none of the new values touches height or focus ring (`--control-h`, `--focus-ring-*`), and the contrast
  test covers the image.
- **Update and undo**: `theme.css` and `themes.ts` are the app's (`.kit/starter.json:540`), so an update never changes them; new defaults arrive in
  `components.css` and `semantic.css`, names are never removed (AC-19), and an app's value keeps winning. An app that already
  declares one of the four names itself sees it take effect. Undo in an app: delete the line; of this build: revert the PR
  (no data).

**Part E — easy to adjust** (piece 17 of the design track, owner's yes of 2026-12-31; route **ultra**: core and the check on
the default look; the owner lands it). Only the press of a text button changes in the default look.

*Four fixed things become adjustable*

| Component (count, limit) | Value name, default | Drawn by | An app sets |
|---|---|---|---|
| `button` (7 → 9, 10) | `--button-press-scale: 0.985` (was 0.96), `--button-press-scale-icon: 0.96` | new `@utility press-button` and `press-button-icon` (`scale`) | `1` = no shrinking; `0.96` = the old look |
| `shell` (7 → 8, 10) | `--shell-glass-opacity: 74%` | the existing `@utility glass` | `100%` = not see-through |
| `meter` (new: 2, 6) | `--meter-height: calc(var(--density-space) * 3.5)` (follows the space, as `h-3.5` now), `--meter-background-image`: the gradient that `meter-track` has now | class `h-meter` (`--spacing-meter` in `@theme inline`), `@utility meter-track` | `none` = no stripes |
| no token | prop `inlineItems` of `TopbarShell`, default `TOPBAR_INLINE_ITEMS` (5) | `TopbarNav` | `itemsBeforeMore` in `src/web/lib/nav.ts` (new constant, `5`) |

- **Press**: `buttonBase` gets `motion-safe:active:press-button`, `size: 'icon'` gets `motion-safe:active:press-button-icon`. `cn`
  knows both in the group `scale`, so the icon class, an app's `className` and `scale-none` of the collapsed menu button
  replace the base. A button without words is `size="icon"`; every other one is a text button. `ActionRow` keeps its own 98 %.
- **Top menu**, and since spec [schillen](schillen.md), part D, the bottom menu: `glass` mixes with `var(--shell-glass-opacity)`; its opaque fallbacks (no blur, less transparency, high
  contrast) stay, whatever the value. The value is a percentage from `0%` to `100%`; the contrast test reads it per theme
  and refuses any other form (an invalid value would leave no surface at all).
- **Number of items**: a whole number, 0 or more. `AppLayout` passes `itemsBeforeMore` for the app's own menu only; the
  example shells on `/design-system?schil=…` keep the default, because the e2e tests of the kit count on it.
- **Examples** of all four, and the line for the old shrinking, stand in recipe "Adjust" of `docs/design/_style-recipes.md`.
  `theme.css` stays as it is: it belongs to the app, so an update would not bring an example there.

*Adjust the look, on `/design-system`*

- A section "Adjust the look" between the theme picker and the tabs, in the same `ThemeScope` as the tabs.
- **The preview is the lines themselves**: exactly the text of the lines field stands in one constructed stylesheet
  (`new CSSStyleSheet()`, `replaceSync`, `document.adoptedStyleSheets`), there only while there are lines and gone on "Start
  again" and on leaving the page. So the whole page follows, with menu, messages and open lists (in a theme from the picker:
  what stands in its `ThemeScope`). `<html>`, `localStorage` and the address do not change.
- **R-SEC-04** stays whole: the CSP is unchanged and there is no inline style. The rule keeps styles of others out; here our
  own code writes the style, and only text from `themeLines()` goes in: a checked hex color, computed numbers, fixed lists
  and a theme name from the registry or `<html>`, the latter only when it is in the registry.
- **What can be chosen**, and nothing else gets into the lines:
  - color, a native color field: `#` with six hex digits; anything else is ignored. It becomes `--primary` as `oklch(L C H)`,
    the only form the contrast tests read. The field belongs to the mode the page is in. It shows the color chosen there, else the
    computed `--primary` as hex, and `#000000` when that cannot be read (no CSS, as in jsdom);
  - rounding (`--radius`), a `Select`: 0, 0.25, 0.5, 0.75, 1, 1.25, 1.5 or 2rem;
  - space (`--density-space`), a `Select`: 0.2, 0.225, 0.25, 0.275 or 0.3rem.
- **Text on the color** (`--primary-foreground`): `oklch(1 0 0)` or `oklch(0 0 0)`, the one whose lowest contrast is higher. That
  counts the button at rest and on hover, where `bg-primary/90` lets `--background`, `--card` or `--popover` through
  (blended in sRGB, as `over()` in `test/ui/contrast-menu.test.ts`). A surface that cannot be read does not count.
  It is fixed when the color is chosen and stays the same on a switch between light and dark.
- **Where values are read**: `--primary` and the surfaces come from an element of the section, so inside the `ThemeScope`, never
  from `<html>`.
- **Warning**, once a color was chosen, for the mode the page is in and computed again on a switch: when that text is below 4.5 at
  rest or on hover, or `--primary` is below 4.5 as a link on `--background`, `--card`, `--popover`, `--secondary` or the hover
  of a table row (`bg-row-hover`). Neither text color always reaches 4.5: `#707070` on white gives 4.0 and 4.2. Copying stays possible.
  A value in another form than `oklch(L C H)` is not judged, so it gives no warning; the contrast tests refuse that form.
- **The lines** hold only what was chosen, in this order: `:root` with the light pair, `--radius` and `--density-space`;
  `:root, [data-app-theme]` with `--button-background-image: none`, exactly when a color was chosen, because many colors
  cannot carry the gradient; `[data-theme='dark']` with the dark pair, only when a dark color was chosen. Empty blocks are left
  out. In a theme `x` the first two are one block `[data-app-theme='x']`, and dark is
  `[data-app-theme='x'][data-theme='dark'], [data-theme='dark'] [data-app-theme='x']`.
- **Which theme**: the choice of the picker, else the theme on `<html>`, else none. Another theme in either place clears the choices; light and
  dark keep them. A light color on `:root` also counts in dark mode, as in `theme.css` today; in a theme with a dark block of
  its own that block wins, in the preview as after pasting.
- **The table "Componenttokens"** shows values of `<html>`, so it must follow: the section sends an event on `document` after
  each change of the sheet, the table subscribes to it and takes the computed values as its snapshot.
- **Files** (kit in an app, as the whole folder): `src/web/features/design-system/look-adjuster.tsx` (section and sheet), `look-watch.ts` (its event and the watch on `<html>`),
  `theme-lines.ts` (choices → lines) and `theme-color.ts` (hex ↔ `oklch`, contrast, text color, warning), the last two
  without DOM. The contrast sum exists only in tests now; it stays there too, as the independent check.
- **All visible text verbatim** (English in every app, as the rest of the catalogue): heading "Adjust the look"; description "Try a
  color, rounding and space. This page looks different while you try; nothing is stored."; fields "Main color in light mode" or
  "Main color in dark mode", "Rounding", "Space", first option of both "As in the theme"; below the light color, as long as no dark
  one is chosen, "This color also counts in dark mode and is often hard to read there. Switch to dark mode and choose a color there
  too." or, in a theme, "This color also counts in dark mode, unless this theme has its own there. Switch to dark mode to check it."; sample button "Example"; button "Start again"; before a choice only "Nothing chosen yet.", without lines
  field and copy button; field "Lines for the theme", with below it "Paste these lines in src/web/styles/theme.css, below the blocks of
  the app itself and above the themes." or, in a theme, "Paste these lines in src/web/styles/theme.css, below the blocks of this
  theme.", and with a color also "The button gets one flat color; leave out the line with --button-background-image to
  keep the gradient."; warning "Some text in this color is hard to read. Choose a darker or a lighter color."
- **Keyboard and focus**: color, rounding, space, "Start again", lines, copy. Texts below a field are tied to it with
  `aria-describedby` (`Field` gives the id, `-hulp`). No choice moves the focus; "Start again" is never disabled, so it keeps it.

### Parts

| Part | Component |
|---|---|
| section, warning, sample | `Section` (framed), `Notice` tone `warning`, `Button` |
| color | `Field` with `Input type="color"`; no color picker of our own |
| rounding, space | `Field` with `Select`; a slider would be a new component |
| lines | `Field` with a read-only `Textarea`, so they can be selected when the clipboard refuses; `CopyButton` |

## Copy the shape of

- `test/ui/semantic-tokens-3b.test.ts` — Tailwind compile inside a unit test.
- `src/core/web/styles/components.css` — layer 3 with `--control-h`: token with a lower bound through `max()`.
- `src/core/web/styles/semantic.css` — `:root` and `[data-theme='dark']` as blocks that the contrast test reads.
- `src/web/styles/theme.css` — the app layer that overrides default values.
- `src/core/web/ui/button-recipe.ts` — one CVA recipe per component.
- `src/core/web/lib/theme.ts` — storing in `localStorage` with a fallback when storage is missing.
- `test/ui/contrast.test.ts` — reading pairs from the CSS and computing them per recipe variant.
- `test/ui/tokens-catalog.test.ts` — every token findable on `/design-system`.
- `src/web/ui/token-swatch.tsx` — example of a token on `/design-system`.
- `src/web/features/design-system/theme-picker.tsx` — a choice on `/design-system` that is not stored.
- `e2e/support/screen-measure.ts` — a constructed stylesheet added to and taken out of `adoptedStyleSheets` under the CSP.

## Acceptance criteria

**Part A**

- **app-thema/AC-1** — Given no chosen app theme and no style variant, then the computed style of every component in the first
  set equals the baseline measurement in `e2e/fixtures/app-theme-baseline.json` (new) (radius, shadow, weight, padding, border width and
  colors at 375 and 1280 px, light and dark). The baseline is that of the current default look; a change of the look by
  owner decision measures it anew (last: design track piece 7). Test: `e2e/app-theme-template.spec.ts`
- **app-thema/AC-2** — Given a style variant with `--button-radius`, then every `Button` variant has that radius and no
  other component changes; given a style variant with `--control-radius`, then `Input`, `Select`, `Textarea`, `Combobox`, `DateInput` and
  `PasswordInput` have the same radius. Test: `e2e/app-theme.spec.ts`, `e2e/app-theme-template.spec.ts`
- **app-thema/AC-3** — Given more than ten tokens in `components.css` for `button`, `dialog`, `card` or `shell`, more than
  six for another component, or a token whose prefix is not in the list of component names, then the test fails and names the
  component; the base groups `focus-ring`, `layer` and `qr` do not count. Test: `test/ui/component-tokens.test.ts`
- **app-thema/AC-4** — Given a recipe in the first set, then for the properties from its token list it no longer uses a
  semantic token or fixed class, only the component token (source test on the recipe text); `dialog.tsx` and `toast.tsx`
  also hold no bare `border`. Test: `test/ui/component-tokens.test.ts`
- **app-thema/AC-5** — Given a `theme.css` that sets a component color pair below the contrast limit, then the
  contrast test fails and names the pair; given `--focus-ring-width` directly below 2 px, then the same test fails. Test: `test/ui/contrast-component-tokens.test.ts`
- **app-thema/AC-5b** — Given a style variant with `--density-control: 2rem` or `--density-focus-ring: 1px`, then the computed
  height of a `Button` is 44 px and the focus ring 2 px. `--density-focus-ring` is in `semantic.css`, next to
  `--density-control`. Test: `e2e/app-theme.spec.ts`
- **app-thema/AC-6** — Given `theme.css` with a primitive token (`--p-*`) as the target of an assignment, then the test fails. Test: `test/ui/component-tokens.test.ts`
- **app-thema/AC-7** — Given `node scripts/kit/facts.mjs tokens --json`, then every component token has `laag`, `component` and
  `standaard`, and every token is in the section "Componenttokens" on `/design-system`. Test: `test/ui/component-tokens-catalog.test.ts`
- **app-thema/AC-18** — Given a style variant that only sets existing semantic tokens on `:root` (`--radius`,
  `--primary`, `--density-control`, `--font-family-sans`), as an app does in `theme.css` now, then the computed style
  equals the baseline measurement with that same variant. Test: `e2e/app-theme-template.spec.ts`
- **app-thema/AC-19** — Given the token declarations from the baseline measurement (`test/ui/fixtures/tokens-for-app-theme.json`, all
  three layers, including `--control-h`, `--focus-ring-*` and `--qr-*`), then every token still exists after the build with the same name
  and the same resolved value, light and dark; the text of the declaration may change (such as
  `--focus-ring-width: max(var(--density-focus-ring), 2px)`, still resolved to `2px`). A token name is never removed; a
  default value may change by owner decision, and the fixture is then rewritten (last: design track piece 7). Test: `test/ui/component-tokens.test.ts`

**Part B**

- **app-thema/AC-8** — Given a file in `src/core/web/ui` or `src/web/ui` with `w-[13rem]`, `grid-cols-[16rem_1fr]`,
  `bg-[var(--x)]`, `border-(--x)`, `text-[#fff]`, `!mt-0`, `dark:bg-card` or `style={{ width: 240 }}`, in `className`, `cn(…)`
  or a CVA recipe, then `rails/klassen-kit` reports every case; `[&_svg]:size-4`, `data-[active=true]:bg-accent` and a `style`
  with only a value computed from props (such as a progress width) are allowed. Test: `test/rails/eslint-classes-kit.test.ts`
- **app-thema/AC-9** — Given the kit after the build, then the rail gives zero reports in `src/core/web/ui` and `src/web/ui`, or
  every remaining pair (file, line) is in `eslint-suppressions.json` with a roadmap line. Test: `test/rails/eslint-classes-kit.test.ts`
- **app-thema/AC-10** — Given the existing rule `klassen` for `features/` and `routes/`, then its behavior is unchanged
  (the existing fixtures stay green). Test: `test/rails/eslint-classes-kit.test.ts`

**Part C**

- **app-thema/AC-11** — Given a theme in the registry without a block in `theme.css`, a block without a registration, or a
  theme block that sets a token that does not exist, then the test fails and names the name. Test: `test/ui/themes.test.ts`
- **app-thema/AC-12** — Given one or more themes, then the contrast test only passes if every color pair in every theme complies, light
  and dark; a theme that breaks one pair fails with theme, mode and pair in the message. Test: `test/ui/contrast-themes.test.ts`
- **app-thema/AC-13** — Given `setAppTheme('a')`, then `<html>` has `data-app-theme="a"` and the choice is back after a reload;
  `setAppTheme(null)` removes the attribute; a stored name that is not in the registry is ignored and cleared. Test: `src/core/web/lib/theme-app.test.ts`
- **app-thema/AC-14** — Given `ThemeScope` with `podium` inside a document with another theme (one of the test itself, squared), then components inside it compute
  with the tokens of `podium` and outside it with those of the other, including a `Dialog` that is opened inside the scope; a
  scope theme that only sets a semantic token (`--card`, `--muted-foreground`) also changes the derived component tokens
  in the scope; plain text in the scope has the font and text color of `podium`; tokens that the scope theme does not set itself inherit from the document; `ThemeScope` adds no box to the layout. Test: `e2e/app-theme-template.spec.ts`
- **app-thema/AC-15** — Given light and dark, then the existing `ThemeToggle` works unchanged in every theme and the
  key `thema` stays separate from `app-thema`. Test: `src/core/web/lib/theme-app.test.ts`
- **app-thema/AC-16** — Given `/design-system` with the shipped theme, then the picker shows "Default"
  and "Podium", the examples switch along (except notifications, which follow the document theme) and `<html>` does not change. Test: `e2e/app-theme-template.spec.ts`
- **app-thema/AC-17** — Given a registry without themes (`defineThemes({})`), then the catalog renders no picker and
  `applyStoredTheme` sets no `data-app-theme`. Test: `src/core/web/lib/theme-app.test.ts`

**Part D** (unit and e2e; "the record" is `test/ui/fixtures/default-look.txt`)

- **app-thema/AC-20** — Given the files of `src/core/web/ui` and the four core style files, then what is derived from them
  equals the record, and the failure message is the one quoted in part D. Test: `test/ui/default-look-template.test.ts`
- **app-thema/AC-21** — Given sample sources with a changed `hover:` class, a changed `placeholder:` class, another
  `defaultVariants` value, another `variant="…"`, two swapped variant keys, a constant, recipe or variant map left out of, moved
  in or swapped in `cn`, `cva` or `className`, another number or boolean as attribute or default of a prop, or a new component file (also one without classes), then the derived text differs in a line that names the file.
  Test: `test/ui/default-look-template.test.ts`
- **app-thema/AC-22** — Given sample styles with a changed token default or a changed `@utility` rule, then the derived text
  differs in a line that names the style file and the token or utility. Test: `test/ui/default-look-template.test.ts`
- **app-thema/AC-23** — Given only a changed comment (source or CSS) or changed white
  space, then the derived text is the same. Test: `test/ui/default-look-template.test.ts`
- **app-thema/AC-24** — Given a sample with a class in a constant, a variant map, an object lookup, a template literal, a
  condition and a JSX attribute, then every one is in the derived text; and given the core files split into words without a
  syntax tree (as `classWords()` in `test/ui/component-tokens.test.ts`), then every word with a `-` or `:` that Tailwind knows is in the record. Test: `test/ui/default-look-template.test.ts`
- **app-thema/AC-25** — Given `.kit/starter.json`, then the assembled starter holds neither the test, its helper nor the
  record. Test: `test/ui/default-look-template.test.ts`
- **app-thema/AC-26** — Given `--button-background-image` set to a gradient, then only the `primary` `Button` shows it, at
  rest; on hover it shows none and the hover color of today. Test: `e2e/app-theme.spec.ts`
- **app-thema/AC-27** — Given `--button-background-image` with a color stop, or a step between two stops, below 4.5:1 against
  `--primary-foreground`, or a value of another form than part D allows for it, in light, dark or a theme, then the contrast test
  fails and names the value. Test: `test/ui/contrast-component-tokens.test.ts`
- **app-thema/AC-28** — Given `--dialog-border-width: 0px`, then the modal `Dialog` has no border and the sheet is
  unchanged. Test: `e2e/app-theme.spec.ts`
- **app-thema/AC-29** — Given `--toast-border-width: 0px`, then the success toast and the error toast have no border.
  Test: `e2e/app-theme.spec.ts`
- **app-thema/AC-30** — Given `--font-family-heading` set on `:root` or in the theme of a `ThemeScope`, then `h1` to `h4`
  there use it and body text, buttons outside headings and fields do not. Test: `e2e/app-theme-template.spec.ts`
- **app-thema/AC-31** — Given only the two comment marks around the example rule in `theme.css` removed, then `Button` gets
  its radius and `Input` keeps its own. Test: `e2e/app-theme-template.spec.ts`

**Part E** ("the section" is "Adjust the look")

- **app-thema/AC-32** — Given the default theme, then a pressed text `Button` has `scale` 0.985 and a pressed `size="icon"`
  one 0.96; with less motion asked for, both `none`. Test: `e2e/owner-look-template.spec.ts`
- **app-thema/AC-33** — Given `--button-press-scale: 1`, then a pressed text button has `scale` 1. Test: `e2e/app-theme.spec.ts`
- **app-thema/AC-34** — Given `--button-press-scale-icon: 1`, then a pressed icon button has `scale` 1. Test: `e2e/app-theme.spec.ts`
- **app-thema/AC-35** — Given `press-button` followed by `press-button-icon` or `scale-none` with the same variants, then `cn`
  keeps only the last. Test: `src/core/web/ui/cn-tokens.test.ts`
- **app-thema/AC-36** — Given `--shell-glass-opacity: 100%`, then the surface of the top menu (example shell
  `?schil=topbalk`) is opaque. Test: `e2e/app-theme.spec.ts`
- **app-thema/AC-37** — Given an opacity in `theme.css`, on `:root` or in a theme, that brings text in the top menu below 4.5 over
  black or white, then the contrast test fails and names theme and mode. Test: `test/ui/contrast-menu.test.ts`
- **app-thema/AC-38** — Given an opacity that is not a percentage from `0%` to `100%` (`0.5`, `120%`, `-5%`), then the same
  test fails and names the value. Test: `test/ui/contrast-menu.test.ts`
- **app-thema/AC-39** — Given `--meter-height: 0.5rem`, then the bar of a `Meter` is 8 px high. Test: `e2e/app-theme.spec.ts`
- **app-thema/AC-40** — Given `--meter-background-image: none`, then the empty part of a `Meter` has no stripes and keeps its
  color. Test: `e2e/app-theme.spec.ts`
- **app-thema/AC-41** — Given nine items and `inlineItems` 3, then three are in the bar and six under "More", in order; with 0
  all nine are under "More", with 9 there is no "More" in the top bar. Test: `src/core/web/ui/topbar-shell.test.tsx`
- **app-thema/AC-42** — Given `inlineItems` −1, 2.5 or `NaN`, then `TopbarShell` throws and names the prop. Test: `src/core/web/ui/topbar-shell.test.tsx`
- **app-thema/AC-43** — Given `itemsBeforeMore` 1 in `nav.ts`, then the app's top menu shows one item before "More", and the
  example shell with nine items still five. Test: `src/web/features/layout/menu-place.test.tsx`
- **app-thema/AC-44** — Given a choice, then `document.adoptedStyleSheets` holds one sheet more, with exactly the rules of the lines
  field; a next choice replaces its text; sheets of others stay; after "Start again" and after unmounting it is
  gone. Test: `src/web/features/design-system/look-adjuster.test.tsx`
- **app-thema/AC-45** — Given each combination of light color, dark color, rounding and space, with and without a theme, then the
  lines are the blocks and selectors of part E in that order and hold nothing that was not chosen, except `none` from AC-48.
  Test: `src/web/features/design-system/theme-lines.test.ts`
- **app-thema/AC-46** — Given a color that is not `#` with six hex digits (`red`, `#fff`, `#12345g`, `#123456;--x:1`, empty), a
  rounding or space outside its list, or a theme that is not in the registry, then nothing of it is in the lines. Test: `src/web/features/design-system/theme-lines.test.ts`
- **app-thema/AC-47** — Given a fixed list of at least 200 colors over the whole range, on the light and the dark default tokens, then
  `--primary` draws the hex value (at most 1 of 255 apart per channel), and the text color is the one of black and white with the
  higher lowest contrast, at rest and on hover, by the sum in the tests. Test: `test/ui/contrast-adjuster.test.ts`
- **app-thema/AC-48** — Given the combinations of AC-45, then `--button-background-image: none` is in the lines exactly when a
  color was chosen. Test: `src/web/features/design-system/theme-lines.test.ts`
- **app-thema/AC-49** — Given the colors and tokens of AC-47, then the warning shows exactly when the text at rest or on hover, or one of
  the five link pairs, is below 4.5 by the sum in the tests; and the shares of both hovers (90 %, `bg-row-hover`) equal
  those in `button-recipe.ts` and `index.css`. Test: `test/ui/contrast-adjuster.test.ts`
- **app-thema/AC-50** — Given a color, rounding and space chosen in light mode, then after a reload with the text of `theme.css`,
  the lines inserted at the place the instruction names, as a stylesheet, the computed styles of a primary `Button`,
  `Input`, `Card`, `Notice`, a selected tab and the top or side menu equal those of the preview, light and dark. Test: `e2e/app-theme.spec.ts`
- **app-thema/AC-51** — Given the theme `podium` in the picker, then the same holds for what stands in its scope, once with only a light
  color and once with a dark one too. Test: `e2e/app-theme-template.spec.ts`
- **app-thema/AC-52** — Given a color equal to the page background, then the warning shows and copying still works; given black
  or white, whichever stands out most against that background, then the warning is gone. Test: `e2e/app-theme.spec.ts`
- **app-thema/AC-53** — Given choices, then `<html>` and `localStorage` are unchanged; another screen has its usual look, and
  back on the page, after a reload and after "Start again" it says "Nothing chosen yet."; "Start again" keeps the focus. Test: `e2e/app-theme.spec.ts`
- **app-thema/AC-54** — Given a choice, then the copy button puts exactly the shown lines on the clipboard. Test: `e2e/app-theme.spec.ts`
- **app-thema/AC-55** — Given the section with a choice and a warning, at 320 px, once in dark and once in light with high contrast, then nothing sticks out,
  `scanAxe` finds nothing and Tab reaches the fields and buttons in the order of part E. Test: `e2e/app-theme.spec.ts`
- **app-thema/AC-56** — Given a color chosen in light mode, another in dark mode and then light again, then each field shows its own
  color, the lines hold both, and the block with the light color is the same text as before the first switch. Test: `e2e/app-theme.spec.ts`
- **app-thema/AC-57** — Given lines for no theme and for a theme, inserted in a `theme.css` text of the test itself at the place the
  instruction names, then `resolveTokens` and `themeBlocks` of the tests read exactly the chosen values, light and dark. Test: `test/ui/contrast-adjuster.test.ts`
- **app-thema/AC-58** — Given nothing chosen, then "Nothing chosen yet." stands there without lines field and copy button, there is no
  sheet, and without CSS the color field has `#000000`; given another theme in the picker or on `<html>` after a choice, then the same. Test: `src/web/features/design-system/look-adjuster.test.tsx`
- **app-thema/AC-59** — Given no theme and another rounding, then the value of `--card-radius` in the table "Componenttokens" follows. Test: `e2e/app-theme.spec.ts`
- **app-thema/AC-60** — Given `--density-space: 0.5rem` and the default of `--meter-height`, then the bar of a `Meter` is 28 px high. Test: `e2e/app-theme.spec.ts`
- **app-thema/AC-61** — Given a light color that is readable in light mode and not in dark mode, then the warning comes on the switch to dark and
  goes on the switch back. Test: `e2e/app-theme-template.spec.ts`
- **app-thema/AC-62** — Given only a light color chosen, then the text that it also counts in dark mode stands below the field,
  without a theme and in a theme each its own; once a dark color is chosen it is gone, also back in light mode. Test: `e2e/app-theme-template.spec.ts`
- **app-thema/AC-63** — Given a theme in the picker with its own `--primary` and `--background`, then the color field shows the color of that
  theme and the warning counts with its surfaces, not those of `<html>`. Test: `e2e/app-theme-template.spec.ts`
- **app-thema/AC-64** — Given lines and a light color, then the texts below the lines field and below the color field are in the accessible
  description of their field. Test: `src/web/features/design-system/look-adjuster.test.tsx`

## Edge cases

| Situation | Behaviour |
|---|---|
| `Toaster` (one for the whole app, in `ToastProvider`) and the offline notice (in the shell) are outside a `ThemeScope` in the content | the `Toaster` always follows the theme of the document (spec [schillen](schillen.md), owner 2026-11-24); the offline notice follows the document or the scope around the shell |
| Printing | the light theme, as now; the app theme stays in place |
| A theme sets a token that does not exist | the test of AC-11 fails on the unknown token |
| `localStorage` is missing or refuses | the theme applies until a reload, as with light and dark |
| A font per theme | allowed: `--font-family-sans` is a semantic token; the file is in the app (spec semantische-tokens) |
| An app sets `--focus-ring-width` or `--density-control` now | keeps working; below the lower bound the `max()` or the contrast test stops it (AC-5, AC-5b) |
| An app had component overrides only on `:root` | they work for the whole document; inside a `ThemeScope` they only apply once they are on `:root, [data-app-theme]` (golden path and changelog mention this) |
| Dialog or toast border set to 0 in a theme without shadow | the edge is weak or gone; the app's choice, the focus ring and text contrast stay |
| `--button-background-image` on a disabled or busy button | no image: the flat look of a disabled button, without lowered opacity |
| A class assembled from pieces (`'text-' + size`) | Tailwind generates no style for it either; a change in how it is assembled is not seen |
| An app (starter) | gets no record and no test for it: its look is its own |
| Part E: more items than fit beside the actions | the names are cut off, then the bar sticks out; the app's choice, and its `pnpm ui:check` shows it |
| Part E: a theme from the picker | messages, open lists and the menu of the app stand outside its `ThemeScope` and do not follow, as with the picker today |

## Also affects

- Part E, existing tests that change, because the owner changed the look or the list grew: `e2e/owner-look-template.spec.ts` (press
  0.96 → 0.985, icon button added); `test/ui/contrast-menu.test.ts` (reads the opacity from the tokens, not from `glass`; its
  too thin example sets the token); `test/ui/component-tokens.test.ts` (`meter` in the list, among the six-token
  components and as source file `meter.tsx`; AC-4: `button-recipe.ts` needs both press classes and no fixed `scale-…` but
  `scale-100`; `meter.tsx` no fixed height); `test/ui/component-tokens-catalog.test.ts` (`meter`); `test/ui/fixtures/default-look.txt`
  (record anew, AC-20). AC-1, AC-18, AC-19 and their fixtures stay: they measure no press, and new tokens may be added.
- Part E, code: `components.css`, `index.css`, `cn.ts`, `button-recipe.ts`, `meter.tsx`, `topbar-shell.tsx`,
  `src/web/lib/nav.ts`, `app-layout.tsx`, `design-system-page.tsx`, `component-tokens.ts`, `component-tokens-examples.tsx` (subscription),
  `scripts/tokens.mjs` (list of component names; `test/scripts/facts-tokens.test.ts` has no such list and stays).
  `.kit/starter.json` needs no line: the new files fall under patterns that are there.
- Part E, docs: `docs/design/_style-recipes.md` ("Adjust": the four examples and the section on `/design-system`),
  `docs/ui-kit-basics.md` (`Meter`), `docs/design-system-catalogue.md`, `docs/golden-path.md` ("The main menu"),
  spec [schillen](schillen.md) (number of items, surface). Changelog fragment `docs/template-changelog.d/claude-easy-to-adjust.md` (new): text
  buttons shrink less, with the one line for the old look; an existing app adds `itemsBeforeMore` to its own `nav.ts` and
  `app-layout.tsx` only if it wants another number.
- Part D, limit of six: in **R-UI-01** (`docs/framework.md`, `.claude/rules/web.md`, `starter/.claude/rules/web.md`) the words
  "at most six component tokens per component" become "at most ten component tokens for button, dialog, card and shell, six
  for every other component"; `docs/ui-kit-basics.md` says six in two places. `pnpm check:budget` stays green.
- Part D, existing tests that change: `test/ui/component-tokens.test.ts` (AC-3: the limit and its seven-token examples;
  AC-4: `dialog.tsx` and `toast.tsx` must use `border-dialog` and `border-toast`), because the owner raised the limit and
  added the values. AC-1, AC-2, AC-18 and AC-19 and their fixtures stay unchanged.
- Part D, code and docs: `components.css`, `semantic.css`, `index.css`, `cn.ts` (class groups of the new utilities),
  `button-recipe.ts`, `dialog.tsx`, `toast.tsx`, `src/web/styles/theme.css`, the token list on `/design-system`,
  `docs/design/_style-recipes.md`, the changelog (new values named), and `.kit/starter.json` (tree `test/ui` leaves out the
  new test, its helper and the record).
- `docs/framework.md`: R-UI-01 (component layer is also an app layer, limit of six), R-UI-04 and R-UI-05 (rail also applies to the kit).
- `test/ui/contrast.test.ts`, `test/ui/semantic-tokens-3b.test.ts` and `test/ui/semantic-tokens.test.ts`: changing them is allowed
  because this spec extends the tested behavior; the tester does it and the PR names it (R-TEST-02).
- `src/core/web/styles/index.css` (`@theme inline` for the new classes, `@utility` for border width and letter case),
  `src/core/web/lib/theme.ts` (`defineThemes`, `setAppTheme`), `src/web/main.tsx` (pass the registry),
  `src/web/styles/themes.ts` (new) and `src/web/styles/theme.css` (the example theme, its font in `fonts/`), `scripts/kit/facts.mjs`
  (tokens section), `eslint.config.js` and `rails/` (new rule; gate paths, owner approval).
- `docs/framework.md` (protected path): the change to R-UI-01 goes past the owner.
- `docs/design-system-catalogue.md`, `docs/ui-kit-basics.md` and the skill `design` (the table "Tokens" in
  `docs/design/_template.md` gets a column for the layer); `.claude/rules/web.md`. Skill and rules are protected paths.
- `pnpm check:catalog`, `pnpm ui:check`, the bundle budget (`src/web/bundle-budget.ts`): `themes.ts` and the theme blocks
  count toward the startup bundle.
- The spec [schillen](schillen.md): the fixture "twee schillen" can use the shipped themes.
- `docs/template-changelog.md`: the example theme is in `src/web/styles/theme.css` and `themes.ts`, the app zone; an app
  that already adjusted `theme.css` gets a conflict on the template merge and decides itself whether to keep the examples.

## Out of scope

- A theme picker for end users and a theme per user on the server.
- A theme that automatically follows the system theme (`matchMedia` is excluded, R-WEB-01).
- Component tokens for every component: only the first set; the rest when there is a trigger.
- Part D: the new default look (piece 7), values for components that do not exist yet, a permanent screenshot comparison
  or a record of measured styles.
- Shells and layouts (spec schillen).
- Part E: storing a look, changing `theme.css` from the page, other colors than the main one, shadows and fonts; the press of
  `ActionRow`; a slider or color picker as a component.

## Test plan

- Part A: first the baseline measurement (token list and computed styles from `main`), then source tests on `components.css` and the
  components, contrast test, e2e against the baseline measurement.
- Part B: table tests for the rail with failing fixtures per forbidden form (R-PRIN-04), then the kit itself.
- Part C: unit tests for the registry and the storage, contrast test per theme, e2e with the shipped theme.
- Part D: first the record from the base commit, then the values; the diff of the record then shows only the new classes,
  tokens and rules. One-time evidence in the PR, made by the main session: pictures of `/design-system` (light and dark,
  375 and 1280 px, without a theme and with both sample themes) and of the screens in `e2e/screens.ts`, before and after
  the build, byte-identical.
- Part E: unit tests first (AC-35, 37, 38, 41 to 49, 57, 58, 64), then e2e. The new unit tests ship to
  apps too, so they use a theme registry, tokens and CSS text of their own. In a `theme.css` without themes the lines of AC-50 go at the end. The real e2e runs only in CI here, so the other ACs have
  their evidence there; `test:db` is not touched. `e2e/app-theme.spec.ts` ships to apps, so its tests hold with any theme: they compare
  with values measured on the page, name no color, theme or menu place of the template, and set their own tokens
  with `addStyle`. AC-50 and AC-51 load the changed text of `theme.css` that way too, as AC-31 does. The diff of the record shows only the press, `glass`, the
  bar and the new tokens. Before and after pictures as in part D, byte-identical apart from the new section.
- `pnpm gate:fast`, `pnpm ui:check`, `pnpm check:catalog` and `pnpm ratchet` green; result in the PR.

## Open questions

A question without a recommendation (the owner chooses) blocks `goedgekeurd`; a question with a recommendation may stay. `check-docs` counts every line in this section with the warning sign and "open" (also with U+FE0F or a capital letter, also without a bullet).

- **OV-1** — Which components and properties are in the first set. Recommendation: the nine from "Reuse and UX"; they are the
  components a brand style touches first, and each stays below six.
- **OV-2 ✅ decided** — The limit of six component tokens per component is a test, not a convention (owner, 2026-11-15).
  For `button`, `dialog`, `card` and `shell` the number is replaced by OV-8; it stays a test.
- **OV-3 ✅ decided** — Multiple themes per app: the mechanism plus two example themes (owner, 2026-11-15 and
  2026-11-24); since 2027-01-02 one, `podium`, which replaces both (owner).
- **OV-7 ✅ decided** — Derived tokens are computed within a partial theme through the selector `:root, [data-app-theme]`; border width
  and letter case through `@utility` in core; shadow and other values without a semantic token as a literal default in
  `components.css` (owner, 2026-11-24).
- **OV-4 ✅ decided** — The UI rail also applies to the template's own kit (owner, 2026-11-15).
- **OV-5** — A theme on a part of the app through `ThemeScope`, next to the whole document. Recommendation: yes; without it an app
  with two shells cannot give each its own look.
- **OV-8 ✅ decided** — At most ten values for button, panel, card and layout, six for the others; what proves unneeded is
  dropped first (owner, 2026-12-30, design track).
- **OV-9** — `--button-background-image` allows only `none` or a linear gradient of computable colors, so a radial gradient
  or a picture is refused although it could be readable. Recommendation: keep it narrow; widen when a design needs it,
  with a test that can compute it.
- **OV-10 ✅ decided** — Text buttons shrink 1.5 %, icon buttons 4 %; the four fixed things become adjustable and the catalogue
  gives lines without storing anything (owner, 2026-12-31, piece 17).
- **OV-6** — Whether `bg-[var(--token)]` may stay in the kit. Recommendation: no; every size or color the kit needs gets
  a class through `@theme`, so that the rail does not have to judge an exception on content.
