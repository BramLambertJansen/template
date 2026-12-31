---
status: approved # #353
namespace: semantische-tokens
---

# Semantic tokens: typography, density, status, layers and motion

## Goal

Extend the three token layers in `src/core/web/styles` with typography, density, status colors, z-index layers and
motion, so that every app gets its own look only via `src/web/styles/theme.css` and component variants, and
make the tokens discoverable via `node scripts/kit/facts.mjs tokens` and `/design-system`.

Trigger: step 3 of the approved plan to strengthen UI work around a token-based component library
(step 1: `docs/template/specs/typografie-en-layout.md`, step 2: `docs/template/specs/klassenrail.md`). The owner (Bram) decided on
2026-10-28 in the project thread:

- the tokens are broad: color, typography, density, status, z-index and motion;
- fonts live in the app itself (woff2 with `@font-face` in the app theme). CSP stays `'self'` and there is no
  Google Fonts CDN. A licence check belongs with it;
- every app gets its own look, but only via theme tokens in `src/web/styles/theme.css` and component variants.
  Features never style on their own; `rails/klassen` already enforces that.

Current state, checked in the code when this spec was written:

- `@theme` in `src/core/web/styles/index.css` resets only color, radius and shadow. Font family, text size and weight
  are Tailwind defaults (`text-sm` … `text-2xl`, `font-medium`, `font-semibold`); `font-bold`, `text-xs` and `text-3xl`
  and larger do exist, but nobody uses them.
- `--control-h` (44 px) is in the component layer (`components.css`) and an app cannot adjust it via the semantic
  layer. The spacing base is the Tailwind default `--spacing`.
- There are no status colors for success or warning. `StatusBadge` has the tones `neutral`, `accent` and
  `destructive`, and `Notice` has `info` and `error`.
- There are fixed z-index values in `combobox.tsx` (`z-50`), `dropdown-menu.tsx` (`z-50`), `toast.tsx` (`z-50`) and
  `app-shell.tsx` (`focus:z-50`, the skip link), and in `src/web/dev/role-switcher.tsx` (`z-40`, `z-50`).
- There are fixed durations in `dialog.tsx` (`duration-200 ease-out`, `backdrop:duration-200`) and in `role-switcher.tsx`
  (`duration-200`). `button-recipe.ts` uses `transition-colors` with the Tailwind default duration.
- `prefers-reduced-motion` is already enforced globally in `index.css`: every animation and transition then lasts 0,01 ms
  (`!important`).
- The CSP (`src/core/api/http/security-headers.ts`) has no `font-src`, so `default-src 'self'` applies. A font
  from the own build loads, an external or `data:` source does not.
- `test/ui/contrast.test.ts` reads `primitives.css`, `semantic.css` and `theme.css`. The test requires exactly three
  StatusBadge tones and does not cover the tones of `Notice`.

## Workflow, lane and mandate

**Route: full** (framework §8). The work adds tokens, component variants (a component API), a facts section and a
catalog part. That falls outside the light boundary.

**No mini spec with `scope: functional-ui`.** That exception covers only `src/core/web/ui` and `src/core/web/copy`
(`isCoreUiSource` in `rails/hooks/lib/functional-ui.mjs`) plus app UI in `src/web/{ui,copy,features,routes}`. The
following paths fall outside it:

| Path | Kind | Consequence |
|---|---|---|
| `src/core/web/styles/*.css` | other core (gate `src/core/**`) | source mandate (`--path`) needed |
| `src/core/web/ui/*.tsx` | core UI (gate) | allowed under the same mandate |
| `src/web/styles/theme.css`, `src/web/dev/role-switcher.tsx` | app code, no gate, no UI source in the sense of ADR 0056 | free in a build PR, not in the functional UI lane |
| `scripts/kit/facts.mjs`, `docs/framework.md`, `.claude/rules/web.md` | safeguards and agent instruction (`voorReview`) | **not** under a mandate: `verifyScopedFile` in `scripts/kit/check-document-status.mjs` refuses every gate path that is not a `protectedSource` ("bewaking blijft beschermd") |
| `test/ui/contrast.test.ts` (existing) | test path (gate) | changing it is allowed, because this spec changes the tested behavior. The tester does it and the PR names it; the diff guard asks for owner review |

No ADR is needed. The three layers and the zone division (ADR 0040) stay, and nothing is weakened (framework §1).

**Order:**

