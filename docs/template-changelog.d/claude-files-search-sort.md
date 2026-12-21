---
soort: toegevoegd
---

- `/bestanden` and `GET /api/files` get search and sort (spec bestandsopslag, part D, AC-34 to AC-39): `sort=name-asc`
  next to the default `nieuwste`, `lower(filename)` ascending with equal names newest first and its own name cursor
  (`src/shared/contracts/files.ts`, `src/api/routes/files.ts`), `q` and `sort` in the URL with `ListToolbar`, and an own
  empty state for a search without results (`src/web/features/files/`). New limit `UUID_LENGTH` in `src/shared/limits.ts`.
