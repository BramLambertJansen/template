---
kind: changed
---

- The file list has page numbers (spec `docs/template/specs/page-buttons.md`): `GET /api/files` answers
  `{ items, page, pageSize, total: { count, more } }`, takes `page` and `limit`, and refuses `cursor`. The screen
  `/bestanden` shows the range and the page buttons in place of "Load more". `copy.files.more` and
  `copy.files.loadingMore` are gone from the language sets of the template.

### When updating

- Nothing has to change: the files feature belongs to the app (contract, route, screen and texts), so an app keeps its
  "Load more" list, which stays supported. Taking the pages over is a choice: contract, route, query, screen and route
  file together. Code of the app that calls `GET /api/files` then asks `page` instead of `cursor` and reads `total`
  instead of `nextCursor`.