1. **Decision PR**: this spec with status `goedgekeurd` and two records in
   `.claude/decisions.json`. The main session makes those records:

   ```sh
   pnpm docs:decision docs/specs/semantische-tokens.md goedgekeurd --branch claude/tokens-typography-density \
     --path src/core/web/styles/semantic.css --path src/core/web/styles/components.css --path src/core/web/styles/index.css
   pnpm docs:decision docs/specs/semantische-tokens.md goedgekeurd --branch claude/tokens-status-layers-motion \
     --path src/core/web/styles/primitives.css --path src/core/web/styles/semantic.css \
     --path src/core/web/styles/components.css --path src/core/web/styles/index.css \
     --path src/core/web/ui/status-badge.tsx --path src/core/web/ui/notice.tsx --path src/core/web/ui/combobox.tsx \
     --path src/core/web/ui/dropdown-menu.tsx --path src/core/web/ui/toast.tsx --path src/core/web/ui/app-shell.tsx \
     --path src/core/web/ui/dialog.tsx
   ```

   If the content of this spec changes after the merge, the mandate lapses and new records are needed (ADR 0046 point 7).
2. **3a — typography and density** (`claude/tokens-typography-density`, mandate above): AC-1 to AC-8.
3. **3b — status, layers and motion** (`claude/tokens-status-layers-motion`, mandate above): AC-9 to AC-17.
4. **3c — discoverability** (`claude/tokens-discoverability`, **without** a mandate): AC-18 to AC-22. This PR contains
   `scripts/kit/facts.mjs` (and if needed `scripts/kit/facts-text.mjs`), `docs/framework.md` §7 and
   `.claude/rules/web.md`. It is rail work in maintenance mode: the role gate reports "name it in the PR", and the diff guard
   asks for the label `gate-wijziging` with owner review. There is no `src/core/**` in this PR. In this PR, while it is
   still open, the main session sets the spec to `gebouwd` (`pnpm docs:status`, with build evidence).

A split is needed. One PR cannot contain both core under a mandate and `scripts/**`. 3a and 3b are each separately
reviewable, and 3b builds on the `@theme` structure from 3a.

## Roles and who sees what

Nothing changes in authorization. Tokens and components are presentation. The existing guard of `/design-system`
(admins only, ADR 0048) stays in force, and the new examples make no API call.

## Data changes (with grants)

n/a — there is no table, migration, role or policy.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|

n/a — no route, contract, permission or error code. The CSP does not change either.

## Integration

n/a — no external service.

## Design

### Layer 2 — semantic (`semantic.css`; an app overrides in `theme.css`)

The semantic names avoid the Tailwind namespaces (`--font-*`, `--text-*`, `--font-weight-*`). Otherwise
`@theme inline` refers to itself.

| Group | Token (default; light / dark where they differ) |
|---|---|
| Font family | `--font-family-sans`: `'Figtree Variable', ui-sans-serif, system-ui, sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji', 'Segoe UI Symbol', 'Noto Color Emoji'`; `--font-family-mono`: `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace` |
| Text scale | `--type-sm` `0.875rem` / `--type-sm-leading` `1.25rem`; `--type-base` `1rem` / `1.5rem`; `--type-lg` `1.125rem` / `1.75rem`; `--type-xl` `1.25rem` / `1.75rem`; `--type-2xl` `2rem` / `2.25rem` (the others equal the Tailwind values; `2xl` since piece 7) |
| Weight | `--weight-normal` `400`, `--weight-medium` `500`, `--weight-semibold` `600` |
| Density | `--density-control` `3rem` (height of controls), `--density-space` `0.25rem` (spacing base) |
| Status | `--success` `var(--p-green-750)` / `var(--p-green-300)`; `--success-foreground` `var(--p-white)` / `var(--p-zinc-950)`; `--warning` `var(--p-amber-750)` / `var(--p-amber-300)`; `--warning-foreground` `var(--p-white)` / `var(--p-zinc-950)` (OV-2) |
| Motion | `--motion-fast` `150ms`, `--motion-normal` `200ms`, `--motion-ease-standard` `cubic-bezier(0.4, 0, 0.2, 1)`, `--motion-ease-out` `cubic-bezier(0.23, 1, 0.32, 1)` |

### Layer 1 — primitive (`primitives.css`)

New are `--p-green-300` `oklch(0.871 0.15 154.449)`, `--p-green-700` `oklch(0.527 0.154 150.069)`, `--p-amber-300`
`oklch(0.879 0.169 91.605)` and `--p-amber-700` `oklch(0.555 0.163 48.998)` (Tailwind v4 palette, OV-2). Since piece 7 the light `--success` and `--warning` use
`--p-green-750` and `--p-amber-750`, slightly darker, so that they stay readable on the grey page.

