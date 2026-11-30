---
soort: opgelost
---

- `runServer` probeert de databasepools en de auth-pool te sluiten als de controle voor `app_jobs` of het openen van de
  luisterpoort mislukt. Fouten bij het sluiten worden apart gelogd. De oorspronkelijke opstartmelding blijft zichtbaar
  (`src/core/api/server/compose.ts`, spec `create-server`, OV-2).
