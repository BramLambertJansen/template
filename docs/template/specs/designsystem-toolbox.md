---
status: approved # #507
namespace: designsystem-toolbox
template: mini
scope: functionele-ui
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
- **designsystem-toolbox/AC-7** — `pnpm check:catalogus` and `test/ui/bundle-budget.test.ts` stay green unchanged; `scripts/kit/` does not change. Test: `src/web/features/design-system/toolbox.test.tsx`
- **designsystem-toolbox/AC-8** — Opening, switching tabs and "Toon" make no extra `/api/` call (design-system/AC-10 stays). Test: `e2e/design-system.spec.ts`
- **designsystem-toolbox/AC-9** — The list with all components has the columns Component, Tabblad, Varianten and Voorbeeld; source path (`src/…/x.tsx`) and import name appear nowhere on the page, and searching for a source path finds nothing (B3). Test: `src/web/features/design-system/component-index.test.tsx`

## Reuse and UX

- **Existing components:** PageHeader, Text, Section, Field, Input, Accordion/AccordionItem, Table*, Button, Tabs. No new component in core.
- **States:** unchanged from spec `design-system` (lazy chunk, RouteError); empty search result: status "0 van {m} componenten" and an empty table.
- **Structure and text verbatim:**
  1. PageHeader "Design system" (existing).
  2. Introduction (Text, muted): "De gereedschapskist van deze app: alle onderdelen en stijlen waarmee schermen worden gebouwd, met live voorbeelden in het echte thema. Alles hier is voorbeelddata; niets wijzigt echte gegevens."
  3. Section "Componentenindex": text "Zoek een onderdeel op naam of variant. Toon opent het juiste tabblad en springt naar het voorbeeld." (replaces the current paragraph); field "Component zoeken" (`q`); status "{n} van {m} componenten". The table is in the Accordion item "Lijst met alle componenten". Columns: Component, Tabblad (label of the tab), Varianten, Voorbeeld (button "Toon {naam}"). Search looks at name and variants. No columns Bron and Hergebruik (B3).
  4. Tabs, label "Onderdelen per soort", search parameter `vak`. Section titles stay as they are now, except the split of "PageHeader en Notice".
- **Tabs, sections and usage sentence:**

| `vak` | Tab | Section — usage sentence |
|---|---|---|
| `basis` | Basis | Tokens — "De basis van het uiterlijk: alle andere onderdelen gebruiken deze waarden." |
| `acties` | Acties | Button — "Voor een actie. Eén primary per scherm; destructive alleen voor iets wat niet terug kan." · Button: busy — "Een knop tijdens een actie die even duurt." · DropdownMenu — "Een paar acties achter één knop, zoals een profielmenu." · DropdownMenu: busy — "Een menu-item tijdens een actie die even duurt." · CopyButton — "Een waarde zoals een adres of code met één klik kopiëren." · Dialog — "Een korte taak die de pagina even onderbreekt." · ConfirmDialog — "Een onomkeerbare actie laten bevestigen; de focus staat op Annuleren." |
| `formulieren` | Formulieren | Form, Field en Input — "Elk formulier gaat via Form; Field geeft label, uitleg en foutmelding." · Textarea, Checkbox en RadioGroup — "Lange tekst, een ja-of-nee-keuze en één keuze uit een paar opties." · Invoervelden: disabled — "Een veld dat nu niet te wijzigen is." · Invoervelden: invalid — "Een veld met een foutmelding." · Input en Select: disabled en invalid — "Uitgeschakeld en ongeldig, met label en gekoppelde fouttekst." · Formulier: toestanden — "Alle toestanden van een formulier: fouten, serverfout, bezig en uitgeschakeld." · Combobox — "Eén keuze uit een lange lijst, met zoeken." · FormComboboxField — "Een Combobox binnen een Form, met validatie." · PasswordInput en DateInput — "Een wachtwoord dat je kunt tonen, en een datum." |
| `meldingen` | Meldingen en status | Notice (new, split off) — "Een melding die op de pagina blijft staan, in vier tonen." · Toast — "Een korte bevestiging na een actie, die vanzelf verdwijnt." · StatusBadge — "De status van een item in een lijst of tabel." · EmptyState en AsyncView — "Wat je toont als er nog niets is." · AsyncView — "Laden, fout, leeg en resultaat op één manier tonen." · RouteError en NotFound — "Foutschermen: iets ging mis, geen toegang, niet gevonden." |
| `gegevens` | Gegevens tonen | Table — "Een eenvoudige tabel met vaste rijen." · DataTable — "Een tabel met zoeken, filteren, sorteren, selecteren en meer laden." · List — "Items onder elkaar, elk met een eigen actie." · DescriptionList — "Kenmerken van één item: term en waarde." · Card — "Een afgebakend blok met titel, inhoud en actie." · Tabs — "Verwante inhoud op één pagina verdelen." · Accordion — "Secundaire inhoud in- en uitklappen." · Gallery — "Afbeeldingen in een raster, met preview." · QrCode — "Een QR-code, bijvoorbeeld om een authenticator-app te koppelen." · RelativeTime — "Een tijdstip ten opzichte van nu, met de volledige datum voor schermlezers en als tooltip." |
| `layout` | Navigatie en layout | Navigatie en layout — "De zijbalk, topbalk, profielmenu en themaschakelaar rondom deze pagina zijn de echte onderdelen; op smalle schermen opent Menu openen de navigatie." · PageHeader (new, split off) — "De kop van elke pagina, met titel en hoofdactie." · Breadcrumbs — "Laat zien waar een pagina in de structuur zit." · CenteredCard — "Een scherm zonder app-layout, zoals inloggen." · Text, Heading, Stack en Inline — "Tekst, koppen en afstand; gebruik deze in plaats van eigen klassen." |
| `patronen` | Patronen | ListToolbar — "Zoeken, filteren en sorteren boven een lijst." · Selectie en bulkacties — "Meerdere rijen kiezen en in één keer verwerken." · Detail bekijken en bewerken — "Een detailpagina die per blok te bewerken is, met een waarschuwing bij weggaan." · Stappenformulier — "Meerstaps-invoer met voortgang, validatie per stap en terugbladeren zonder dataverlies." · Verversen met behoud van inhoud — "Gegevens verversen terwijl de oude inhoud zichtbaar blijft." |

