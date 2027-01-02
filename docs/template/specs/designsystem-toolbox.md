---
status: approved # #507
namespace: designsystem-toolbox
template: mini
scope: functional-ui
model: sonnet
---

# Design system as a toolbox for the administrator

## Goal

Make the existing admin page `/design-system` easy to scan: tabs per kind, a usage sentence per example and a collapsed component list.

## Roles and who sees what

Unchanged from spec `design-system`: only admin with MFA through `guard('design-system:read')`; others as described there. Only example data.

## Routes and error codes

n/a — no API route or error code. The screen route `src/web/routes/_app/design-system.tsx` gets, next to `q`, the search parameter `vak`
(one of the tab ids below; unknown or missing: first tab, without an error).

## Copy the shape of

- `src/web/features/design-system/design-system-page.tsx` — existing page, PageHeader and example sections.
- `src/web/features/design-system/component-index.tsx` — search field, status and "Toon" button.
- `src/web/features/design-system/example-targets.ts` — groups with a focus target; every group gets a `vak`.
- `src/core/web/ui/section.tsx` — Section with the optional props `description` and `framed`; existing calls do not change.
- `src/core/web/ui/tabs.tsx` — controlled Tabs (`value`, `onValueChange`); all panels rendered, inactive ones with `hidden`.

## Acceptance criteria

- **designsystem-toolbox/AC-1** — Given an admin with MFA on `/design-system`, then they see in this order: heading "Design system", the introduction, the section "Componentenindex" with a closed list, and tabs "Onderdelen per soort" in the order Basis, Acties, Formulieren, Meldingen en status, Gegevens tonen, Navigatie en layout, Patronen. Test: `src/web/features/design-system/toolbox.test.tsx`
- **designsystem-toolbox/AC-2** — Given `?vak=formulieren`, then Formulieren is active and the other panels are `hidden`; given `?vak=onbekend` or no `vak`, then Basis is active. Choosing another tab puts `vak` in the URL. Test: `src/web/features/design-system/toolbox.test.tsx`
- **designsystem-toolbox/AC-3** — Given each row of the index, when the admin clicks "Toon {naam}", then the tab of that example is active, `vak` is in the URL as a new history step, `q` stays the same and the section of the example has focus. Test: `src/web/features/design-system/toolbox.test.tsx`
- **designsystem-toolbox/AC-4** — Given a non-empty `q` (on opening or while typing), then the Accordion item "Lijst met alle componenten" is open; with an empty `q` on opening it is closed. Test: `src/web/features/design-system/toolbox.test.tsx`
- **designsystem-toolbox/AC-5** — Every section from the table below shows its usage sentence verbatim below the title, with the example in a framed area (`framed`). Test: `src/web/features/design-system/toolbox.test.tsx`
- **designsystem-toolbox/AC-6** — Per tab at 375 and 1280 px, light and dark: `scanAxe` without errors, no horizontal scrolling, no CSP violation; design-system/AC-5 stays. Test: `e2e/design-system.spec.ts`
- **designsystem-toolbox/AC-7** — `pnpm check:catalog` and `test/ui/bundle-budget.test.ts` stay green unchanged; the first build does not change `scripts/kit/` (piece 7 of the design track does, for AC-10). Test: `src/web/features/design-system/toolbox.test.tsx`
- **designsystem-toolbox/AC-8** — Opening, switching tabs and "Toon" make no extra `/api/` call (design-system/AC-10 stays). Test: `e2e/design-system.spec.ts`
- **designsystem-toolbox/AC-9** — The list with all components has the columns Component, Tab, What it is for, Variants and Example; source path (`src/…/x.tsx`) and import name appear nowhere on the page, and searching for a source path finds nothing (B3). Test: `src/web/features/design-system/component-index.test.tsx`
- **designsystem-toolbox/AC-10** — The column "What it is for" shows the `@purpose` line of the component (a dash without one), and searching for a word of that line finds it. Test: `src/web/features/design-system/component-index.test.tsx`

## Reuse and UX

