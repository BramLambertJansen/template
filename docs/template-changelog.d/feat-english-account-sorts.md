---
soort: gewijzigd
---

- `GET /api/accounts` uses English sort values `newest`, `oldest`, `name-asc` and `name-desc`, without an alias for the
  old Dutch values (spec lijstpagina, AC-24 and OV-10; ADR 0116; `src/shared/contracts/accounts.ts`). An old value as
  `sort`, or a cursor made with an old sort value, now gives `VALIDATION`; a bookmarked URL with an old value falls back
  to the default sort `newest`. The SPA, routes and tests of the template follow in the same change.

### Bij een update

- Rename the sort values in every own caller of `GET /api/accounts` (screens, links, tests, scripts): `nieuwste` →
  `newest`, `oudste` → `oldest`, `naam-az` → `name-asc`, `naam-za` → `name-desc`; also the keys of `copy.accounts.sorts`
  in `src/web/copy/ui.ts` if the app changed that file (the label texts stay). A cursor from before the update gives
  `VALIDATION` once; the list then starts again from the first page.
