---
soort: opgelost
---

- Alle API-antwoorden en foutantwoorden van de productie-SPA krijgen `Cache-Control: no-store`. Browsers en
  tussenliggende caches bewaren daardoor geen sessiegegevens, verouderde probe-antwoorden of tijdelijke 404's van assets.
  Succesvolle SPA-bestanden behouden het cachebeleid uit ADR 0049 (`src/core/api/http/create-app.ts:263` en
  `src/core/api/http/web.ts:58`).
