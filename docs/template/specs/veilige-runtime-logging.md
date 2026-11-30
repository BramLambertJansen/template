---
status: goedgekeurd
namespace: veilige-runtime-logging
---

# Veilige logging tijdens requests en achtergrondtaken

## Doel

Een mislukte logaanroep verandert de uitkomst van een request of achtergrondtaak niet. Twee eigen waarschuwingen rond
authenticatie en e-mailwijziging loggen voortaan alleen gecontroleerde velden.

## Rollen en wie wat ziet

Beheerders zien dezelfde request- en taakvelden als voorheen. De API behoudt haar statuscodes, foutcodes en antwoorden.
Een waarschuwing over de auth-pool of bezorging bevat enkel het vaste label, de foutklasse en eventueel een veilige code.

## Hergebruik en UX

`src/core/api/http/safe-error-log.ts:49` filtert onverwachte fouten al. Gebruik die filter ook voor de twee bestaande
waarschuwingen. De foutregel van een taak blijft JSON en behoudt de SQLSTATE voor een gewone of verpakte databasefout.

## Acceptatiecriteria

- **veilige-runtime-logging/AC-1** — Als de requestlogschrijver synchroon gooit of een afgewezen promise teruggeeft,
  levert de middleware de bestaande succes- of foutrespons met dezelfde status, body en request-ID. De middleware wacht
  niet op een promise van de logger, laat geen onafgevangen afwijzing achter en verandert de velden van de logregel niet.
  Toets: `src/core/api/obs/request-log-failure.test.ts` (nieuw)
- **veilige-runtime-logging/AC-2** — Als de taaklogschrijver synchroon gooit of een afgewezen promise teruggeeft, gaat
  `startJobs` bij het volgende interval verder en slaagt `stop()`. `runJobsOnce` rondt af. De runner wacht niet op een
  promise van de logger en laat geen onafgevangen afwijzing achter. Ongeldige foutmetadata kan de lus evenmin beëindigen.
  Bij leesbare metadata blijft `DatabaseError:<SQLSTATE>` zichtbaar, ook bij een verpakte databasefout, zonder foutmelding
  of vrije tekst in de foutklasse. Toets: `src/core/api/jobs/runner-log-failure.test.ts` (nieuw)
- **veilige-runtime-logging/AC-3** — De waarschuwing bij een weggevallen idle auth-verbinding geeft alleen het vaste label,
  de foutklasse en eventueel een veilige code. Een synchrone fout of afgewezen promise van de logschrijver leidt niet
  tot een fout uit de poollistener of een onafgevangen afwijzing.
  Toets: `src/core/api/auth/runtime-warning-log.test.ts` (nieuw)
- **veilige-runtime-logging/AC-4** — Gooit de bezorging aan het oude e-mailadres synchroon of wordt haar promise afgewezen
  nadat de wijziging is bevestigd, dan blijft de bevestiging geslaagd. De waarschuwing bevat alleen het vaste label, de
  foutklasse en eventueel een veilige code. Een synchrone fout of afgewezen promise van de logschrijver verandert die
  uitkomst niet en laat geen onafgevangen afwijzing achter. De bevestiging wacht niet op een promise van de logschrijver.
  Toets: `src/core/api/auth/runtime-warning-log.test.ts` (nieuw)

## Raakt ook

De logaanroepen in `src/core/api/obs/request-log.ts:57`, `src/core/api/jobs/runner.ts:95`, `src/core/api/auth/auth.ts:33`
en `src/core/api/auth/profile.ts:153`. De laatste twee zijn kritieke paden. De waarschuwing gebruikt de bestaande filter.

## Testplan

Unit-tests injecteren log- en bezorgfouten en gebruiken nagebootste timers voor de taaklus. De bestaande server- en
auth-tests blijven gelden. Volg de bestaande CI voor de echte stack.

## Open vragen

Geen.
