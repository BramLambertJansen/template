# Achtergrondtaken: werking en herstel

Runbook bij ADR 0050 en de spec [achtergrondtaken](../template/specs/achtergrondtaken.md). De runner draait in het API-proces
(`startJobs`, `src/core/api/jobs/`); elke batch is één transactie met een advisory lock (`JOB_LOCK_NAMESPACE`, taaknummer),
dus met meer instanties draait een batch van een taak er hooguit één tegelijk. Core-taken (`CORE_JOB_KEYS`,
`src/core/api/jobs/lock.ts`): `core.purge_auth` (nummer 1, `purgeExpired()` als `auth_service`) en `core.purge` (nummer 2,
`app.purge_expired` als `app_jobs`), elke minuut (`JOBS_INTERVAL_SECONDS`), de eerste ronde direct na de start; en
`core.mail` (nummer 3, de mail-outbox als `app_jobs`, elke 5 s (`MAIL_JOBS_INTERVAL_SECONDS`); runbook [mail-outbox](mail-outbox.md)). Taken van de app
hebben een nummer vanaf 100 en heten bij voorkeur `app.<naam>`; hoe je er een toevoegt staat in het gouden pad,
"Een achtergrondtaak toevoegen" (`docs/gouden-pad.md`).

Taken van de app (nummers vanaf 100) geeft `src/api/server.ts` als `jobs` aan `runServer`: een lijst, of een functie die
`{ files }` krijgt (de `FileService` van `composeFiles`, dezelfde als `buildApp`; `src/core/api/server/compose.ts`,
`ServerConfig.jobs`). De template registreert `files.delete-blobs` (nummer 100, `src/api/jobs/files.ts`) alleen als
`files.available`: hij claimt per batch hooguit `FILE_DELETION_BATCH` sleutels uit `app.file_deletions` die minstens
`FILE_LIMITS.uploadUrlTtlSeconds + FILE_DELETION_MARGIN_SECONDS` in de wachtrij staan (`app.claim_file_deletions`; de som uit
`deletionMinAgeSeconds`, bij opstart hooguit `MAX_FILE_URL_TTL_SECONDS`, files/AC-32), verwijdert de objecten buiten de transactie
en rondt elke geslaagde delete af met `app.finish_file_deletion` (`db/migrations/20261202120000_file_deletion_jobs.sql`).

## Wat de log laat zien

Bij een geslaagde ronde logt de runner zelf niets. Taken kunnen eigen gebeurtenissen loggen. Bij een mislukte ronde
probeert de runner één JSON-regel op stdout te schrijven:
`{"time":"…","job":"core.purge","outcome":"error","durationMs":12,"errorClass":"DatabaseError:57014"}`. `errorClass` is de
klasse van de fout en bij een databasefout de SQLSTATE. Foutmeldingen, SQL en adressen ontbreken. De runner vangt
logfouten van de runner en de taken af en wacht niet op de logschrijver (`src/core/api/jobs/runner.ts:44`).

| `errorClass` | Betekenis | Herstel |
|---|---|---|
| `DatabaseError:28P01` of een verbindingsfout | `app_jobs` (of `auth_service` voor `core.purge_auth`) kan niet inloggen | wachtwoord en `JOBS_DATABASE_URL` vergelijken (`docs/operations/rollen.md`, "Een geheim roteren") |
| `DatabaseError:57014` | een batch liep langer dan `statement_timeout` (5 s) | rolt terug; de volgende ronde probeert opnieuw. Blijft het: tabel meten, index overwegen (spec OV-D2) |
| `DatabaseError:42501` | rechten ontbreken (bijv. `execute` op een `job`-functie) | migraties gedraaid? `pnpm test:db` lokaal: functiecatalogus en invarianten |
| `DatabaseError:22023` | `app.purge_expired` weigert de tabel (geen of verkeerde rij in `app.retention`) | rij in de bewaarcatalogus herstellen met een migratie |
| `AppError` bij `files.delete-blobs` | een delete bij de opslag faalde (`STORAGE_UNAVAILABLE`) | de rij blijft; na de lease (`FILE_DELETION_CLAIM_SECONDS`, 10 min) volgt een nieuwe poging. `attempts` in `app.file_deletions` telt de pogingen; blijft hij stijgen: bereikbaarheid en rechten van de bucket controleren |
| `DatabaseError:42883` | een functie bestaat niet (migraties niet gedraaid) | migreren |

## Herstel per situatie

- **Proces stopt of crasht midden in een batch.** De transactie rolt terug en de lock vervalt met de verbinding. De volgende
  ronde (op deze of een andere instantie) doet de batch opnieuw; opruimen is idempotent. Niets te doen.
- **SIGTERM tijdens een batch.** De runner stopt tegelijk met de drain van lopende requests: hij start geen nieuwe ronde of
  batch en wacht op de lopende. Daarna sluiten de pools. Alles samen valt binnen één `SHUTDOWN_TIMEOUT_MS`
  (`src/core/api/http/serve.ts`, `stopOnce`); hangt de batch tot de deadline, dan sluiten de pools toch, faalt het stoppen
  met `bronnen niet gesloten binnen <n> ms` en rolt de batch terug als het proces eindigt (zie hierboven).
- **De server start niet: opstartcontrole faalt.** De server verbindt vóór het starten één keer als `app_jobs` (ADR 0049
  punt 3). Controleer of de rol bestaat, `connect` heeft en of `JOBS_DATABASE_URL` de gegevens van `app_jobs` heeft (niet van
  een andere rol). Readiness (`GET /api/ready`) hangt hier niet van af. Faalt deze controle of het openen van de luisterpoort,
  dan probeert de server zowel de reguliere databasepools als de auth-pool te sluiten. Een fout bij het sluiten verschijnt
  apart in de log. Het proces geeft de eerdere opstartfout door.
- **Eén tabel faalt in `core.purge`.** De andere tabellen worden in dezelfde ronde nog opgeruimd; daarna logt de runner de
  eerste fout. Herstel volgens de tabel hierboven.
- **Opruimen loopt achter** (meer dan `MAX_PURGE_BATCHES_PER_ROUND` × `MAX_PURGE_BATCH` verlopen rijen per tabel). Elke ronde
  ruimt hooguit 100 × 1000 rijen per tabel op; de rest volgt vanzelf in de volgende rondes.
- **Een lock blijft bezet.** Een advisory lock in transactievorm leeft alleen zolang de transactie: zoek in `pg_locks`
  (`locktype = 'advisory'`, `classid = 1785684595`) de backend en beëindig die alleen als die echt hangt
  (`pg_terminate_backend`); de taak gaat in de volgende ronde verder.
- **Host die naar nul schaalt.** De runner draait dan niet. Een adapter in `deploy/<host>/` roept op de cron van de host
  `runJobsOnce()` aan (ADR 0050 punt 7, buiten de template).
