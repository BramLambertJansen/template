---
soort: gewijzigd
---

- `GET /api/files` uses the English sort value `newest` instead of `nieuwste`, without an alias (spec bestandsopslag,
  part D; glossary; `src/shared/contracts/files.ts`). `sort=nieuwste`, or a cursor made with it, now gives `VALIDATION`.

### Bij een update

- Rename the sort value in every own caller of `GET /api/files` (screens, links, tests, scripts): `nieuwste` → `newest`.
  A cursor from before the update gives `VALIDATION` once; the list then starts again from the first page. A bookmarked
  `/bestanden` URL never held the default sort, so no link breaks.
