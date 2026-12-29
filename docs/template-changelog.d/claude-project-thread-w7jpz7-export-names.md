---
soort: gewijzigd
---

- The data export `GET /api/me/export` is format 2, with English names, from the new database function
  `app.kit_export_me()` (spec `privacy`, part D; `db/migrations/20261229120060_kit_export_me.sql`). The old names are gone
  from the answer, without an alias. The texts and the file name on the account page do not change. `app.export_me()`
  stays for now and still answers in format 1.

### Bij een update

- A program that reads an export file takes the new names; `format` is `2` for them. Envelope: `formaat` is `format`,
  `gemaakt` is `createdAt`, `kern` is `core`. In `core`: `sessies` is `sessions`; `naam` is `name`, `rol` is `role`,
  `aangemaakt` is `createdAt`, `laatsteLogin` is `lastLoginAt`, `soort` is `kind`, `tijd` is `at`, `actie` is `action`,
  `doeltype` is `targetType`, `doelId` is `targetId`. The values of `actor`: `zelf` is `self`, `ander` is `other`,
  `systeem` is `system`. A file saved earlier needs no conversion.
- `src/api/privacy.ts` and `test/api/files-export.int.test.ts` are yours, so the app keeps its exporter `bestanden` until
  it takes the new names itself, both files in one PR: the exporter is `files`, and its fields `naam`, `type`, `grootte`
  and `aangemaakt` are `filename`, `contentType`, `sizeBytes` and `createdAt`.
- Own SQL that calls `app.export_me()` goes over to `app.kit_export_me()`: a later release drops `app.export_me()`.