- **Existing components:** PageHeader, Text, Section, Field, Input, Accordion/AccordionItem, Table*, Button, Tabs. No new component in core.
- **States:** unchanged from spec `design-system` (lazy chunk, RouteError); empty search result: status "0 van {m} componenten" and an empty table.
- **Structure and text verbatim:**
  1. PageHeader "Design system" (existing).
  2. Introduction (Text, muted): "The toolbox of this app: all components and styles that screens are built with, with live examples in the real theme. Everything here is sample data; nothing changes real data."
  3. Section "Component index": text "Find a component by name, variant or what it is for. Show opens the right tab and jumps to the example." (replaces the current paragraph); field "Search components" (`q`); status "{n} of {m} components". The table is in the Accordion item "List of all components". Columns: Component, Tab (label of the tab), What it is for (the `@purpose` line), Variants, Example (button "Show {name}"). Search looks at name, purpose and variants. No columns Source and Reuse (B3).
  4. Tabs, label "Components by kind", search parameter `vak`. Section titles stay as they are now, except the split of "PageHeader and Notice".
- **Tabs, sections and usage sentence:**

| `vak` | Tab | Section — usage sentence |
|---|---|---|
| `basis` | Basics | Tokens — "The basis of the appearance: all other components use these values." |
| `acties` | Actions | Button — "For an action. One primary per screen; destructive only for something that cannot be undone." · Button: busy — "A button during an action that takes a moment." · DropdownMenu — "A few actions behind one button, such as a profile menu." · DropdownMenu: busy — "A menu item during an action that takes a moment." · CopyButton — "Copy a value such as an address or code with one click." · Dialog — "A short task that interrupts the page for a moment." · ConfirmDialog — "Have an irreversible action confirmed; the focus is on Cancel." |
| `formulieren` | Forms | Form, Field and Input — "Every form goes through Form; Field gives the label, explanation and error message." · Textarea, Checkbox and RadioGroup — "Long text, a yes-or-no choice and one choice from a few options." · Input fields: disabled — "A field that cannot be changed now." · Input fields: invalid — "A field with an error message." · Input and Select: disabled and invalid — "Disabled and invalid, with label and linked error text." · Form: states — "All states of a form: errors, server error, busy and disabled." · Combobox — "One choice from a long list, with search." · FormComboboxField — "A Combobox inside a Form, with validation." · PasswordInput and DateInput — "A password that you can show, and a date." |
| `meldingen` | Notices and status | Notice (new, split off) — "A notice that stays on the page, in four tones." · Toast — "A short confirmation after an action, which disappears by itself." · StatusBadge — "The status of an item in a list or table." · EmptyState and AsyncView — "What you show when there is nothing yet." · AsyncView — "Show loading, error, empty and result in one way." · RouteError and NotFound — "Error screens: something went wrong, no access, not found." |
| `gegevens` | Data display | Table — "A simple table with fixed rows." · DataTable — "A table with search, filtering, sorting, selection and load more." · List — "Items below each other, each with its own action." · DescriptionList — "Properties of one item: term and value." · Card — "A bounded block with title, content and action." · Tabs — "Split related content within one page." · Accordion — "Expand and collapse secondary content." · Gallery — "Images in a grid, with preview." · QrCode — "A QR code, for example to connect an authenticator app." · RelativeTime — "A moment relative to now, with the full date for screen readers and as a tooltip." |
| `layout` | Navigation and layout | Navigation and layout — "The main menu, profile menu and theme switch around this page are the real components; on a phone the main menu stands at the bottom, and where it does not show Open menu opens it." · PageHeader (new, split off) — "The header of every page, with title and main action." · Breadcrumbs — "Shows where a page sits in the structure." · CenteredCard — "A screen without the app layout, such as signing in." · Text, Heading, Stack and Inline — "Text, headings and spacing; use these instead of your own classes." |
| `patronen` | Patterns | ListToolbar — "Search, filter and sort above a list." · Selection and bulk actions — "Choose several rows and process them in one go." · View and edit details — "A detail page that is edited block by block, with a warning when you leave." · Multi-step form — "Multi-step input with progress, validation per step and going back without losing data." · Refresh that keeps the content — "Refresh data while the old content stays visible." |

