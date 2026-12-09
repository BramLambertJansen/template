---
soort: gewijzigd
---

- `pnpm check:migrations` refuses an insert with `on conflict` (also `do nothing`) or with `select` inside the R-DB-17
  `no force` window on `app.retention`: only `insert into app.retention [(…)] values (…)` is allowed there, so a
  migration cannot change an existing retention period (spec migratiepoorten, AC-5; `scripts/kit/check-migrations.mjs`).

### Bij een update

- An app migration with `on conflict`, `select` or a backslash in an insert into `app.retention` between `no force`
  and `force` now fails `pnpm check:migrations`. Run `pnpm check:migrations` after the update; only such an insert
  inside that window counts. A committed migration does not change (R-DB-07): report a failure to the template owner
  before you merge the update.
