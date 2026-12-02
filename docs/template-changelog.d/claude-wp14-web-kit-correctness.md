---
soort: opgelost
---

- Binnen een schil renderen RouteError, NotFound en CenteredCard een div in plaats van een tweede `<main>`
  (`useInsideFrame()`, spec web-kit-correctheid, `docs/ui-kit-correctheid.md`).
- ConfirmDialog toont een fout zelf via de prop `error` (met foutreferentie, optioneel `errorMessage`) en laat hem na
  sluiten weg. Bestanden verwijderen en sessies beëindigen toonden een oude fout of een fout achter de modal.
- AsyncView laat bij een mislukte volgende pagina van een oneindige lijst de geladen rijen staan, met "Opnieuw proberen"
  voor alleen die pagina.
- De standaardteksten "Geen resultaten.", "Sluiten" en "Filters wissen" van DataTable, Gallery, Dialog en ListToolbar
  komen uit `uiTexts`.

### Bij een update

- Geeft een eigen ConfirmDialog een fout als `<Notice>` in children door, vervang die door `error={mutation.error}`;
  anders staat de fout er twee keer. Een `reset()` bij sluiten mag blijven, maar is niet meer nodig.
