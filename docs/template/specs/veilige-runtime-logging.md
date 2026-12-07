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

## Datawijzigingen (met grants)

n.v.t. — geen tabel of migratie; alleen logaanroepen in de API.

## Routes en foutcodes

n.v.t. — geen nieuwe API-route of foutcode; statuscodes, foutcodes en antwoorden blijven gelijk (zie Rollen en
wie wat ziet).

## Koppeling

n.v.t. — geen externe dienst; de bezorging aan het oude e-mailadres blijft ongewijzigd, alleen de logaanroep
eromheen verandert (AC-4).

## Kopieer de vorm van

n.v.t. — geen nieuwe resource; de bestaande filter `src/core/api/http/safe-error-log.ts` wordt hergebruikt (zie
Hergebruik en UX).

## Hergebruik en UX

`src/core/api/http/safe-error-log.ts:59` filtert onverwachte fouten. Gebruik die filter ook voor de twee bestaande
waarschuwingen. De foutregel van een taak blijft JSON en behoudt de SQLSTATE voor een gewone of verpakte databasefout.

## Acceptatiecriteria

- **veilige-runtime-logging/AC-1** — Als de requestlogschrijver synchroon gooit of een afgewezen promise teruggeeft,
  levert de middleware de bestaande succes- of foutrespons met dezelfde status, body en request-ID. De middleware wacht
  niet op een promise van de logger, laat geen onafgevangen afwijzing achter en verandert de velden van de logregel niet.
  Toets: `src/core/api/obs/request-log-failure.test.ts`
- **veilige-runtime-logging/AC-2** — Als de taaklogschrijver synchroon gooit of een afgewezen promise teruggeeft, gaat
  `startJobs` bij het volgende interval verder en slaagt `stop()`. `runJobsOnce` rondt af. De runner wacht niet op een
  promise van de logger en laat geen onafgevangen afwijzing achter. Ongeldige foutmetadata kan de lus evenmin beëindigen.
  Bij leesbare metadata blijft `DatabaseError:<SQLSTATE>` zichtbaar, ook bij een verpakte databasefout, zonder foutmelding
  of vrije tekst in de foutklasse. Toets: `src/core/api/jobs/runner-log-failure.test.ts`
- **veilige-runtime-logging/AC-3** — De waarschuwing bij een weggevallen idle auth-verbinding geeft alleen het vaste label,
  de foutklasse en eventueel een veilige code. Een synchrone fout of afgewezen promise van de logschrijver leidt niet
  tot een fout uit de poollistener of een onafgevangen afwijzing.
  Toets: `src/core/api/auth/runtime-warning-log.test.ts`
- **veilige-runtime-logging/AC-4** — Gooit de bezorging aan het oude e-mailadres synchroon of wordt haar promise afgewezen
  nadat de wijziging is bevestigd, dan blijft de bevestiging geslaagd. De waarschuwing bevat alleen het vaste label, de
  foutklasse en eventueel een veilige code. Een synchrone fout of afgewezen promise van de logschrijver verandert die
  uitkomst niet en laat geen onafgevangen afwijzing achter. De bevestiging wacht niet op een promise van de logschrijver.
  Toets: `src/core/api/auth/runtime-warning-log.test.ts`

## Randgevallen

n.v.t. — de randgevallen (synchrone fout, afgewezen promise, ongeldige foutmetadata, verpakte databasefout) staan
per AC in de acceptatiecriteria.

## Raakt ook

De logaanroepen in `src/core/api/obs/request-log.ts:58`, `src/core/api/jobs/runner.ts:44`, `src/core/api/auth/auth.ts:34`
en `src/core/api/auth/profile.ts:156`. De laatste twee zijn kritieke paden. De waarschuwing gebruikt de bestaande filter.

## Buiten scope

n.v.t. — de spec raakt alleen de vier logaanroepen onder Raakt ook; de velden van de logregels blijven gelijk
(AC-1).

## Testplan

Unit-tests injecteren log- en bezorgfouten en gebruiken nagebootste timers voor de taaklus. De bestaande server- en
auth-tests blijven gelden. Volg de bestaande CI voor de echte stack.

## Open vragen

Geen.
