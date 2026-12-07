---
status: goedgekeurd
namespace: web-kit-correctheid
sjabloon: mini
scope: functionele-ui
---

# Correctheid van de web-kit: één main, fouten in ConfirmDialog, behouden lijsten

## Doel

Herstel vier fouten uit de review van 1 december 2026 (WP14, `docs/reviews/2026-12-01-solidificeren-bevindingen.md`:
`nested-main-in-shell`, `confirmdialog-error-handling-per-caller`, `infinite-list-error-wipes-table`,
`hardcoded-dutch-in-core-ui`), zodat een agent het juiste patroon uit de kit krijgt in plaats van het per scherm te
herontdekken.

## Rollen en wie wat ziet

Alle bestaande gebruikers van de betrokken schermen; geen wijziging in rechten.

## Routes en foutcodes

N.v.t. — bestaande componenten en schermen, geen nieuwe API, permissie of foutcode.

## Kopieer de vorm van

- `src/core/web/ui/shell-frame.tsx` — `InsideFrameContext` bestaat al; `useInsideFrame()` leest hem.
- `src/core/web/ui/async-view.tsx` — de foutweergave met `ErrorReference` en "Opnieuw proberen".
- `src/web/features/accounts/account-status-dialog.tsx` — de enige aanroeper die het juist deed (fout in de dialoog).

## Acceptatiecriteria

- **web-kit-correctheid/AC-1** — Gegeven een ingelogde gebruiker binnen de schil (`_app`), wanneer de guard weigert
  (`/design-system` als user) of het scherm een CenteredCard gebruikt (`/email-bevestigen`), dan staat er precies één
  main op de pagina. Toets: `src/web/routes.test.tsx`
- **web-kit-correctheid/AC-2** — Gegeven NotFound of CenteredCard binnen een ShellFrame, dan renderen ze een div (en
  CenteredCard zonder `min-h-dvh` en `bg-muted`); zonder frame blijven ze een eigen main. Toets:
  `src/core/web/ui/inside-frame.test.tsx`
- **web-kit-correctheid/AC-3** — Gegeven ConfirmDialog met `error`, dan staat in de dialoog een Notice (`role="alert"`)
  met de tekst bij de foutcode en, bij een serverfout met requestId, de foutreferentie; met `error` null geen melding.
  Toets: `src/core/web/ui/confirm-dialog-error.test.tsx`
- **web-kit-correctheid/AC-4** — Gegeven een fout in een open ConfirmDialog, wanneer de dialoog sluit en weer opent
  zonder dat de ouder de mutatie reset, dan is de oude fout weg; een nieuwe fout verschijnt weer. Toets:
  `src/core/web/ui/confirm-dialog-error.test.tsx`
- **web-kit-correctheid/AC-5** — Gegeven `errorMessage` die voor een verwachte fout een tekst geeft, dan toont de dialoog
  die tekst; geeft hij `undefined`, dan de tekst bij de foutcode. Toets: `src/core/web/ui/confirm-dialog-error.test.tsx`
- **web-kit-correctheid/AC-6** — Gegeven een oneindige query waarvan een volgende pagina faalt, dan blijven de geladen
  rijen staan met eronder een alert "Meer laden is niet gelukt." plus de fouttekst, de foutreferentie en "Opnieuw
  proberen", dat alleen die pagina ophaalt (`fetchNextPage`); met `refresh` staat de fout in de bestaande verouderd-melding
  (resource-generator/AC-6), en ook haar "Opnieuw proberen" haalt alleen die pagina op; faalt de eerste pagina, dan blijft
  de gewone foutweergave.
  Toets: `src/core/web/ui/async-view-next-page.test.tsx`
- **web-kit-correctheid/AC-7** — Gegeven `/bestanden` en `/account` (Sessies), wanneer verwijderen of beëindigen faalt,
  dan staat de fout in de open dialoog (niet op de inerte pagina erachter); na Annuleren en openen voor een ander bestand
  staat er geen fout. Toets: `src/web/features/files/files-page.test.tsx`, `src/web/features/account/account-deel2.test.tsx`
