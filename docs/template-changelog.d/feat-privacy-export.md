---
soort: toegevoegd
---

- Export van de eigen gegevens (spec `privacy`, deel B; R-PRIV-04): `GET /api/me/export` (`src/api/routes/me.ts`) met de
  databasefunctie `app.export_me()` (`db/migrations/20261201120000_export_me.sql`) en de exporters van de app via
  `createApp({ privacy })` (`src/core/api/privacy/index.ts`, `defineExporter`). De template registreert de exporter
  `bestanden` (`src/api/privacy.ts`). Op `/account` staat de kaart "Mijn gegevens" met het nieuwe kitcomponent
  `DownloadJsonButton`; de downloadhulp staat nu in `src/core/web/ui/download.ts`, gedeeld met `ExportCsvButton`.

### Bij een update

- Heeft de app eigen tabellen met persoonsgegevens, registreer dan per tabel een exporter met `defineExporter` die
  expliciet op het gebruikers-ID filtert, en zet hem in de lijst `privacy.exporters` (voorbeeld `src/api/privacy.ts`,
  `docs/gouden-pad.md`, "Eigen data in de export"). Zonder eigen exporter bevat de export alleen de kern en de bestanden.
- Geeft de app een eigen `privacy` mee aan `buildApp` of `createApp`, neem dan de exporter `bestanden` op als de app
  `public.files` gebruikt.