### Layer 3 — component (`components.css`)

- `--control-h: max(var(--density-control), 2.75rem)`. An app can make controls larger, but never smaller than the
  touch target of 44 px (framework §7; OV-4).
- Layers: `--layer-sticky` `10`, `--layer-dropdown` `20`, `--layer-overlay` `30`, `--layer-modal` `40`, `--layer-toast`
  `50` (OV-5). `<dialog>` uses the browser's top layer and needs no z-index.

### `@theme inline` (`index.css`)

- Extra resets: `--font-*: initial`, `--font-weight-*: initial`, `--text-*: initial`, `--ease-*: initial`.
- Assignments:
  - `--font-sans`/`--font-mono` → `--font-family-*`; `--default-font-family` and `--default-mono-font-family` too;
  - `--text-{sm,base,lg,xl,2xl}` and `--text-*--line-height` → `--type-*`;
  - `--font-weight-{normal,medium,semibold}` → `--weight-*`;
  - `--spacing` → `--density-space`;
  - `--color-success`, `--color-success-foreground`, `--color-warning`, `--color-warning-foreground`;
  - `--z-index-{sticky,dropdown,overlay,modal,toast}` → `--layer-*`;
  - `--transition-duration-{fast,normal}` → `--motion-*`;
  - `--ease-{standard,out}` → `--motion-ease-*`;
  - `--default-transition-duration` → `--motion-fast` and `--default-transition-timing-function` →
    `--motion-ease-standard`.
- The existing global rule for `prefers-reduced-motion` stays the only guarantee. With `!important` it also wins over an
  app that sets longer durations in `theme.css`. The tokens add no second mechanism.
- Tailwind does not catch bare numbers (`z-50`, `duration-200`) with a reset, because those values do not come from the theme.
  That is why a source test (AC-15) guards that they are no longer in the kit.

### Components (3b)

- `StatusBadge`: the tones `success` (`bg-success text-success-foreground`) and `warning`
  (`bg-warning text-warning-foreground`) come after `destructive`.
- `Notice`: the tones `success` (`border-success bg-background font-medium text-success`) and `warning`
  (`border-warning bg-background font-medium text-warning`) are added, both with `role="status"`. `error` stays
  `role="alert"` and `info` stays unchanged (OV-7).
- Switch to tokens: `combobox.tsx` and `dropdown-menu.tsx` go from `z-50` to `z-dropdown`, `toast.tsx` from `z-50`
  to `z-toast`, and `app-shell.tsx` from `focus:z-50` to `focus:z-toast`. In `dialog.tsx`, `duration-200` and
  `backdrop:duration-200` become `duration-normal` and `backdrop:duration-normal` respectively. In `role-switcher.tsx`,
  `z-40` → `z-overlay`, `z-50` → `z-modal` and `duration-200` → `duration-normal`.
- `cn()` (`tailwind-merge`) stays unchanged. If a merge conflict with the new names turns out to require an
  `extendTailwindMerge` configuration, that is a scope change: the builder then stops and asks.

### Fonts in the app (3a)

- The kit ships one typeface, Figtree (variable, weights 300 to 900, latin and latin-ext, from
  `@fontsource-variable/figtree` 6.0.1, SIL OFL 1.1): files and licence in `src/core/web/styles/fonts/`, `@font-face` in
  `src/core/web/styles/index.css`, first in `--font-family-sans` before the system stack (design track piece 7; this
  replaces OV-1 (a)). No package dependency.
- An app puts woff2 files in `src/web/styles/fonts/`, with `@font-face` in `theme.css` (relative `url()`,
  `font-display: swap`). It overrides `--font-family-sans` and/or `--font-family-mono` with its own family before the
  system stack. Vite includes the file under `/assets/` (with a hash and `immutable` cache, `src/core/api/http/web.ts`).
- Licence: only a font whose licence allows self-hosting and embedding on the web (for example SIL OFL
  1.1 or Apache 2.0). The licence file (`LICENSE*` or `OFL*`) is in the same folder as the woff2 file, and the PR
  names the font, version and licence. AC-7 tests that.

### Discoverability (3c)