- **Split and focus targets:** the group `example-header` in `example-targets.ts` splits into PageTitle/PageHeader (`example-header`, `layout`) and Notice (new target `example-notice`, `meldingen`). Every group gets the `vak` of its section (Section group: `layout`; Toast and error provider groups: `meldingen`; FormErrorSummary group: `patronen`; TokenSwatch/TypeSample: `basis`).
- **Usage sentence:** only on the page (prop `description`), not in component source code or `component-metadata.ts` (B2). Source path and import name are not on the examples (B3).
- **Focus and keyboard:** like every page in the AppShell; Tabs according to the existing component (arrows move, Enter activates). "Toon {naam}" first sets `vak` (new history step, `q` stays), then focus and scroll to the section through `showExample`. Back in the browser restores the previous tab.
- **Unchanged:** guard, permission `design-system:read`, only example data, no API, lazy chunk, bundle budget, `check:catalog` and `scripts/kit/`. All panels stay rendered (`hidden`), so that everything stays reachable from `DesignSystemPage`.

## Decisions

Owner (Bram), 2026-11-03: **B1** tabs per kind, the tab in the address bar (`vak`). **B2** a usage sentence per example, only on the page. **B3** source path and import name entirely off the page, also not in the collapsed list; they are only in `facts.mjs componenten` ([ADR 0048](../adr/0048-ui-catalogus.md), revised in #501). With that the former OV-1 is answered.

## Also affects

- `src/web/routes/_app/design-system.tsx` (`validateSearch` with `vak`); `docs/design-system-catalogue.md` (user docs: tabs, `vak`, usage sentence).
- Spec `design-system` stays valid; this spec supplements it. ADR 0048 was revised in #501 (B3).
- No migration, policy, permission, resource or error code: `check:migrations`, `check:secdef`, `test:db`, `test/security/resources.ts` and the permission test do not apply.

## Out of scope

Usage sentences in the source code or in `facts.mjs` (later step); new components in core; changes in `scripts/kit/`.

## Test plan

- **Unit:** `src/web/features/design-system/*.test.tsx` (AC-1 to AC-5: order, `vak` fallback, Toon sets tab and focus, accordion on `q`, usage sentence per section) and `src/core/web/ui/section.test.tsx` (`description`, `framed`, default unchanged).
- **E2E:** `e2e/design-system*.spec.ts` (AC-1–AC-3, AC-6, AC-8). Changed existing tests: `e2e/design-system.spec.ts`, `e2e/design-system-coverage.spec.ts`, `e2e/typography-and-layout.spec.ts`, `e2e/ui-collections.spec.ts`, `e2e/ui-data-display.spec.ts`, `e2e/ui-kit-basics.spec.ts`, `e2e/ui-ux-patterns.spec.ts`, `e2e/input-utilities.spec.ts`, `e2e/semantic-tokens.spec.ts`, `e2e/compound-input-controls.spec.ts` first open the right tab through `?vak=` where they look at a section outside Basis. Reason: tabs hide sections outside the active tab (this spec); the assertions stay, except that the URL check in `e2e/ui-ux-patterns.spec.ts` now also expects `vak=patronen`. For AC-9 (B3), `component-index.test.tsx`, `typography-examples.test.tsx` and `e2e/design-system.spec.ts` no longer check source path and import name on the page, but that they are absent and that the tab is right.
- **Rails:** `pnpm check:catalog` and `test/ui/bundle-budget.test.ts` unchanged (AC-7).

## Data changes (with grants)

n/a — no table or migration; the page shows only example data (Also affects).

## Open questions

- **OV-2** — Does the existing hint text per group (`text` in `example-targets.ts`) stay below the button "Toon {naam}"? Recommendation: yes, unchanged; it describes what you can do in the example and is no usage sentence.