- **web-kit-correctheid/AC-8** — Gegeven `/bestanden` met een volgende pagina, wanneer "Meer laden" faalt, dan blijft de
  tabel staan en haalt "Opnieuw proberen" alleen de volgende pagina op, niet de eerste opnieuw. Toets:
  `src/web/features/files/files-page.test.tsx`
- **web-kit-correctheid/AC-9** — DataTable en Gallery zonder `emptyContent`, Dialog zonder `closeLabel` en ListToolbar
  tonen hun standaardtekst uit `uiTexts` (`noResults`, `close`, `clearFilters`). Toets:
  `src/core/web/ui/ui-texts-defaults.test.tsx`

## Hergebruik en UX

- **Eén main.** `useInsideFrame()` (export van `shell-frame.tsx` en de barrel) is true binnen een ShellFrame. RouteError,
  NotFound en CenteredCard renderen daar een div; het frame rendert de enige main (WCAG 1.3.1, landmark-regels van axe).
  CenteredCard in een schil laat de schermvullende hoogte en de gedempte achtergrond weg: de schil geeft de achtergrond.
- **ConfirmDialog.** Nieuwe props `error?: unknown` (geef `mutation.error` door) en
  `errorMessage?: (error) => string | undefined` (eigen tekst voor een verwachte code, zoals `ALREADY_ACTIVE`). De dialoog
  toont de fout boven de children: Notice `tone="error"` met `useErrorText` en daaronder `ErrorReference`. Sluit de
  dialoog, dan telt de fout die er stond niet meer; een volgende poging geeft een nieuw foutobject en dat verschijnt wel.
  Dat geldt voor elke fout die zichtbaar was terwijl hij open stond, ook als de foutbron wisselt (AccountStatusDialog:
  blokkeren of deactiveren); de ouder hoeft de mutatie niet te resetten. `children` blijft beschikbaar voor andere inhoud. Aanroepers gemigreerd:
  `files-page.tsx`, `sessions-section.tsx` (de fout stond achter de modal), `account-status-dialog.tsx`,
  `reset-link-dialog.tsx`, `revoke-invitation-dialog.tsx`.
- **AsyncView.** Bij `isFetchNextPageError` van een oneindige query met data: children blijven staan, eronder een alert
  met `uiTexts.loadMoreFailed`, de fouttekst, `ErrorReference` en "Opnieuw proberen" (`fetchNextPage`, busy tijdens het
  ophalen). Met `refresh` toont de verouderd-melding de fout (zoals resource-generator/AC-6 vastlegt) en roept haar "Opnieuw proberen" dan `fetchNextPage` aan in plaats van `refetch`. De eigen "Meer laden" van de lijst blijft staan; beide halen dezelfde volgende pagina op. Een mislukte achtergrondverversing blijft zoals de spec `ui-ux-patterns` het vastlegt: zonder `refresh`
  vervangt de foutweergave de data (bestaande test `async-view-refresh.test.tsx`), met `refresh` blijft hij staan.
- **Teksten.** Nieuw in `src/core/web/copy/ui.ts`: `noResults` ("Geen resultaten."), `clearFilters` ("Filters wissen"),
  `loadMoreFailed` ("Meer laden is niet gelukt."). `close` bestond al. Gebruikt in `data-table.tsx`, `dialog.tsx`,
  `gallery.tsx` (twee plekken) en `list-toolbar.tsx`.

## Raakt ook

- Spec foutreferentie, "Buiten scope": "`ConfirmDialog`: geen referentie" vervalt; de dialoog toont hem nu bij een
  serverfout. `docs/ui-error-reference.md` noemt ConfirmDialog en de mislukte volgende pagina.

## Buiten scope

- De axe-landmarkregels (`landmark-main-is-top-level`, `landmark-no-duplicate-main`) in `e2e/support/axe.ts`: beschermd
  pad, eigenaarbesluit.
- Busy-idioom en het keuzepatroon voor lijsten (WP15, B6).

## Datawijzigingen (met grants)

N.v.t. — geen tabel of migratie; alleen bestaande componenten en schermen.

## Open vragen

Geen — de eigenaar heeft WP14 als functionele UI opgedragen (R-WORK-18). De merge beoordeelt dit voorstel.