- `node scripts/kit/facts.mjs tokens`, next to `componenten`. The section shows per group (color, typography, density,
  layers, motion) every token with:
  - the Tailwind class(es);
  - the default (light/dark);
  - the override from `theme.css`, if there is one;
  - the source as `bestand:regel`.

  A token in `theme.css` that is not in `semantic.css` goes under `onbekend`. `--json` gives the same data. The
  section reads only the CSS files: no Tailwind or TypeScript import (like `test/scripts/facts-lazy.test.ts`).
- On `/design-system` there is a section "Tokens" (`id="example-tokens"`). Two new presentation components in
  `src/web/ui`, exported via `src/web/ui/index.ts`:
  - `TokenSwatch` (`color`: union of all `--color-*` names from `@theme` except `transparent` and `current`) renders a
    swatch with `aria-hidden="true"` and the token name as visible text. Every `color` has a literal example, which
    `check:catalog` requires;
  - `TypeSample` (`size`: `sm` \| `base` \| `lg` \| `xl` \| `2xl`; `weight`: `normal` \| `medium` \| `semibold`;
    `family`: `sans` \| `mono`) shows a text sample.

  Density, layers and motion are in a `DescriptionList` (term = class, value = token and default).
- Docs: `docs/framework.md` §7 names the new resets, the tokens per layer and `facts.mjs tokens`, and
  `.claude/rules/web.md` gets one line: "tokens: `node scripts/kit/facts.mjs tokens`".

## Copy the shape of

- `src/core/web/styles/index.css` — the existing `@theme inline` reset (`--color-*: initial`) and the assignment
  `--color-x: var(--x)`, now also for text, weight, layers and motion.
- `src/core/web/styles/semantic.css` — `:root` plus `[data-theme='dark']` per color token; default via `var(--p-…)`.
- `test/ui/contrast.test.ts` — reading pairs from the CSS and from the recipe text. That way a new tone without enough
  contrast fails, and a proof that a known wrong color fails.
- `test/ui/typography-and-layout.test.ts` — source test for requirements the DOM cannot prove (classes in source files).
- `test/ui/bundle.test.ts` — production build in memory (for CSS output and assets).
- `src/core/web/ui/status-badge.tsx` — CVA recipe with `tone` and `defaultVariants`.
- `src/core/web/ui/notice.tsx` — finite `tone` with a role per kind.
- `src/web/features/design-system/ui-basics-examples.tsx` — example per tone in the section `example-badges`.
- `src/web/features/design-system/example-targets.ts` — location and explanation per kit part.
- `src/web/features/design-system/typography-examples.tsx` — examples with `Section`, `Heading`, `Stack` and `Text`.
- `scripts/kit/facts.mjs` — section `componenten` (lazy import, own text form, `--json`).
- `test/scripts/facts.test.ts` — shape of a test on a facts section.
- `src/core/web/account/accounts/accounts-page.tsx` — golden path (`docs/golden-path.md`, screen). Here only as a reference
  that features use no token classes: unchanged.

## Reuse and UX

- Existing components: `StatusBadge` and `Notice` get variants. No new status component is added next to them. Further
  `Section`, `Heading`, `Stack`, `Inline`, `Text`, `Card` and `DescriptionList` for the token overviews. Only
  `TokenSwatch` and `TypeSample` are new, because color swatches and text sizes are not allowed in features (`rails/klassen`).
- States per screen: n/a. This is presentation without loading, empty, error or busy. The behavior of the existing screens
  does not change. The visual default stays the same, because the default values are equal to the current
  Tailwind values.
- Visible text, verbatim:
  - StatusBadge examples: "Voltooid" (`success`) and "Verloopt binnenkort" (`warning`), next to the existing "Uitgenodigd",
    "Actief" and "Geblokkeerd". The explanation in `example-targets.ts` becomes "Alle vijf toonvarianten naast elkaar.";
  - Notice examples in "PageHeader en Notice": "Wijzigingen opgeslagen." (`success`) and "Je sessie verloopt over 5
    minuten." (`warning`);
  - Tokens section: the title is "Tokens", with the explanation "Kleur, typografie, dichtheid, lagen en beweging uit de tokens; een
    app past ze aan in src/web/styles/theme.css.". The subheadings (`Heading level={3}`) are "Kleur", "Typografie",
    "Dichtheid", "Lagen" and "Beweging". Labels of `TokenSwatch` are the token name (for example "primary"). The text
    of `TypeSample` is "Tekst {size} · {weight}" or "Code {size}" with `family="mono"`;
  - no copy changes in the app; nothing new goes into `src/web/copy`.
