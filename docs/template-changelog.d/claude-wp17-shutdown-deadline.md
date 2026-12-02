---
soort: opgelost
---

- Stoppen duurt hooguit één keer `SHUTDOWN_TIMEOUT_MS` in plaats van twee: drain, runner van achtergrondtaken en het sluiten
  van de pools delen één deadline, en de runner stopt tegelijk met de drain in plaats van erna (spec `achtergrondtaken`, deel C
  "Stoppen"; `src/core/api/http/serve.ts`, `src/core/api/server/compose.ts`). `ServeOptions` krijgt het optionele veld
  `onStopping`.
