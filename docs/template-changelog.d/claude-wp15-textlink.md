---
soort: toegevoegd
---

- Kitcomponent `TextLink` (spec `text-link`, `src/core/web/ui/text-link.tsx`): een zelfstandige link binnen de app,
  onderstreept, met focusring en 44 px aanraakdoel, via de router. Voorbeeld op `/design-system` (vak Acties); de
  bevestigingspagina van een nieuw e-mailadres gebruikt hem. NavLink en TextLink delen de klikafhandeling
  (`src/core/web/ui/internal-link.ts`), zonder gedragswijziging van NavLink.

### Bij een update

- Een kale router-`<Link>` in een feature van de app kun je vervangen door `TextLink` uit `src/web/ui/index.ts` met
  `href` in plaats van `to`; een hoofdactie blijft `Button asChild`.