- Focus order and keyboard: n/a. The new parts are not interactive and add no tab stop. The skip link
  stays above everything on focus (`focus:z-toast`).

## Acceptance criteria

By "Tailwind compilation" we mean: compiling `src/web/styles/app.css` with `compile()` from `tailwindcss` (an
existing dependency) and the named candidates, or a production build in memory as in `test/ui/bundle.test.ts`.
Every AC id is in the test name.

**3a — typography and density**

- **semantische-tokens/AC-1** — The Tailwind compilation with `font-sans font-mono text-sm text-base text-lg text-xl
  text-2xl font-normal font-medium font-semibold` gives a rule for every class. That rule refers to, respectively,
  `--font-family-sans`, `--font-family-mono`, `--type-*` (with the line-height `--type-*-leading`) and `--weight-*`. Test: `test/ui/semantic-tokens.test.ts`
- **semantische-tokens/AC-2** — The same compilation with `text-xs text-3xl text-9xl font-bold font-light font-thin
  font-serif` gives a rule for none of those classes. `index.css` contains `--font-*: initial`,
  `--font-weight-*: initial` and `--text-*: initial` inside `@theme`. Test: `test/ui/semantic-tokens.test.ts`
- **semantische-tokens/AC-3** — `semantic.css` defines in `:root` every token from the table "Layer 2" for font family,
  text scale, weight and density, with exactly the default value from that table. Test: `test/ui/semantic-tokens.test.ts`
- **semantische-tokens/AC-4** — `src/web/styles/app.css` imports `./theme.css` after the core index. A compilation with a
  fixture theme `:root { --font-family-sans: 'Voorbeeld', sans-serif; --type-base: 1.0625rem; }` puts those declarations in the
  output after those from `semantic.css`, so the app value wins. Test: `test/ui/semantic-tokens.test.ts`
- **semantische-tokens/AC-5** — The compilation with `p-4 gap-2 min-h-control` gives for `p-4` and `gap-2` a value based on
  `--density-space` (for example `calc(var(--density-space) * 4)`), and for `min-h-control` `var(--control-h)`.
  `components.css` defines `--control-h: max(var(--density-control), 2.75rem)`. Test: `test/ui/semantic-tokens.test.ts`
- **semantische-tokens/AC-6** — On `/design-system`, with `theme.css` without an override, the computed `min-height` of a
  `Button` is 48 px (the default `--density-control`; the floor stays 44 px) and the computed `font-size` of `body` is 16 px. That holds in light and dark (Playwright). Test: `e2e/app-theme-template.spec.ts`
- **semantische-tokens/AC-7** — The font guard (in the test as a pure function, applied to `src/**/*.css` and
  `src/web/styles/fonts/`):
  - no CSS file contains `@import url(` or a `url(` with `http:`, `https:` or `//`;
  - every `src` `url()` in a `@font-face` is relative and ends in `.woff2`;
  - every `.woff2` file under `src/web/styles/fonts/` and `src/core/web/styles/fonts/` has in the same folder a file
    that starts with `LICENSE` or `OFL`; the assembled starter holds the kit's two files and licence
    (`test/scripts/starter-manifest.test.ts`). Test: `test/ui/semantic-tokens.test.ts`

  The same function fails on three fixtures: a `@font-face` with `https://fonts.gstatic.com/…`, an `@import url(…)` and
  a `.woff2` without a licence file. `contentSecurityPolicy()` stays unchanged; the existing tests stay unchanged
  and green.
- **semantische-tokens/AC-8** — `pnpm ui:check` (axe and screenshots, light and dark) is green without new or changed
  screenshot baselines in 3a. Test: `e2e/semantic-tokens.spec.ts`

**3b — status, layers and motion**

- **semantische-tokens/AC-9** — `semantic.css` defines `--success`, `--success-foreground`, `--warning` and
  `--warning-foreground` in `:root` and in `[data-theme='dark']`, each as `var(--p-…)`. The Tailwind compilation with
  `bg-success text-success text-success-foreground border-success bg-warning text-warning text-warning-foreground
  border-warning` gives a rule for every class. Test: `test/ui/semantic-tokens-3b.test.ts`
- **semantische-tokens/AC-10** — `test/ui/contrast.test.ts` tests in light and dark:
  - `--success` and `--warning` on `--background` and on `--card` ≥ 4,5:1;
  - `--success-foreground` on `--success` and `--warning-foreground` on `--warning` ≥ 4,5:1. Test: `test/ui/contrast-status.test.ts`

  An extra check proves that the test can fail: `--p-amber-300` on `--p-white` does not reach 4,5:1.
