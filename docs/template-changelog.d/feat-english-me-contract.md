---
soort: gewijzigd
---

- `GET /api/me`, `PATCH /api/me` and `GET /api/me/sessions` use English field names, without an alias for the old Dutch
  keys (spec eigen-account, AC-15 and OV-10; ADR 0116; `src/shared/contracts/me.ts`). The old key `naam` in
  `PATCH /api/me` now gives `VALIDATION`. The SPA, routes and tests of the template follow in the same change.

### Bij een update

- Rename the fields in every own caller of the `me` contract (screens, tests, scripts): `GET /api/me` `naam` → `name`,
  `rol` → `role`, `tweestap` → `twoFactor` (`id` and `email` stay); `PATCH /api/me` body `{ naam }` → `{ name }`;
  `GET /api/me/sessions` items `apparaat` → `device`, `aangemaakt` → `createdAt`, `laatstActief` → `lastActiveAt`,
  `huidig` → `current` (`id` stays). An old key in `PATCH /api/me` gives `VALIDATION`; `actorFromMe` in
  `src/web/lib/session.ts` now takes `{ role }`.
