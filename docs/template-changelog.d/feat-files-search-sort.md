---
soort: toegevoegd
---

- `/bestanden` searches and sorts like the accounts list (spec bestandsopslag, part D, AC-34 to AC-38): `GET /api/files`
  takes `q` (part of the file name, case-insensitive, `%`, `_` and `\` literal) and `sort=name-asc` (name A-Z without
  regard to case, equal names newest first) next to `newest`; the screen has `ListToolbar` with `q` and `sort` in the URL,
  a live line with the count and an empty state for a search without results. No migration and no new permission.

### Bij een update

- `UUID_LENGTH = 36` is a new limit in `src/shared/limits.ts` (cursor key budget of `name-asc`); if you changed that file,
  add it.