- **semantische-tokens/AC-11** — `StatusBadge` with `tone="success"` has `soft-success`, with `tone="warning"`
  `soft-warning`, with `tone="destructive"` `soft-destructive`: a tint of the status color as surface and the text in
  that color (mixed with `--foreground` for success and warning; `src/core/web/styles/index.css`, piece 7). The badge test in `contrast.test.ts` finds the tones `['neutral',
  'accent', 'destructive', 'success', 'warning']` in that order, and every pair reaches ≥ 4,5:1 in light and dark. (The
  existing assertion on three tones is changed; the PR names the reason.) Test: `test/ui/contrast.test.ts`
- **semantische-tokens/AC-12** — `Notice` with `tone="success"` renders `role="status"` with `border-success` and
  `soft-success`, with `tone="warning"` `role="status"` with `border-warning` and `soft-warning`. `tone="error"` stays
  `role="alert"` with `soft-destructive`, and without `tone` it is `info`, on `--secondary`. The test reads the
  text/surface pairs of every Notice tone from `notice.tsx` and the utilities (tints mixed in oklab, as for StatusBadge)
  and requires ≥ 4,5:1 in light and dark. A new tone
  without a pair makes the test fail. Test: `test/ui/contrast-status.test.ts`
- **semantische-tokens/AC-13** — `components.css` defines the five `--layer-*` tokens with the values from the design,
  strictly ascending: sticky < dropdown < overlay < modal < toast. The compilation with `z-sticky z-dropdown z-overlay z-modal
  z-toast` gives for every class a `z-index` from the matching token. Test: `test/ui/semantic-tokens-3b.test.ts`
- **semantische-tokens/AC-14** — The compilation with `duration-fast duration-normal ease-standard ease-out transition-colors`
  gives durations and easing from `--motion-*`. `transition-colors` uses `--motion-fast` and `--motion-ease-standard`, and the
  compilation with `ease-in ease-in-out` gives no rule (`--ease-*: initial`). Test: `test/ui/semantic-tokens-3b.test.ts`
- **semantische-tokens/AC-15** — A source test on the non-test files in `src/core/web/ui`, `src/web/ui` and
  `src/web/dev` finds no class that matches `z-\d+`, `z-\[`, `duration-\d+`, `duration-\[`, `ease-\[` or `delay-\d+`,
  not even with a prefix like `focus:` or `backdrop:`. It does find:
  - `z-dropdown` in `combobox.tsx` and `dropdown-menu.tsx`;
  - `z-toast` in `toast.tsx` and `focus:z-toast` in `app-shell.tsx`;
  - `duration-normal` and `backdrop:duration-normal` in `dialog.tsx`;
  - `z-overlay`, `z-modal` and `duration-normal` in `role-switcher.tsx`. Test: `test/ui/semantic-tokens-3b.test.ts`
- **semantische-tokens/AC-16** — On `/design-system` the transition of the open sheet dialog (computed
  `transition-duration`) lasts 0,2 s. With `reducedMotion: 'reduce'` (Playwright `emulateMedia`) that duration is ≤ 0,01 ms. Test: `e2e/semantic-tokens-motion.spec.ts`
- **semantische-tokens/AC-17** — On `/design-system` there are StatusBadge "Voltooid" (`success`) and "Verloopt binnenkort"
  (`warning`), and Notice "Wijzigingen opgeslagen." (`success`) and "Je sessie verloopt over 5 minuten." (`warning`).
  `pnpm check:catalog` and `pnpm ui:check` (axe, light and dark) are green. Only the screenshots of the sections
  `example-badges` and "PageHeader en Notice" change. Test: `e2e/semantic-tokens.spec.ts`

**3c — discoverability**

- **semantische-tokens/AC-18** — `node scripts/kit/facts.mjs tokens` gives the groups `kleur`, `typografie`,
  `dichtheid`, `lagen` and `beweging`. Every token from "Layer 2" and the `--layer-*` tokens are in it, with the class, the
  default (light/dark) and the source as `bestand:regel`, for example `--success` with `bg-success`/`text-success` and
  `--layer-dropdown` with `z-dropdown`. `--json` contains the same tokens. An unknown section names `tokens` in "Choose from". Test: `test/scripts/facts-tokens.test.ts`
