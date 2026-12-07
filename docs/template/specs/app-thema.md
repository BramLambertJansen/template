---
status: approved # voorstel | goedgekeurd | vervallen — architect of hoofdsessie zet de status in het voorstel, de merge door de eigenaar is het besluit (ADR 0046); gebouwd volgt uit de AC-dekking (ADR 0104)
namespace: app-thema
---

# App theme: component tokens and multiple themes per app

First of three specs for the setup "Designsystem → Appstyling" (decisions of the owner, 2026-11-15): the design system sets the
base style through variables, an app layer adjusts them. The other two: [schillen](schillen.md) (two shells and own layouts) and
[stijlladder](stijlladder.md) (way of working and enforcement). Follow-up to the specs [semantische-tokens](semantische-tokens.md) and
[klassenrail](klassenrail.md), both built.

Current state: an app only adjusts semantic tokens in `src/web/styles/theme.css` (R-UI-01). That changes color, radius and
font for everything at once; styling one component differently (a squarer button, a card without a shadow) is only possible with a
new variant. And the kit itself still contains sizes outside tokens (for example `md:grid-cols-[16rem_1fr]` in
`src/core/web/ui/app-shell.tsx`), which an app therefore cannot adjust.

Changes R-UI-01 (the component layer also becomes an app layer): the build PR adjusts the rule; this is UI work, not a decision PR, unless
the reviewer marks it as critical.

Build in three parts, each its own PR:

| Part | Content | ACs |
|---|---|---|
| **A — component tokens** | tokens per recipe in `src/core/web/styles/components.css`, recipes converted to them, limit of six per component, contrast test through the tokens, findable in the facts and on `/design-system`, baseline measurement | AC-1 to AC-7, AC-5b, AC-18, AC-19 |
| **B — rail on the kit** | profile `kit` of the lint rule `klassen` in `eslint.config.js` for `src/core/web/ui` and `src/web/ui` | AC-8 to AC-10 |
| **C — themes** | theme registry, `[data-app-theme]`, `ThemeScope`, contrast per theme, theme picker on `/design-system` | AC-11 to AC-17 |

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

- **Nothing is lost** (owner requirement): every token that exists now (`node scripts/kit/feiten.mjs tokens`) keeps its
  name and default value, and what an app sets in `src/web/styles/theme.css` now works the same after the build. The existing
  base tokens in `components.css` (`--control-h`, `--focus-ring-width`, `--focus-ring-offset`, `--layer-*`, `--qr-*`) stay
  as they are.
- Every component in the first set takes shape and color from component tokens `--<component>-<eigenschap>` in
  `src/core/web/styles/components.css`. Every token has a default there: a reference to a semantic token or another
  component token, or a literal value if no semantic token exists for it (shadow, border width `1px`,
  `text-transform: none`, the current maximum width of the dialog). The look without an app theme does not change.
- **Component names**: a fixed list in `test/ui/componenttokens.test.ts`: `button`, `control`, `card`, `dialog`, `table`,
  `badge`, `tabs`, `notice`, `toast`, `shell` (spec [schillen](schillen.md)), plus the existing base groups `focus-ring`,
  `layer` and `qr`, which fall outside the limit of six. `--control-h` counts toward `control`.
- **Source file per component** (which the source test of AC-4 reads): `src/core/web/ui/button-recipe.ts`, `input.tsx` (and the
  other input fields), `card.tsx`, `dialog.tsx`, `table.tsx`, `status-badge.tsx`, `tabs.tsx`, `notice.tsx`, `toast.tsx`.
- **Derived tokens are computed within a partial theme** (owner, 2026-11-24): a custom property with `var()` is computed
  on the element where it is set and is then inherited as a fixed value. That is why the defaults in `components.css` are on
  `:root, [data-app-theme]`, and an app puts its component overrides in `theme.css` on the same selector. That way
  `--control-bg: var(--background)` inside a `ThemeScope` computes with the `--background` of that theme, and the same holds for
  `--control-h: max(var(--density-control), 2.75rem)`.
- An app overrides component tokens in `src/web/styles/theme.css`, in the block `:root, [data-app-theme]` or in a
  theme block (part C) that comes after that block (equal specificity). Primitive tokens (`--p-*`) stay forbidden as a target;
  as a value they are allowed.
