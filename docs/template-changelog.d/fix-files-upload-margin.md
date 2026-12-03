---
soort: opgelost
---

- Bestandsopslag deel C (spec `docs/template/specs/bestandsopslag.md`, AC-32 en AC-33): `files.delete-blobs` wacht nu
  `uploadUrlTtlSeconds + FILE_DELETION_MARGIN_SECONDS` (300 s, `src/shared/limits.ts`) voordat hij een sleutel verwijdert, zodat
  een upload die vlak vóór het verlopen begon en nog loopt, of klokverschil, geen object zonder rij achterlaat. De som komt uit
  `deletionMinAgeSeconds` (`src/api/jobs/files.ts`). De lokale adapter weigert een PUT met `FORBIDDEN` als het token verliep
  terwijl de body binnenkwam, en slaat dan niets op (`src/core/api/storage/local.ts`).

### Bij een update

- Neem `FILE_DELETION_MARGIN_SECONDS` over in je `src/shared/limits.ts` en de nieuwe `src/api/jobs/`.
- Een app met `uploadUrlTtlSeconds` boven 600 start niet meer: `appJobs` weigert bij opstart een som boven
  `MAX_FILE_URL_TTL_SECONDS` (900). Verlaag `uploadUrlTtlSeconds` in `src/shared/limits.ts`.