- **semantische-tokens/AC-19** — With a fixture root in which `theme.css` overrides `--primary` and `--density-control` and
  also contains `--primairy`, `tokens` shows the app value for `--primary` and `--density-control`, and `--primairy` is under
  `onbekend`. The section imports no `tailwindcss`, `typescript` or `catalog.mjs` (as in
  `test/scripts/facts-lazy.test.ts`). Test: `test/scripts/facts-tokens.test.ts`
- **semantische-tokens/AC-20** — The section "Tokens" on `/design-system` has:
  - a `TokenSwatch` for every `--color-*` name from `@theme` (except `transparent` and `current`): a test compares
    that set with the `color` union and with the examples;
  - a `TypeSample` for every `size`, every `weight` and `family="mono"`;
  - a `DescriptionList` with the classes `min-h-control`, `z-sticky` … `z-toast`, `duration-fast`, `duration-normal`,
    `ease-standard` and `ease-out`. Test: `test/ui/tokens-catalog.test.ts`

  `pnpm check:catalog` is green.
- **semantische-tokens/AC-21** — `TokenSwatch` and `TypeSample` are in `src/web/ui/kit.ts`. The swatch of `TokenSwatch`
  has `aria-hidden="true"` and the token name is visible text. `TypeSample` with `family="mono"` has `font-mono`, and
  with `size`/`weight` exactly the classes `text-{size}` and `font-{weight}`. `pnpm ui:check` (axe, light and dark) is
  green. Test: `src/web/ui/token-swatch.test.tsx`
