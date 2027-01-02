# Using the UI basics

The extension follows [the approved spec](template/specs/ui-kit-basics.md). Import components via
`src/web/ui/index.ts`; the examples are on the existing, protected `/design-system` route.

## Input fields

- `Textarea` uses the same input tokens as Input. Pass domain limits from the schema/the app.
- `Checkbox` has a clickable `label` and native boolean semantics. Array selection and an `indeterminate` prop are
  outside this API;
  DataTable sets the DOM property itself for 'alles selecteren' (`DataTableHeading` in `src/core/web/ui/data-table.tsx`).
- `RadioGroup` gets `label`, `value`, `options` and `onValueChange`. Native radios take care of selection and keyboard
  operation. `description` and `error` are linked to every option. The ref points to the first option that is not
  disabled. The options follow each other without a gap, each at least 44 px high (`src/core/web/ui/radio-group.tsx:38`).
- Inside `Form`, use the existing `useZodForm`. `FormField` binds string fields, including Textarea;
  `FormCheckboxField` binds exclusively boolean fields and `FormRadioGroupField` exclusively string fields.
  Pass suitable default values. A missing or unsuitable default causes an assertion, not a silent empty value.
- Reset and schema/server errors keep going through RHF. `Form.fieldForCode` links the server error and focuses the
  field or group anchor.

Sources: `src/core/web/ui/form.tsx:126`, `src/core/web/ui/form-checkbox-field.tsx:15`,
`src/core/web/ui/form-radio-group-field.tsx:15`, `src/web/features/design-system/ui-basics-examples.tsx`.
Additive acceptance tests: `src/core/web/ui/form-controls.test.tsx`. Existing tests stay unchanged.

## Status and empty states

`StatusBadge` presents supplied text with `tone="neutral"`, `accent` or `destructive`.
The text/surface pairs are the same as the existing contrast test for muted, accent and destructive Button,
in light and dark (`test/ui/contrast.test.ts`). Core knows no account statuses.

`EmptyState` has `title`, an optional `description` and `action`. The app decides on access to the action.
Use `AsyncView.emptyContent` for this composed display, next to `isEmpty`; without custom content
`emptyText` still applies. Loading/error/retry stay in AsyncView. An error in a confirmation (ConfirmDialog `error`)
and a failed next page: [ui-kit-correctness.md](ui-kit-correctness.md).

## Busy actions

`Button.busy` and `busyLabel` show the action in progress. `aria-disabled` keeps focus and gives the button the flat look of
a disabled one (muted text on the secondary surface with an inset line, no lowered opacity, no hover or press);
capture handlers refuse click and Enter/Space before the action or native submit/navigation can take place.
`asChild` also keeps its element during the label change. Pass a suitable supplied busy label,
also when the normal button has exclusively an icon. Native `disabled` remains available.

When to use which: `busy` for a button that starts an asynchronous action itself and keeps focus afterwards (resend,
load more, confirm);
`disabled` when a condition for the action is missing. The submit button of `Form` stays `disabled` while submitting
(R-WEB-04, recorded in `src/core/web/ui/form.test.tsx:66`).

`Button asChild disabled` also refuses activation and reports `aria-disabled`, without replacing the link element or
label.
Click, Enter/Space and the middle mouse button are blocked with `disabled` and `busy` before parent and child handlers.
After recovery the normal handlers work again; `disabled` alone shows no busy label. Regressions:
`src/core/web/ui/button-disabled-link.test.tsx`.

Menu items support `busy`, `busyLabel` and `disabled`. Busy stays focusable; disabled is skipped by
Radix. Both refuse selection and do not close the menu. The caller ends busy,
for example on success or error; the kit does no automatic retry, timer or toast.

Examples: `src/web/features/design-system/ui-basics-examples.tsx`. The example query in `queries.ts`
supplies exclusively local fictitious data; there are no new API calls or rights.

## Links

`TextLink` is a standalone link to a page within the app ("Go to My account"): underlined, with a focus ring and a
44 px touch target, via the router (`src/core/web/ui/text-link.tsx`, [spec](template/specs/text-link.md)). If the link
is a main action, use `Button asChild`; `NavLink` belongs only in the navigation. No bare router `Link` in a feature.

## Acceptance evidence