- **Split and focus targets:** the group `example-header` in `example-targets.ts` splits into PageTitle/PageHeader (`example-header`, `layout`) and Notice (new target `example-notice`, `meldingen`). Every group gets the `vak` of its section (Section group: `layout`; Toast and error provider groups: `meldingen`; FormErrorSummary group: `patronen`; TokenSwatch/TypeSample: `basis`).
- **Usage sentence:** only on the page (prop `description`), not in component source code or `component-metadata.ts` (B2). Source path and import name are not on the examples (B3).
- **Focus and keyboard:** like every page in the AppShell; Tabs according to the existing component (arrows move, Enter activates). "Toon {naam}" first sets `vak` (new history step, `q` stays), then focus and scroll to the section through `showExample`. Back in the browser restores the previous tab.
- **Unchanged:** guard, permission `design-system:read`, only example data, no API, lazy chunk, bundle budget, `check:catalogus` and `scripts/kit/`. All panels stay rendered (`hidden`), so that everything stays reachable from `DesignSystemPage`.

## Decisions

Owner (Bram), 2026-11-03: **B1** tabs per kind, the tab in the address bar (`vak`). **B2** a usage sentence per example, only on the page. **B3** source path and import name entirely off the page, also not in the collapsed list; they are only in `feiten.mjs componenten` ([ADR 0048](../adr/0048-ui-catalogus.md), revised in #501). With that the former OV-1 is answered.

## Also affects

- `src/web/routes/_app/design-system.tsx` (`validateSearch` with `vak`); `docs/design-system-catalogue.md` (user docs: tabs, `vak`, usage sentence).
- Spec `design-system` stays valid; this spec supplements it. ADR 0048 was revised in #501 (B3).
- No migration, policy, permission, resource or error code: `check:migrations`, `check:secdef`, `test:db`, `test/security/resources.ts` and the permission test do not apply.

## Out of scope

Usage sentences in the source code or in `feiten.mjs` (later step); new components in core; changes in `scripts/kit/`.

## Test plan

- **Unit:** `src/web/features/design-system/*.test.tsx` (AC-1 to AC-5: order, `vak` fallback, Toon sets tab and focus, accordion on `q`, usage sentence per section) and `src/core/web/ui/section.test.tsx` (`description`, `framed`, default unchanged).
- **E2E:** `e2e/design-system*.spec.ts` (AC-1–AC-3, AC-6, AC-8). Changed existing tests: `e2e/design-system.spec.ts`, `e2e/design-system-coverage.spec.ts`, `e2e/typografie-en-layout.spec.ts`, `e2e/ui-collections.spec.ts`, `e2e/ui-data-display.spec.ts`, `e2e/ui-kit-basics.spec.ts`, `e2e/ui-ux-patterns.spec.ts`, `e2e/input-utilities.spec.ts`, `e2e/semantische-tokens.spec.ts`, `e2e/compound-input-controls.spec.ts` first open the right tab through `?vak=` where they look at a section outside Basis. Reason: tabs hide sections outside the active tab (this spec); the assertions stay, except that the URL check in `e2e/ui-ux-patterns.spec.ts` now also expects `vak=patronen`. For AC-9 (B3), `component-index.test.tsx`, `typografie-examples.test.tsx` and `e2e/design-system.spec.ts` no longer check source path and import name on the page, but that they are absent and that the tab is right.
- **Rails:** `pnpm check:catalogus` and `test/ui/bundle-budget.test.ts` unchanged (AC-7).

## Data changes (with grants)

n/a — no table or migration; the page shows only example data (Also affects).

## Open questions

- **OV-2** — Does the existing hint text per group (`text` in `example-targets.ts`) stay below the button "Toon {naam}"? Recommendation: yes, unchanged; it describes what you can do in the example and is no usage sentence.
