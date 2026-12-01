---
soort: opgelost
---

- Een fout in de logschrijver beïnvloedt het antwoord op een request of het verloop van een achtergrondtaak niet meer
  (`src/core/api/obs/request-log.ts:58`, `src/core/api/jobs/runner.ts:100`).
- Waarschuwingen over een weggevallen auth-verbinding of een mislukte melding aan het oude e-mailadres bevatten een
  vast label, de foutklasse en eventueel een veilige foutcode (`src/core/api/auth/auth.ts:34`, `src/core/api/auth/profile.ts:156`).
  Een reeds bevestigde e-mailwijziging blijft geslaagd als de melding faalt. Zie de spec `veilige-runtime-logging`.
