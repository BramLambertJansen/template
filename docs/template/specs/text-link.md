---
status: goedgekeurd
namespace: text-link
sjabloon: mini
scope: functionele-ui
---

# TextLink: een tekstlink in de kit

## Doel

Een zelfstandige link binnen de app ("Naar Mijn account", "Terug naar accounts") ziet eruit als een link en volgt de kit,
zodat features geen kale router-`<Link>` zonder opmaak meer gebruiken (review 2026-12-01, `no-text-link-component`,
besluit B6: ja).

## Rollen en wie wat ziet

N.v.t. — een presentatiecomponent zonder eigen rechten; wie de pagina ziet, ziet de link. De route erachter houdt haar
eigen guard. Het catalogusvoorbeeld staat op de bestaande adminroute `/design-system` (R-WEB-08).

## Routes en foutcodes

N.v.t. — geen API-route, permissie, foutcode, migratie, provider of dependency.

## Kopieer de vorm van

- `src/core/web/ui/nav-link.tsx` — interne navigatie via de router met `href` (core kent de getypte routes van de app
  niet), gewone browserafhandeling bij een gewijzigde klik, `target` of `download`. TextLink deelt die klikafhandeling.
- `src/web/features/design-system/page-examples.tsx` — plek en vorm van het catalogusvoorbeeld (`ButtonSection`).

## Acceptatiecriteria

- **text-link/AC-1** — Gegeven `<TextLink href="/account">Naar Mijn account</TextLink>`, wanneer het rendert, dan is er
  precies één link met die toegankelijke naam en `href="/account"`. Toets: `src/core/web/ui/text-link.test.tsx` (nieuw)
- **text-link/AC-2** — Gegeven een gewone linkerklik, dan navigeert de router naar `href` zonder volledige herlaad
  (de standaardactie is voorkomen). De browser handelt de klik zelf af bij Ctrl/Cmd/Shift/Alt, een andere muisknop, elk
  `target` behalve `_self`, of `download`. Een meegegeven `onClick` draait altijd eerst; roept die `preventDefault` aan,
  dan navigeert de router niet. Zelfde gedrag als NavLink, via één gedeelde klikafhandeling.
  Toets: `src/core/web/ui/text-link.test.tsx` (nieuw)
- **text-link/AC-3** — Het recept (`textLinkClasses`) geeft de link een onderstreping (niet alleen kleur, WCAG 1.4.1), de
  focusring van de kit, `inline-flex items-center min-h-control` en `self-start` (rekt niet uit in een flex-kolom).
  Toets: `src/core/web/ui/text-link.test.tsx` (nieuw)
- **text-link/AC-4** — De linkkleur `--primary` haalt 4,5:1 op `--background` en op `--card`, in licht en donker, ook in
  de voorbeeldthema's. Toets: `test/ui/contrast.test.ts`, `test/ui/contrast-themas.test.ts`
- **text-link/AC-5** — TextLink staat in de barrel `src/web/ui/index.ts` en heeft een voorbeeld op `/design-system`
  (vak Acties, `example-text-link`). Toets: `src/web/features/design-system/text-link-example.test.tsx` (nieuw)
- **text-link/AC-6** — In de browser is het voorbeeld op `/design-system` minstens 44 px hoog (gemeten met
  `boundingBox`, R-UI-06) en smaller dan het vak eromheen (rekt niet uit), op 375 en 1280 px. Toets: `e2e/text-link.spec.ts` (nieuw)
- **text-link/AC-7** — De bevestigingspagina van een nieuw e-mailadres toont "Naar Mijn account" als TextLink (onderstreept,
  `href="/account"`). Toets: `src/web/features/account/account-deel2.test.tsx`

## Hergebruik en UX

- Bestaande componenten: de klikafhandeling van NavLink; tokens `--primary`, `--ring`, `min-h-control`. Geen nieuwe token.
- Staten per scherm: n.v.t. — een link heeft geen laad- of foutstaat; hover verdikt de onderstreping.
- Alle zichtbare tekst letterlijk: geen vaste tekst in de component; de aanroeper geeft de linktekst. Catalogus:
  "TextLink" (titel), "Een link naar een andere pagina binnen de app. Voor een actie gebruik je Button." (uitleg),
  "Naar Mijn account" en "Terug naar accounts" (voorbeelden).
- Focusvolgorde en toetsenbord: gewone `<a href>`: Tab bereikt hem, Enter volgt hem; focusring zichtbaar.
- Gebruik: TextLink voor een zelfstandige link naar een pagina, `Button asChild` met een link als het een hoofdactie is,
  NavLink alleen in de navigatie. Deze regel komt in `docs/ui-kit-basics.md`; een fragment in
  `docs/template-changelog.d/`.

## Datawijzigingen (met grants)

N.v.t. — geen tabel of migratie; alleen een webcomponent.

## Open vragen

- **OV-1 ✅ besloten** — Nieuwe component of `link`-variant van Button? Besluit eigenaar (B6, 1 december 2026): een
  TextLink-component via de skill nieuw-component.
- **OV-2** — Ook een lintregel die een kale router-`Link` in `src/web/features` verbiedt? Aanbeveling: niet in deze PR;
  een lintregel is bewaking en valt buiten de UI-scope (R-WORK-18). Als roadmapvoorstel aan de eigenaar.
- **OV-3** — Inline in een lopende zin (zonder 44 px)? Aanbeveling: niet nu; R-UI-06 eist het aanraakdoel. TextLink is een
  zelfstandige link; een inline variant pas bij een concrete app-behoefte.
