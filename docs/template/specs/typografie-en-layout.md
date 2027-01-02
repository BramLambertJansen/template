---
status: approved # #347
namespace: typografie-en-layout
template: mini
scope: functional-ui
---

# Typography and layout components

Light fixes without a mini spec; a mini spec shortens the document, not the roles — route and roles: framework §8 (ADR 0058).

## Goal

Add `Text`, `Heading`, `Stack` and `Inline` to the kit, so that `features/` takes typography and color from components
instead of from utility classes, and move the three existing deviations onto them.

The owner (Bram) chose this work on 2026-10-28 in the project thread, as step 1 of the plan to strengthen the UI agent
with a token-based library. Follow-up steps (new tokens, a lint rail that forbids typography and color classes in
`features/`) are separate PRs and fall outside this spec.

Trigger: framework §7 and `.claude/rules/web.md` prescribe that `features/` uses only layout classes and that
color and typography come from components, and refer to `Stack`/`Inline`, but those components do not exist.
As a result there are now typography classes in features:

- `src/core/web/account/own-account/sessions-section.tsx` (`SessionRow`): `font-medium` on the device name and
  `ml-2 text-muted-foreground` on the label "Dit apparaat";
- `src/core/web/account/accounts/accounts-page.tsx`: `text-sm text-muted-foreground` on the `aria-live` line
  "… accounts getoond.".

The lint rail can only come once these components exist. `Container` from `.claude/rules/web.md` is not built in this
PR; `.claude/rules/web.md` and `docs/framework.md` stay unchanged (agent instructions and safeguards fall outside
the functional UI lane, ADR 0056). A later PR with a mandate brings those texts in line.

## Roles and who sees what

No change. The components are presentation and decide no authorization. The existing guard of `/design-system`
still applies; the examples use only fixed, fictional text and make no API call.

## Routes and error codes

n/a — no route, permission, API contract, error code, migration or dependency. Only kit components, one existing
web component (`Section`), two existing feature screens, the catalog and user documentation.

## Design

All four new in `src/core/web/ui/` (`text.tsx`, `heading.tsx`, `stack.tsx`, `inline.tsx`), each with a CVA recipe on
existing Tailwind/theme classes, exported through `src/web/ui/index.ts`. No new tokens, no new CSS variables.
`className` goes through `cn()` after the recipe, as with `StatusBadge`.

| Component | Props (default) | Classes per variant |
|---|---|---|
| `Text` | `as`: `'p'` \| `'span'` \| `'div'` (`'p'`); `size`: `'sm'` \| `'base'` (`'base'`); `tone`: `'default'` \| `'muted'` (`'default'`); `weight`: `'normal'` \| `'medium'` (`'normal'`); other native props of the chosen element pass through (e.g. `aria-live`, `id`) | size: sm → `text-sm`, base → `text-base`; tone: default → `text-foreground`, muted → `text-muted-foreground`; weight: normal → `font-normal`, medium → `font-medium` |
| `Heading` | `level`: `2` \| `3` \| `4` (mandatory; no default); optional `id`; `children` | renders `h2`/`h3`/`h4`; 2 → `text-xl`, 3 → `text-lg`, 4 → `text-base`; all levels `font-heading` (`--heading-font-weight`, by default semibold; spec [app-thema](app-thema.md), part F). `h1` stays reserved for `PageTitle` (the type does not allow `1`) |
| `Stack` | `gap`: `'xs'` \| `'sm'` \| `'md'` \| `'lg'` \| `'xl'` (`'md'`); `as`: `'div'` \| `'section'` \| `'ul'` \| `'ol'` (`'div'`); native props pass through | base `flex flex-col`; gap: xs → `gap-1`, sm → `gap-2`, md → `gap-4`, lg → `gap-6`, xl → `gap-8` |
| `Inline` | `gap`: same scale (`'sm'`); `align`: `'start'` \| `'center'` \| `'baseline'` (`'center'`); `justify`: `'start'` \| `'between'` \| `'end'` (`'start'`); native `div` props pass through | base `flex flex-row flex-wrap`; gap as `Stack`; align: start → `items-start`, center → `items-center`, baseline → `items-baseline`; justify: start → `justify-start`, between → `justify-between`, end → `justify-end` |

`Section` (`src/core/web/ui/section.tsx`) renders its title from now on with `<Heading level={2} id={id}>`. The element (`h2`),
the classes (`text-xl font-heading`), the `useId` link with `aria-labelledby` and the `landmark` behavior stay the same.

