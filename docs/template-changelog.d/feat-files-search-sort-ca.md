---
soort: toegevoegd
---

- `/bestanden` has a search field and a choice of sort order ("Nieuwste eerst", "Naam A–Z"), both in the URL; `GET /api/files`
  accepts `sort=name-asc` (spec `bestandsopslag`, part D; `src/api/routes/files.ts`, `src/web/features/files/files-page.tsx`).
