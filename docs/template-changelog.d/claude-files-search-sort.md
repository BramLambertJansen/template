---
soort: toegevoegd
---

- Search and sort on `/bestanden` (spec `bestandsopslag`, part D): `q` and `sort` (`nieuwste`, `name-asc`) on
  `GET /api/files`, with `ListToolbar` and the search in the URL, as on the admin accounts list
  (`src/shared/contracts/files.ts`, `src/api/routes/files.ts`, `src/web/features/files/`).
