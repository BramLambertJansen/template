---
soort: toegevoegd
---

- Bestandsopslag deel B (spec `docs/template/specs/bestandsopslag.md`, AC-7 t/m AC-23): migratie
  `db/migrations/20261127120000_files.sql` met `public.files`, de wachtrij `app.file_deletions` en de trigger
  `files_enqueue_deletion`; permissies `files:read` en `files:write`; foutcodes `FILE_TYPE_NOT_ALLOWED`, `FILE_TOO_LARGE`,
  `FILE_UPLOAD_INCOMPLETE` en `FILE_LIMIT_REACHED`; vijf routes onder `/api/files` (`src/api/routes/files.ts`) en het scherm
  `/bestanden` met menu-item "Bestanden"; `Input` kent een variant voor `type="file"`. Zonder opslagadapter geven de routes
  `STORAGE_UNAVAILABLE`; lokaal en in tests gebruikt de API de lokale adapter. Opruimen van objecten volgt in deel C.

### Bij een update

- De update brengt een nieuwe migratie mee (`20261127120000_files.sql`): draai je migraties zoals bij elke update en
  regenereer met `pnpm db:generate`. Gebruikt je app geen bestanden, verwijder dan de feature in een eigen migratie
  (`public.files`, `app.file_deletions`, de trigger en hun rijen in `app.retention`) samen met `src/api/routes/files.ts`,
  `src/shared/contracts/files.ts`, `src/web/features/files/`, `src/web/routes/_app/bestanden.tsx`, het menu-item, de
  permissies en de foutcodes. Tot deel C gebouwd is, gebruikt een app bestanden niet in productie (ADR 0060).
