---
soort: toegevoegd
---

- Bestandsopslag deel C (spec `docs/template/specs/bestandsopslag.md`, AC-24 t/m AC-29 en AC-32): de taak `files.delete-blobs`
  (nummer 100, `src/api/jobs/files.ts`) verwijdert de objecten uit de wachtrij `app.file_deletions` via de functies van klasse
  `job` `app.claim_file_deletions` en `app.finish_file_deletion` (`db/migrations/20261201120000_file_deletion_jobs.sql`). Een
  sleutel wacht eerst `uploadUrlTtlSeconds`, zodat een nog geldige upload-URL geen object zonder rij achterlaat. Verlopen
  uploads ruimt `core.purge` op via `app.purge_expired`. `ServerConfig.jobs` mag een functie zijn die `{ files }` krijgt.

### Bij een update

- De update brengt een nieuwe migratie mee (`20261201120000_file_deletion_jobs.sql`): draai je migraties en regenereer met
  `pnpm db:generate`.
- `jobs` in je `runServer`-aanroep mag nu ook een functie zijn: `jobs: ({ files }) => appJobs({ files })` (zie
  `src/api/server.ts`). Een lijst blijft werken. Neem `src/api/jobs/` over, of voeg `filesDeleteBlobsJob` aan je eigen lijst toe;
  zonder die taak blijven verwijderde objecten in de opslag staan.
