---
soort: gewijzigd
---

- `/bestanden` has a search field on file name and a sort choice (newest first, or name A-Z), kept in the URL;
  `GET /api/files` takes `sort=newest|name-asc` next to `q` (spec bestandsopslag, part D; `src/api/routes/files.ts`,
  `src/web/features/files/files-page.tsx`).
- The old sort value `nieuwste` is now `newest`, without an alias. An old value as `sort`, or a cursor made with it,
  gives `VALIDATION`; a bookmarked screen URL with an unknown value falls back to the default.

### Bij een update

- Rename the sort value `nieuwste` to `newest` in every own caller of `GET /api/files` (screens, links, tests,
  scripts). A cursor from before the update gives `VALIDATION` once; the list then starts again from the first page.