- **semantische-tokens/AC-22** — `pnpm lint` (incl. `rails/klassen`), `pnpm typecheck`, `pnpm test:unit` and
  `pnpm ratchet` are green. Features and routes use no `TokenSwatch`/`TypeSample` outside
  `src/web/features/design-system`; a source test proves that. Test: `src/web/features/design-system/token-components-usage.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| App sets `--density-control: 2rem` in `theme.css` | `--control-h` stays 2,75 rem (`max()`); the touch target stays 44 px | n/a |
| App sets `--density-space: 0.2rem` | all spacings and spacing sizes scale along; contrast and touch target do not change | n/a |
| App sets `--motion-normal: 600ms` | normal becomes slower. With `prefers-reduced-motion` no transition starts (0 s, so ≤ 0,01 ms) and an animation lasts 0,01 ms (global `!important` rule) | n/a |
| App chooses its own `--success`/`--warning` with too little contrast | `test/ui/contrast.test.ts` fails (it reads `theme.css`) | n/a |
| woff2 smaller than 4 KB | Vite would inline it as `data:` and the CSP blocks that. In practice a woff2 is larger; the docs name the limit. `vite.config.ts` does not change | n/a |
| Font does not load (network) | `font-display: swap` and the system stack as fallback | n/a |
| External font URL or CDN `@import` | AC-7 fails | n/a |
| Someone uses `z-50` or `duration-300` in the kit | AC-15 fails (a reset cannot keep bare numbers out) | n/a |
| Use of `text-xs`/`font-bold` | no CSS rule: the class does nothing. There is no use now (checked) | n/a |
| `tracking-tight`, `leading-none` | stay Tailwind defaults (out of scope, OV-8) | n/a |

## Also affects

- `test/ui/contrast.test.ts` (existing test changed in 3b, with the reason in the PR). Further `pnpm check:catalog`,
  `pnpm ui:check` (axe and screenshots), `pnpm typecheck`, `pnpm lint` (`rails/klassen`), `pnpm test:unit`, `pnpm ratchet`
  and `pnpm check:docs-drift`. The docs go along in the same PR.
- Docs: in 3a and 3b `docs/ui-kit-basics.md`, with a section "Theme and tokens": which tokens an app overrides, how to
  self-host fonts and the licence requirement, references as `bestand:regel`. In 3c `docs/framework.md` §7 and
  `.claude/rules/web.md`. Every PR gets a line under Unreleased in `CHANGELOG.md`.
- Safeguards: `scripts/kit/facts.mjs` (3c, without a mandate, diff guard and owner review).
- Not affected: `check:migrations`, `check:secdef`, `test:db`/policies, `test/security/resources.ts`, permission tests and
  the CSP tests. There is no table, route, permission or header change.

## Out of scope

- A lint rail that forbids bare `z-*`/`duration-*` in the kit (in this spec the source test AC-15 does that; a rail is
  a separate PR).
- Tokens for `leading-*`/`tracking-*`, breakpoints, container widths, shadows (already reset) and animations
  (`animate-*`).
- New `Text` variants (`success`/`warning` tone, larger sizes, mono). `TypeSample` is only for the catalog.
- Changes to `vite.config.ts` or the CSP. (The kit ships a typeface since piece 7, see "Fonts in the app".)
- Changes to `AGENTS.md` and `CLAUDE.md`.

## Test plan

- **Tester (before every build PR, test paths only):**
  - 3a: `test/ui/semantic-tokens.test.ts` for AC-1 to AC-5 and AC-7 (Tailwind compilation and source reading, with the
    fixtures), and an e2e test in `e2e/semantic-tokens.spec.ts` for AC-6;
  - 3b: additions in `test/ui/contrast.test.ts` (AC-10, AC-11, AC-12; the changed badge assertion is named with its reason
    in the PR) and in `test/ui/semantic-tokens.test.ts` (AC-9, AC-13 to AC-15). Component tests next to `status-badge.tsx` and
    `notice.tsx` (AC-11, AC-12) and e2e for AC-16 and AC-17;
  - 3c: `test/scripts/facts-tokens.test.ts` (AC-18, AC-19), a component test next to `src/web/ui/token-swatch.tsx` and
    `src/web/ui/type-sample.tsx` (AC-21), and a test in `src/web/features/design-system/` (AC-20, AC-22).
- Tests compile and fail on their assertions before the build. AC-8, AC-17 and AC-21 prove `pnpm ui:check` and
  `pnpm check:catalog` in the build PR.
- Reviewer per PR on `git diff origin/main...HEAD`. The owner merges.

## Decisions

The owner adopted all recommendations below on 2026-10-28 (OV-1 to OV-9). The chosen option is always
the recommendation.

- **OV-1** — Which font applies by default in the template? Options: (a) the system stack without a font file, (b) a
  shipped OFL font (for example Inter and JetBrains Mono as woff2 in `src/web/styles/fonts/`).
  Recommendation: (a). That gives no binary files, no licence management in the template and no growth of the
  CSS budget; every app chooses its own font, as decided. Replaced on design track piece 7: the kit ships Figtree.
- **OV-2** — Concrete status colors. Recommendation: `--success` green-700 (light) / green-300 (dark) and `--warning`
  amber-700 / amber-300, with white (light) / zinc-950 (dark) as foreground. Computed from sRGB: approx. 5,0:1 as text on white
  and as white on the surface; in dark well above 10:1. That way the same token works as text (Notice) and as surface (StatusBadge).
  Since design track piece 7 in light green-750 / amber-750, because the page is grey and AC-10 also holds there.
- **OV-3** — Text scale and weights. Recommendation: only what is used now (`sm`, `base`, `lg`, `xl`, `2xl`;
  `normal`, `medium`, `semibold`), with the current Tailwind values. `text-xs`, `text-3xl` and larger, and `font-bold`
  disappear. An app that needs more proposes a variant.
- **OV-4** — May density make controls smaller than 44 px? Recommendation: no. Framework §7 requires a touch target of
  44 px, and `max()` secures that in CSS. "Compact" is possible via `--density-space`.
- **OV-5** — Values and names of the layers, and the skip link. Recommendation: sticky 10, dropdown 20, overlay 30, modal 40,
  toast 50, and the skip link on `z-toast` (the highest layer). A separate layer `skip-link` is also possible, but has no second
  user now. `sticky` has no user in the kit yet; it stays for apps (fixed table headers).
- **OV-6** — Durations and easing. Recommendation: `fast` 150 ms (the current default of `transition-colors`) and `normal`
  200 ms (dialog, role switcher). `standard` = `cubic-bezier(0.4, 0, 0.2, 1)` and `out` = `cubic-bezier(0, 0, 0.2, 1)`
  (the current `ease-out`). No `slow` without a user.
- **OV-7** — Which role does `Notice` get for `warning`? Recommendation: `role="status"`. Only `error` interrupts the
  screen reader (`alert`); a warning does not call for an immediate interruption.
- **OV-8** — Should `leading-*` and `tracking-*` also be reset? Recommendation: not now. `leading-none` and
  `tracking-tight` stay Tailwind defaults; a next step can add them as tokens if an app needs that.
- **OV-9** — Split and branch names. Recommendation: decision PR, then 3a, 3b and 3c as in "Workflow, lane and mandate",
  with the branch names as the records bind them. A different branch name requires a new record.

## Open questions

n/a — no open questions; OV-1 to OV-9 are decided, see Decisions.