Feature places:

- `SessionRow`: the cell becomes `<Inline gap="sm">` with `<Text as="span" weight="medium">{apparaat}</Text>` and, only for
  the current session, `<Text as="span" tone="muted">{texts.current}</Text>`; `ml-2` is dropped (spacing through `Inline`).
- `accounts-page.tsx`: the status line comes from `PagedView` (spec [page-buttons](page-buttons.md)).

## Copy the shape of

- `src/core/web/ui/status-badge.tsx` — CVA recipe with `defaultVariants`, `VariantProps`, `cn()` and passed-through native props.
- `src/core/web/ui/notice.tsx` — finite `tone` variant on existing tokens, documented in the catalog.
- `src/core/web/ui/page-title.tsx` — heading semantics; `Heading` takes over the style, not the `h1` level.
- `src/core/web/ui/section.tsx` — the title link (`useId`, `aria-labelledby`) that must stay the same with `Heading`.
- `src/core/web/ui/section.test.tsx` — shape of the accessibility test for the section.
- `src/core/web/ui/empty-state.test.tsx` — shape of a unit test for a kit component.
- `src/web/features/design-system/ui-basics-examples.tsx` — examples per component and variant on `/design-system`.
- `src/web/features/design-system/example-targets.ts` — location and explanation per kit part in the catalog.
- `src/core/web/account/accounts/accounts-page.tsx` — golden path (`docs/golden-path.md`, screen); is itself adjusted here.

## Acceptance criteria

Unit and component tests next to the code (`*.test.tsx`), with the AC id in the test name.

- **typografie-en-layout/AC-1** — Given `Text` without props, then it renders a `p` with `text-base`, `text-foreground`
  and `font-normal`. With `as="span"` and `as="div"` it renders exactly that element (no `p`).
  Test: `src/core/web/ui/text.test.tsx`
- **typografie-en-layout/AC-2** — Given `Text`, then every variant yields exactly its class: `size="sm"` → `text-sm`
  (and no `text-base`), `tone="muted"` → `text-muted-foreground` (and no `text-foreground`), `weight="medium"` →
  `font-medium` (and no `font-normal`). Test: `src/core/web/ui/text.test.tsx`
- **typografie-en-layout/AC-3** — Given `Text` with `aria-live="polite"`, `id` and `className`, then `aria-live` and
  `id` are on the rendered element and `className` is added next to the recipe classes.
  Test: `src/core/web/ui/text.test.tsx`
- **typografie-en-layout/AC-4** — Given `Heading` with `level` 2, 3 and 4, then it renders `h2`, `h3`, `h4` respectively
  (role `heading` with `level` 2/3/4), with `text-xl`/`text-lg`/`text-base` and always `font-heading`; a given `id`
  is on the heading element. `level={1}` and a missing `level` are a type error (`pnpm typecheck`; a
  `// @ts-expect-error` line in the test proves that). Test: `src/core/web/ui/heading.test.tsx`
- **typografie-en-layout/AC-5** — Given `Stack` without props, then it renders a `div` with `flex flex-col gap-4`; every
  `gap` (xs, sm, md, lg, xl) gives `gap-1`/`gap-2`/`gap-4`/`gap-6`/`gap-8`; `as="section"`, `"ul"` and `"ol"` render that
  element; native props (e.g. `aria-label`) pass through. Test: `src/core/web/ui/stack.test.tsx`
- **typografie-en-layout/AC-6** — Given `Inline` without props, then it renders a `div` with `flex flex-row flex-wrap
  gap-2 items-center justify-start`; every `gap`, `align` (start, center, baseline) and `justify` (start, between, end)
  gives the class from the design table and not that of the default. Test: `src/core/web/ui/inline.test.tsx`
- **typografie-en-layout/AC-7** — Given `Section title="Dialog"`, then there is an `h2` with text "Dialog" and classes
  `text-xl font-heading`, the region can be found by name "Dialog" and `aria-labelledby` refers to the `id` of that
  `h2`; with `landmark={false}` `aria-labelledby` is absent (as now). The existing `section.test.tsx` stays green unchanged.
  Test: `src/core/web/ui/section-heading.test.tsx`