| Criteria | Test path |
|---|---|
| AC-1 to AC-5: existing binding, textarea, boolean, radio, schema/server error, default and reset | `src/core/web/ui/form-controls.test.tsx`, existing `form.test.tsx` |
| AC-6/7: supplied badge text, EmptyState with/without action and AsyncView fallback | `src/core/web/ui/empty-state.test.tsx`, existing `async-view.test.tsx` |
| AC-8: focus, double activation, asChild capture/name, submit, menu and recovery | `src/core/web/ui/button-busy.test.tsx`, `src/core/web/ui/dropdown-menu-busy.test.tsx` |
| AC-6/9/10: all tones and examples, native Space/arrow keys, mobile/desktop, light/dark, CSP and axe | `e2e/ui-kit-basics.spec.ts`, `check:catalog`, existing `test/ui/contrast.test.ts` |

The table describes the test coverage; the actual results and the validated commit are in the build PR.

## Parts of a work screen

Spec: [trial-screen](template/specs/trial-screen.md). The screen that uses them together stands at
`/design-system/example` (`src/web/features/design-system/trial-screen.tsx`); copy its shape, without the choice of a
theme at its end ([app themes](#app-themes)).

- `ActionRow`: a whole row that is one button. A second control stands beside it, never in it. `count` with
  `countLabel` shows what is chosen; `unavailable` keeps the row reachable and does nothing, and the `description` says
  why (`src/core/web/ui/action-row.tsx`).
- `Meter`: a share of a maximum with its value in words; `tone` is `primary` or a kind `1` to `4`
  (`src/core/web/ui/meter.tsx`). The bar takes its height and the stripes of its empty part from `--meter-height`
  and `--meter-background-image` (`src/core/web/styles/components.css`).
- `StatTile` with `look="heavy"`: the one heavy card with the large figure. At most one per screen. Its label wraps at
  half the width, before the glow (`src/core/web/ui/stat-tile.tsx`).
- `Avatar` with `icon` and `kind`: a round icon in the color of a kind, for things
  (`src/core/web/ui/avatar.tsx`, colors `src/core/web/ui/kind.ts`). The kind colors `--chart-1` to `--chart-4` are
  for icons and charts only, never for text.
- `BulkActions` with `placement="bottom"`: stays at the bottom of the window, keeps focused elements and messages
  clear of itself, and announces the first selection. It sticks within its parent: make it the last child of the
  screen (`src/core/web/ui/bulk-actions.tsx`).

## Typography and layout

Spec: [typografie-en-layout](template/specs/typografie-en-layout.md). In `features/`, typography and color come from
these components, not from utility classes; layout classes may stay.

- `Text` for running text: `as` (`p`, `span`, `div`), `size` (`sm`, `base`), `tone` (`default`, `muted`) and `weight`
  (`normal`, `medium`). Native props such as `aria-live` pass through (`src/core/web/ui/text.tsx`).
- `Heading` for headings within a screen, `level` 2 to 4. The only `h1` stays `PageTitle`/`PageHeader`;
  `Section` uses `Heading level={2}` (`src/core/web/ui/heading.tsx`, `src/core/web/ui/section.tsx`).
- `Stack` (vertical) and `Inline` (horizontal, wraps on narrow screens) share one spacing scale `xs`–`xl`
  (`src/core/web/ui/stack.tsx`, `src/core/web/ui/inline.tsx`). `Container` does not exist yet.

Note: `Text` sets `text-base` and `text-foreground` by default. Inside a colored container (such as a `Notice` with
`tone="error"`) you therefore choose an explicit `tone`, or leave `Text` out. Tailwind preflight removes the bullets
of `Stack as="ul"`/`"ol"`; Safari/VoiceOver may then drop the list semantics.

Examples: `src/web/features/design-system/typography-examples.tsx`. Evidence per criterion: the tests with
`typografie-en-layout/AC-*` in the name.

## Theme and tokens

Spec: [semantische-tokens](template/specs/semantische-tokens.md). An app overrides only semantic tokens, in
`src/web/styles/theme.css` (imported after the core index, `src/web/styles/app.css:2-3`); the default is in
`src/core/web/styles/semantic.css`. Every token with class, default, app value and `file:line`:
`node scripts/tokens.mjs` (also `node scripts/kit/facts.mjs tokens`, the same listing; a name in `theme.css` that is
not in `semantic.css`: `unknown`, often a typo; an override of a token without a group, such as `--radius`:
`other`). Visible in the section "Tokens" on
`/design-system` (`src/web/features/design-system/tokens-examples.tsx`), with
`TokenSwatch` and `TypeSample` from `src/web/ui`; those are only for the catalog.

- Font: `--font-family-sans` (by default Figtree, which the kit ships in `src/core/web/styles/fonts/`, then the system
  stack) and `--font-family-mono` (by default the system stack). Type scale:
  `--type-{sm,base,lg,xl,2xl}`
  with `--type-*-leading`. Weight: `--weight-{normal,medium,semibold}`. Other sizes and weights (`text-xs`, `text-3xl`,
  `font-bold`, `font-serif`) do not exist: `src/core/web/styles/index.css` resets them in `@theme`. Need more: an option of an
  own component, or a new one (skill `new-component`).
- Density: `--density-space` is the base of all spacing and sizes (`p-4`, `gap-2`, `w-*`, `size-*`: 4 × the base at
  `p-4`); `--density-control` is the height of controls and must be a length (`rem` or `px`), otherwise the
  lower bound is lost. `--control-h` (`src/core/web/styles/components.css:9`) keeps it at 44 px or more.
- Custom font: put the woff2 file with its licence file (`LICENSE*` or `OFL*`) in `src/web/styles/fonts/`,
  declare `@font-face` in `theme.css` with a relative `url()` and `font-display: swap`, and put the family before the
  system stack in `--font-family-sans`. Only fonts whose licence allows self-hosting (for example OFL 1.1
  or Apache 2.0); the PR names font, version and licence. No external URL or CDN `@import` (the CSP does not allow it).
  A woff2 under 4 KB would be inlined by Vite as `data:`, which the CSP blocks.
- Status: `--success`, `--warning` and their `-foreground` (`src/core/web/styles/semantic.css:20-23`, dark `:88-91`),
  as `bg-*`, `text-*` and `border-*`. They work as text on `--background`/`--card` and as a surface with the
  foreground; a custom value must reach 4.5:1 in light and dark (`test/ui/contrast-status.test.ts`). `StatusBadge` and
  `Notice` have the tones `success` and `warning`; `Notice` then gives `role="status"`, only `error` is `role="alert"`.
- Layers: `z-sticky` < `z-dropdown` < `z-overlay` < `z-modal` < `z-toast` (`--layer-*`,
  `src/core/web/styles/components.css:116-120`).
  A `<dialog>` is in the top layer and needs no z-index; the skip link uses `focus:z-toast`.
- Motion: `duration-fast` (150 ms, also the default of `transition-*`), `duration-normal` (200 ms), `ease-standard` and
  `ease-out` (`--motion-*`, `src/core/web/styles/semantic.css:65-68`); `ease-in` and `ease-in-out` do not exist. With
  `prefers-reduced-motion` the global rule in `src/core/web/styles/index.css` sets every transition to 0 s (none then
  starts) and every animation to 0.01 ms, also when an app sets longer durations. Bare numbers (`z-50`, `duration-200`)
  do not belong in the kit
  (`test/ui/semantic-tokens-3b.test.ts`, AC-15).

### Component tokens

Spec: [app-thema](template/specs/app-thema.md), part A. Shape and color of the first set (Button, the input fields,
Card, Dialog, Table, StatusBadge, Tabs, Notice, Toast) and of Meter and Skeleton come from tokens
`--<component>-<eigenschap>` in `src/core/web/styles/components.css:6-111`, at most ten for button, dialog, card and shell and six for every other
component; the default refers to a semantic token or is a literal value (shadow, border width, image). Classes: via
`@theme inline` where Tailwind has a namespace (`rounded-button`, `shadow-card`, `font-badge`, `px-button-x`,
`max-w-dialog`, `@theme inline` in `src/core/web/styles/index.css`), otherwise `@utility` (`border-button`, `case-button`,
`bg-control`/`text-control`, `border-card-width` because `border-card` is the card color; same file).
`cn()` knows those classes (`src/core/web/ui/cn.ts`), so `px-0` or `rounded-tabs` after them wins.

- An app overrides a component token in `theme.css` on `:root, [data-app-theme]`, not only `:root`: a token with
  `var()` is computed on the element where it is set, and this way it is also computed within a theme on a subtree.
- Lower bounds: `--control-h` stays `max(var(--density-control), 2.75rem)`; the focus ring gets the input token
  `--density-focus-ring` (`semantic.css:62`) with `--focus-ring-width: max(var(--density-focus-ring), 2px)`. A
  color token of a component exists as a pair `--<component>-bg`/`-fg` and reaches 4.5:1
  (`test/ui/contrast-component-tokens.test.ts`).
- `--button-shadow` (on the `primary` variant only) is a highlight and a soft shadow by default. While a button has
  focus, the focus ring replaces the shadow; the shadow is then gone for a moment, the focus ring never
  (`@utility shadow-button` in `src/core/web/styles/index.css`).
- `--button-background-image` (on the `primary` variant at rest; hover shows none) is `none` or a `linear-gradient`
  whose color stops, and the steps between them, keep 4.5:1 against `--primary-foreground`; the contrast test computes
  both. The default is a highlight mixed from `--primary`; a middle-dark `--primary` cannot carry it: set `none`.
- Boxes (`Card`, `Table`, `List`, `Accordion`, tiles, framed sections, empty states) share the card's surface
  (`@utility surface`): inside a card or a dialog they have a 1px border and no shadow. Cards, dialogs, toasts and
  notices have no border by default; high contrast mode draws one.
- `--toast-line-height` (`0px` = no line, the clock still runs), `--toast-line-color` and `--toast-enter-duration`
  (`0ms` = there at once) set the line and the sliding of a message; it slides out in `--motion-normal`.
- `--skeleton-color`, `--skeleton-radius`, `--skeleton-delay` (how long nothing shows) and `--skeleton-duration` (one
  breath from full to faint, `0ms` stands still) set the gray bars (`@utility skeleton-bar` in
  `src/core/web/styles/index.css`). Check the bars in your own colors and set `--skeleton-color` when they are too faint.
- `--font-family-heading` (`semantic.css`, not a component token) sets the typeface of `h1` to `h4`; unset, they
  inherit. The app serves its font files.
- The list with default and computed value is in the section "Componenttokens" (tab Basics) on `/design-system`
  (`src/web/features/design-system/component-tokens.ts`).

Evidence: `test/ui/component-tokens.test.ts` (limit of ten or six, source test per recipe, no `--p-*` as target, baseline of
the tokens), `test/ui/contrast-component-tokens.test.ts`, `test/ui/component-tokens-catalog.test.ts` and
`e2e/app-theme-template.spec.ts` (computed style against the baseline `e2e/fixtures/app-theme-baseline.json`;
template only).

### Rail on the kit

Spec: [app-thema](template/specs/app-thema.md), part B. In `src/core/web/ui` and `src/web/ui` the lint rule
`rails/classes-kit` (`rails/eslint/classes-kit.mjs`, enabled in `eslint.config.js`) reports, per class in `className`,
`cn(…)`, `cva(…)` and a constant read in them: an arbitrary value (`w-[13rem]`, `bg-[var(--x)]`), the form
`border-(--x)`, a hex or oklch color, `!` and `dark:`; also a `style` with a fixed value. Arbitrary variants
(`[&_svg]:size-4`, `data-[state=open]:`) and a `style` with only computed values are allowed. A size the kit needs
becomes a token with a class via `@theme` or `@utility` (such as `w-dialog-modal` and `fill-qr-dark`,
both in `src/core/web/styles/index.css`); an existing violation goes only through the ratchet
(`eslint-suppressions.json`), never through a list in the rule. Deliberately out of reach (the spec names only these
three carriers): classes from another file or a function, `clsx`/`twMerge` directly, `cn`/`cva` under another name,
props such as `xxxClassName` and a `style` from a variable; there review stays the boundary. Evidence:
`test/rails/eslint-classes-kit.test.ts`.

### App themes

Spec: [app-thema](template/specs/app-thema.md), part C. An app theme is a block `[data-app-theme='<name>']` in
`src/web/styles/theme.css` (semantic tokens and component tokens), optionally with a dark block
`[data-app-theme='<name>'][data-theme='dark'], [data-theme='dark'] [data-app-theme='<name>']`. Light/dark stays an
axis of its own: every theme works in both.

- Registry: `src/web/styles/themes.ts` with `defineThemes({ <name>: { label } })` (name in kebab-case,
  `src/core/web/lib/theme-register.ts`). `src/web/main.tsx` passes it to `applyStoredTheme(themes)`; core does not
  import the registry. Registry and blocks must match and a block sets only existing tokens (`test/ui/themes.test.ts`).
- Whole document: `setAppTheme(naam | null, themes)` from `src/core/web/lib/theme.ts` sets `data-app-theme` on `<html>`
  and stores the choice under `app-thema` (separate from `thema` for light/dark); an unknown or removed name falls back
  to no theme. The template ships no picker for end users.
- Part of the app: `<ThemeScope theme="…">` (`src/core/web/ui/theme-scope.tsx`), a `div` with `display: contents`.
  Component tokens are computed again within the scope with the semantic tokens of that theme; semantic tokens that
  the scope theme does not set inherit from the document. A component override of the document theme does not apply
  inside a scope with another theme: there the default from `components.css` and the overrides of the scope theme apply.
  Notifications (`ToastProvider`) are outside every scope and follow the document theme; so does the menu of
  `DropdownMenu`, because it is in `<body>` via a portal (`src/core/web/ui/dropdown-menu.tsx:28`). A `Dialog` stays
  in the scope (native `<dialog>`).
- Text in a theme: every element with `data-app-theme` takes the font and text color of that theme
  (`src/core/web/styles/index.css:224`), so plain text in a `ThemeScope` follows it. A scope paints no background.
- Included: `podium` ("Podium", one field of wine red, flat blocks without shadow, two fonts of its own, one of them for
  h1 to h4), with a light and a dark block (`src/web/styles/theme.css:39`, `src/web/styles/themes.ts:7`). An app removes
  or replaces it; the unit tests require no names, `e2e/app-theme-template.spec.ts` (template only) does count on it.
  Every color pair reaches the contrast in every theme, light and dark (`test/ui/contrast-themes.test.ts`).
- On `/design-system`, above the tabs, is a picker "Theme" that shows the examples in a `ThemeScope` (not
  stored; `<html>` does not change). Without themes in the registry there is no picker.
- On the trial screen (`/design-system/example`), at the end, is a picker that sets the theme of the whole app in this
  browser and shows the themes of the registry (`src/web/features/design-system/app-theme-choice.tsx:8`). It belongs to
  the trial, not to the work screen: do not copy it.

Evidence: `src/core/web/lib/theme-app.test.ts`, `test/ui/themes.test.ts`, `test/ui/contrast-themes.test.ts`,
`src/web/features/design-system/app-theme-choice.test.tsx` and `e2e/app-theme-template.spec.ts` (AC-14, AC-16).

Plan a screen, or adopt a design or house style (HTML file, URL, image or nothing): the skill `design`
(for a design: the sheet `.claude/skills/design/adopt.md`, spec [ontwerp-overnemen](template/specs/ontwerp-overnemen.md)). Without
a reference the existing style stays the base; with a reference,
`node scripts/kit/measure-design.mjs <source> --name <name>` measures screenshots at 375 and 1280 px and the computed
styles (`oklch`, `rem`) into `.runner-output/design/<name>/` (ignored by git; exit code 3 without Chromium).
The translation into tokens and components is in `docs/design/<source>.md`, following
[the template](design/_template.md). Then the reviewer in UX mode (`.claude/agents/reviewer.md`) checks the overview
picture of each changed screen (`checkScreen`, `e2e/support/screen-check.ts`; "Pictures of a screen" in
`docs/golden-path.md`) against the UX checklist (`.claude/review/ux.md`) and against that mapping document.

Evidence: `test/ui/semantic-tokens.test.ts`, `test/ui/semantic-tokens-3b.test.ts`,
`test/ui/contrast-status.test.ts`, `e2e/semantic-tokens.spec.ts`, `e2e/semantic-tokens-motion.spec.ts` and
`e2e/app-theme-template.spec.ts` (AC-6, template only)
(`semantische-tokens/AC-*`).