- **Classes for the tokens**: where Tailwind has a `@theme` namespace, the token gets a class through `@theme inline`
  (`--radius-button` → `rounded-button`, `--shadow-card` → `shadow-card`, `--font-weight-button`, `--spacing-button-x`,
  `--container-dialog`). For border width and letter case no namespace exists; for those core defines its own classes
  with `@utility` in `src/core/web/styles/` (such as `border-button`, `border-control`, `case-button`) (owner,
  2026-11-24). No new `[…]` or `(…)` value in the kit; existing ones are in the baseline of part B until they are gone.
- **At most six tokens per component** (test). If the need does not fit in six, it is a variant (the [stijlladder](stijlladder.md)).
- **Shared tokens for input**: `Input`, `Select`, `Textarea`, `Combobox`, `DateInput` and `PasswordInput` share one set
  `--control-*` (next to the existing `--control-h`), so that fields stay alike.
- **First set** (OV-1): `button` (radius, font-weight, padding-x, border-width, shadow, text-transform), `control` (h,
  radius, border-width, bg, fg, padding-x), `card` (radius, shadow, border-width, padding-y), `dialog` (radius, shadow,
  max-width), `table` (header-bg, header-fg, row-border, cell-padding-y), `badge` (radius, font-weight), `tabs`
  (indicator-width, radius), `notice` (radius, border-width), `toast` (radius, shadow). `--card-padding-y` replaces the
  current `py-6` in `card.tsx` with the same value. The shell gets its tokens in the spec schillen.
- **What a component token can never do**: a control lower than 44 px (the existing `max()` in `--control-h` stays), a
  focus ring narrower than 2 px, or a color pair below the contrast of R-UI-06. For the focus ring there will be an input token
  as for the height: an app sets `--density-focus-ring`, and `--focus-ring-width: max(var(--density-focus-ring), 2px)`
  (default `2px`, so equal to now). Whoever sets `--focus-ring-width` directly now keeps that working (the token stays),
  but the contrast test fails if the value drops below 2 px. A color token of a component only exists
  as a pair (`--<component>-bg` with `--<component>-fg`); the contrast test computes every pair.
- **Findable**: `node scripts/kit/feiten.mjs tokens` shows per token the layer, the component and the default; the Tokens tab
  on `/design-system` gets a section "Componenttokens" with the same list and the computed value. The JSON form gets those
  fields added; existing fields (`licht`, `donker`, `bron`) stay, and `test/ui/componenttokens-catalogus.test.ts` and `test/scripts/feiten-tokens.test.ts` change along.