- **typografie-en-layout/AC-8** — Given the session table with a current session, then the row shows the device name and
  "Dit apparaat" as separate text, and the JSX of `sessions-section.tsx` no longer holds a `font-*`, `text-*` or `ml-*`
  class; the existing tests on "Dit apparaat" (`account-part2.test.tsx`, `e2e/own-account-part2.spec.ts`)
  stay green unchanged. Test: `src/core/web/account/own-account/sessions-typography.test.tsx`
- **typografie-en-layout/AC-9** — Given the account list with results, then the range of `PagedView` is a `role="status"`
  with "Loading…" or "1 to 2 of 2" in the language of the app (since spec [page-buttons](page-buttons.md)), and
  `accounts-page.tsx` uses `PagedView` and contains no `text-sm` or `text-muted-foreground`.
  Test: `src/web/accounts-status-line.test.tsx`, `test/ui/typography-and-layout.test.ts`
- **typografie-en-layout/AC-10** — `Text`, `Heading`, `Stack` and `Inline` are in `src/web/ui/index.ts`, each has a
  reachable example on `/design-system` with every finite string variant, and `pnpm check:catalog` is green. `Heading`
  shows all three levels (numeric variant; not enforced by the catalog, but by the component index test or an
  example test). Test: `src/web/features/design-system/typography-examples.test.tsx`
- **typografie-en-layout/AC-11** — `pnpm ui:check` (axe on `/design-system`, light and dark) is green with the new
  examples. `test/ui/contrast.test.ts` already covers `--muted-foreground` on `--background` and on `--card`; no
  new contrast row is added, because `Text` introduces no new color pair. Test: `e2e/typography-and-layout.spec.ts`

## Reuse and UX

- Existing components: `Section`, `Card`/`CardContent` (background for the muted example on a card), `TableCell`,
  `StatusBadge` as a shape example; `PageTitle` stays the only `h1`. No new component besides these four.
- States: n/a — pure presentation, no loading/empty/error/busy. The existing states of the account list and the
  session table stay unchanged (same `AsyncView`, same texts).
- Visible text in the feature screens: unchanged ("Dit apparaat"; the status line of the account list is now the range of
  spec [page-buttons](page-buttons.md)); no new copy in `src/web/copy`.
- Example texts on `/design-system`, literally:
  - section title "Text, Heading, Stack en Inline", explanation in `example-targets.ts`: "Typografie en afstand uit componenten:
    tekstgrootte, toon en gewicht, koppen per niveau en verticale of horizontale stapels.";
  - `Text`: "Standaardtekst in de basisgrootte.", "Kleine tekst.", "Gedempte toelichting.", "Nadruk met medium gewicht.",
    "Tekst in een span." (`as="span"`), "Tekst in een div." (`as="div"`), and "Gedempte toelichting op een kaart." in a `Card`;
  - `Heading`: "Kop van niveau 2", "Kop van niveau 3", "Kop van niveau 4" (inside the section, so that the heading order
    under the `h2` of the section is correct; axe `heading-order`);
  - `Stack`: per gap a stack with "Eerste", "Tweede", "Derde" and the label "Afstand xs" … "Afstand xl"; one `as="ul"`
    and one `as="ol"` example with the same three items, and one `as="section"` with `aria-label="Voorbeeldsectie"`;
  - `Inline`: the same three items per gap, per align (with a `StatusBadge` "Concept" next to text for `baseline`) and
    per justify, with labels "Uitlijning start/center/baseline" and "Verdeling start/between/end".
- Focus order and keyboard: n/a — the components are not interactive, add no tab stop and do not change the
  existing focus order of either screen.
- User documentation: short section "Typography and layout" in `docs/ui-kit-basics.md` (when `Text`/`Heading`/
  `Stack`/`Inline`, a reference to the source instead of copied code, `h1` only through `PageTitle`) and a line
  under Unreleased in `CHANGELOG.md`.

## Also affects

- `pnpm check:catalog` (ADR 0048), `pnpm ui:check`, `pnpm typecheck`, `pnpm lint`, unit/component tests and
  `pnpm check:docs-drift` (docs in the same PR).
- Not affected: `check:migrations`, `check:secdef`, `test:db`/policies, `test/security/resources.ts`, permission tests —
  no table, route or permission.

## Data changes (with grants)

n/a — no table or migration; only kit components, two existing screens and the catalog.

## Open questions

None — the design choices were recorded by the main session based on the owner's choice of 2026-10-28; the
merge by the owner is the decision (ADR 0046).
