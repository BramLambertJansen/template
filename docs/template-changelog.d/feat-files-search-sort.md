---
soort: toegevoegd
---

- `/bestanden` searches and sorts like the accounts list (spec bestandsopslag, part D, AC-34 to AC-38): `GET /api/files`
  takes `q` (part of the file name, case-insensitive, `%`, `_` and `\` literal) and `sort=name-asc` (name A-Z without
  regard to case, equal names newest first) next to `newest`; the screen has `ListToolbar` with `q` and `sort` in the URL,
  a live line with the count and an empty state for a search without results. No migration and no new permission. The sort
  value `nieuwste` is renamed to `newest` in the API (`src/shared/contracts/files.ts`), without an alias.

### Bij een update

- Rename the sort value in every own caller of `GET /api/files` (screens, links, tests, scripts): `nieuwste` → `newest`.
  `sort=nieuwste`, or a cursor made with it, now gives `VALIDATION`; the list then starts again from the first page. A
  bookmarked `/bestanden` URL never held the default sort, so no link breaks.
- `UUID_LENGTH = 36` is a new limit in `src/shared/limits.ts` (cursor key budget of `name-asc`); if you changed that file,
  add it.