- **Baseline measurement**: before part A, the builder records from `main`: (1) every token declaration from
  `src/core/web/styles/primitives.css`, `semantic.css` and `components.css` with its resolved value (light and dark), in
  `test/ui/fixtures/tokens-voor-app-thema.json`; (2) the computed style of every component in the first set, in
  `e2e/fixtures/app-thema-baseline.json` (new) (375 and 1280 px, light and dark, without an app theme and with the style variant from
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
- **Two example themes** (owner, 2026-11-24): the template ships two themes, `strak` ("Strak": squared, no
  shadow) and `zacht` ("Zacht": rounder, softer shadow), with a block in `theme.css` for light and dark. They show how
  a theme works and are the themes the e2e and the contrast test compute with. Without a choice `:root` applies: the default
  look stays the same. An app removes or replaces them.
- **CSS**: a theme is a block `[data-app-theme='<naam>'] { … }` in `src/web/styles/theme.css`, with optionally
  `[data-theme='dark'] [data-app-theme='<naam>'], [data-app-theme='<naam>'][data-theme='dark'] { … }` for dark. Light and
  dark (`data-theme`) stay a separate axis: every theme works in both.
- **Applying**: on the whole document with `setAppTheme(naam | null)` (stored in `localStorage` under `app-thema`, next to the
  existing `thema`; an unknown or removed name falls back to no theme), or on a part of the app with the new
  component `ThemeScope` (`<ThemeScope theme="…">`), which only renders a `div` with `data-app-theme` and `display: contents`.
  That way, for example, a second shell gets its own theme.
- **No picker for end users**: the template ships no theme picker for end users. `/design-system` gets a picker that
  shows the examples in a chosen theme (that page only, not stored).
- **Existing components**: `Select` for the picker on `/design-system`, `TokenSwatch`, `Tabs`. New: `ThemeScope` (reason:
  otherwise putting a theme on a subtree is only possible with a raw `div` and a `data-` attribute in a feature).
- **States per screen**: no data, so no loading, empty or error; the picker switches immediately.
- **All visible text verbatim** (`src/core/web/copy/ui.ts`): picker label "Thema"; first option "Standaard"; section heading
  "Componenttokens"; column headings "Token" / "Component" / "Standaard" / "Waarde".
- **Focus order and keyboard**: the picker is an ordinary `Select` before the tabs; a theme switch does not move the focus.

## Copy the shape of

- `src/core/web/styles/components.css` — layer 3 with `--control-h`: token with a lower bound through `max()`.
- `src/core/web/styles/semantic.css` — `:root` and `[data-theme='dark']` as blocks that the contrast test reads.
- `src/web/styles/theme.css` — the app layer that overrides default values.
- `src/core/web/ui/button-recipe.ts` — one CVA recipe per component.
- `src/core/web/lib/theme.ts` — storing in `localStorage` with a fallback when storage is missing.
- `test/ui/contrast.test.ts` — reading pairs from the CSS and computing them per recipe variant.
- `test/ui/tokens-catalogus.test.ts` — every token findable on `/design-system`.
- `src/web/ui/token-swatch.tsx` — example of a token on `/design-system`.

## Acceptance criteria

**Part A**

- **app-thema/AC-1** — Given no chosen app theme and no style variant, then the computed style of every component in the first
  set equals the baseline measurement in `e2e/fixtures/app-thema-baseline.json` (new) (radius, shadow, weight, padding, border width and
  colors at 375 and 1280 px, light and dark). Test: `e2e/app-thema.spec.ts` (new)
- **app-thema/AC-2** — Given a style variant with `--button-radius`, then every `Button` variant has that radius and no
  other component changes; given a style variant with `--control-radius`, then `Input`, `Select`, `Textarea`, `Combobox`, `DateInput` and
  `PasswordInput` have the same radius. Test: `e2e/app-thema.spec.ts` (new)
- **app-thema/AC-3** — Given a component with more than six tokens in `components.css`, or a token whose prefix
  is not in the list of component names, then the test fails and names the component; the base groups `focus-ring`,
  `layer` and `qr` do not count toward the six. Test: `test/ui/componenttokens.test.ts` (new)
- **app-thema/AC-4** — Given a recipe in the first set, then for the properties from its token list it no longer uses a
  semantic token or fixed class, only the component token (source test on the recipe text). Test: `test/ui/componenttokens.test.ts` (new)
- **app-thema/AC-5** — Given a `theme.css` that sets a component color pair below the contrast limit, then the
  contrast test fails and names the pair; given `--focus-ring-width` directly below 2 px, then the same test fails. Test: `test/ui/contrast-componenttokens.test.ts` (new)
- **app-thema/AC-5b** — Given a style variant with `--density-control: 2rem` or `--density-focus-ring: 1px`, then the computed
  height of a `Button` is 44 px and the focus ring 2 px. `--density-focus-ring` is in `semantic.css`, next to
  `--density-control`. Test: `e2e/app-thema.spec.ts` (new)
- **app-thema/AC-6** — Given `theme.css` with a primitive token (`--p-*`) as the target of an assignment, then the test fails. Test: `test/ui/componenttokens.test.ts` (new)
- **app-thema/AC-7** — Given `node scripts/kit/feiten.mjs tokens --json`, then every component token has `laag`, `component` and
  `standaard`, and every token is in the section "Componenttokens" on `/design-system`. Test: `test/ui/componenttokens-catalogus.test.ts`
- **app-thema/AC-18** — Given a style variant that only sets existing semantic tokens on `:root` (`--radius`,
  `--primary`, `--density-control`, `--font-family-sans`), as an app does in `theme.css` now, then the computed style
  equals the baseline measurement with that same variant. Test: `e2e/app-thema.spec.ts` (new)
- **app-thema/AC-19** — Given the token declarations from the baseline measurement (`test/ui/fixtures/tokens-voor-app-thema.json`, all
  three layers, including `--control-h`, `--focus-ring-*` and `--qr-*`), then every token still exists after the build with the same name
  and the same resolved value, light and dark; the text of the declaration may change (such as
  `--focus-ring-width: max(var(--density-focus-ring), 2px)`, still resolved to `2px`). Test: `test/ui/componenttokens.test.ts` (new)

**Part B**

- **app-thema/AC-8** — Given a file in `src/core/web/ui` or `src/web/ui` with `w-[13rem]`, `grid-cols-[16rem_1fr]`,
  `bg-[var(--x)]`, `border-(--x)`, `text-[#fff]`, `!mt-0`, `dark:bg-card` or `style={{ width: 240 }}`, in `className`, `cn(…)`
  or a CVA recipe, then `rails/klassen-kit` reports every case; `[&_svg]:size-4`, `data-[active=true]:bg-accent` and a `style`
  with only a value computed from props (such as a progress width) are allowed. Test: `test/rails/eslint-klassen-kit.test.ts` (new)
- **app-thema/AC-9** — Given the kit after the build, then the rail gives zero reports in `src/core/web/ui` and `src/web/ui`, or
  every remaining pair (file, line) is in `eslint-suppressions.json` with a roadmap line. Test: `test/rails/eslint-klassen-kit.test.ts` (new)
- **app-thema/AC-10** — Given the existing rule `klassen` for `features/` and `routes/`, then its behavior is unchanged
  (the existing fixtures stay green). Test: `test/rails/eslint-klassen-kit.test.ts` (new)

**Part C**

- **app-thema/AC-11** — Given a theme in the registry without a block in `theme.css`, a block without a registration, or a
  theme block that sets a token that does not exist, then the test fails and names the name. Test: `test/ui/themas.test.ts` (new)
- **app-thema/AC-12** — Given two themes, then the contrast test only passes if every color pair in every theme complies, light
  and dark; a theme that breaks one pair fails with theme, mode and pair in the message. Test: `test/ui/contrast-themas.test.ts` (new)
- **app-thema/AC-13** — Given `setAppTheme('a')`, then `<html>` has `data-app-theme="a"` and the choice is back after a reload;
  `setAppTheme(null)` removes the attribute; a stored name that is not in the registry is ignored and cleared. Test: `src/core/web/lib/theme-app.test.ts` (new)
- **app-thema/AC-14** — Given `ThemeScope` with `zacht` inside a document with `strak`, then components inside it compute
  with the tokens of `zacht` and outside it with those of `strak`, including a `Dialog` that is opened inside the scope; a
  scope theme that only sets a semantic token (`--background`, `--radius`) also changes the derived component tokens
  in the scope; tokens that the scope theme does not set itself inherit from the document; `ThemeScope` adds no box to the layout. Test: `e2e/app-thema.spec.ts` (new)
- **app-thema/AC-15** — Given light and dark, then the existing `ThemeToggle` works unchanged in every theme and the
  key `thema` stays separate from `app-thema`. Test: `src/core/web/lib/theme-app.test.ts` (new)
- **app-thema/AC-16** — Given `/design-system` with the two shipped themes, then the picker shows "Standaard", "Strak"
  and "Zacht", the examples switch along (except notifications, which follow the document theme) and `<html>` does not change. Test: `e2e/app-thema.spec.ts` (new)
- **app-thema/AC-17** — Given a registry without themes (`defineThemes({})`), then the catalogue renders no picker and
  `applyStoredTheme` sets no `data-app-theme`. Test: `src/core/web/lib/theme-app.test.ts` (new)

## Edge cases

| Situation | Behavior |
|---|---|
| `Toaster` (one for the whole app, in `ToastProvider`) and the offline notice (in the shell) are outside a `ThemeScope` in the content | the `Toaster` always follows the theme of the document (spec [schillen](schillen.md), owner 2026-11-24); the offline notice follows the document or the scope around the shell |
| Printing | the light theme, as now; the app theme stays in place |
| A theme sets a token that does not exist | the test of AC-11 fails on the unknown token |
| `localStorage` is missing or refuses | the theme applies until a reload, as with light and dark |
| A font per theme | allowed: `--font-family-sans` is a semantic token; the file is in the app (spec semantische-tokens) |
| An app sets `--focus-ring-width` or `--density-control` now | keeps working; below the lower bound the `max()` or the contrast test stops it (AC-5, AC-5b) |
| An app had component overrides only on `:root` | they work for the whole document; inside a `ThemeScope` they only apply once they are on `:root, [data-app-theme]` (golden path and changelog mention this) |

## Also affects

- `docs/framework.md`: R-UI-01 (component layer is also an app layer, limit of six), R-UI-04 and R-UI-05 (rail also applies to the kit).
- `test/ui/contrast.test.ts`, `test/ui/semantische-tokens-3b.test.ts` and `test/ui/semantische-tokens.test.ts`: changing them is allowed
  because this spec extends the tested behavior; the tester does it and the PR names it (R-TEST-02).
- `src/core/web/styles/index.css` (`@theme inline` for the new classes, `@utility` for border width and letter case),
  `src/core/web/lib/theme.ts` (`defineThemes`, `setAppTheme`), `src/web/main.tsx` (pass the registry),
  `src/web/styles/themes.ts` (new) and `src/web/styles/theme.css` (the two example themes), `scripts/kit/feiten.mjs`
  (tokens section), `eslint.config.js` and `rails/` (new rule; gate paths, owner approval).
- `docs/framework.md` (protected path): the change to R-UI-01 goes past the owner.
- `docs/design-system-catalogue.md`, `docs/ui-kit-basics.md` and the skill `ontwerp-overnemen` (the table "Tokens" in
  `docs/ontwerp/_template.md` gets a column for the layer); `.claude/rules/web.md`. Skill and rules are protected paths.
- `pnpm check:catalogus`, `pnpm ui:check`, the bundle budget (`src/web/bundle-budget.ts`): `themes.ts` and the two theme blocks
  count toward the startup bundle.
- The spec [schillen](schillen.md): the fixture "twee schillen" can use the shipped themes.
- `docs/template-changelog.md`: the example themes are in `src/web/styles/theme.css` and `themes.ts`, the app zone; an app
  that already adjusted `theme.css` gets a conflict on the template merge and decides itself whether to keep the examples.

## Out of scope

- A theme picker for end users and a theme per user on the server.
- A theme that automatically follows the system theme (`matchMedia` is excluded, R-WEB-01).
- Component tokens for every component: only the first set; the rest when there is a trigger, through the stijlladder.
- Shells and layouts (spec schillen); who may take which step (spec stijlladder).

## Test plan

- Part A: first the baseline measurement (token list and computed styles from `main`), then source tests on `components.css` and the
  components, contrast test, e2e against the baseline measurement.
- Part B: table tests for the rail with failing fixtures per forbidden form (R-PRIN-04), then the kit itself.
- Part C: unit tests for the registry and the storage, contrast test per theme, e2e with the two shipped themes.
- `pnpm gate:fast`, `pnpm ui:check`, `pnpm check:catalogus` and `pnpm ratchet` green; result in the PR.

## Open questions

A question without a recommendation (the owner chooses) blocks `goedgekeurd`; a question with a recommendation may stay. `check-docs` counts every line in this section with the warning sign and "open" (also with U+FE0F or a capital letter, also without a bullet).

- **OV-1** — Which components and properties are in the first set. Recommendation: the nine from "Reuse and UX"; they are the
  components a brand style touches first, and each stays below six.
- **OV-2 ✅ decided** — The limit of six component tokens per component is a test, not a convention (owner, 2026-11-15).
- **OV-3 ✅ decided** — Multiple themes per app: the mechanism plus two example themes (owner, 2026-11-15 and
  2026-11-24).
- **OV-7 ✅ decided** — Derived tokens are computed within a partial theme through the selector `:root, [data-app-theme]`; border width
  and letter case through `@utility` in core; shadow and other values without a semantic token as a literal default in
  `components.css` (owner, 2026-11-24).
- **OV-4 ✅ decided** — The UI rail also applies to the template's own kit (owner, 2026-11-15).
- **OV-5** — A theme on a part of the app through `ThemeScope`, next to the whole document. Recommendation: yes; without it an app
  with two shells cannot give each its own look.
- **OV-6** — Whether `bg-[var(--token)]` may stay in the kit. Recommendation: no; every size or color the kit needs gets
  a class through `@theme`, so that the rail does not have to judge an exception on content.
