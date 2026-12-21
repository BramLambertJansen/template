---
soort: toegevoegd
---

- `GET /api/files` and `/bestanden` search on file name and sort (spec bestandsopslag, part D, files/AC-34 to AC-37;
  `src/shared/contracts/files.ts`, `src/api/routes/files.ts`, `src/web/features/files/`). `q` matches part of the name
  without regard to case; `sort` is `newest` (default, as before) or `name-asc` (name A–Z, equal names newest first). The
  earlier sole sort value `nieuwste` is gone, without an alias: as `sort`, or inside a cursor, it now gives `VALIDATION`;
  a bookmarked URL with it falls back to the default sort. The page has a search field and a sort select (`ListToolbar`,
  `q` and `sort` in the URL) and a status line above the table. New limit `UUID_LENGTH` in `src/shared/limits.ts`.

### Bij een update

- Rename the sort value in every own caller of `GET /api/files` (screens, links, tests, scripts): `nieuwste` →
  `newest`; also the key in `copy.files.sorts` in `src/web/copy/ui.ts` if the app changed that file (the label text
  stays). A cursor from before the update gives `VALIDATION` once; the list then starts again from the first page.
- New texts under `copy.files` (`search`, `searchHint`, `sort`, `sorts`, `emptyFiltered`, `loading`, `shown`): if the app
  replaced `copy.files`, add them.
