---
soort: gewijzigd
---

- `pnpm check:migrations` refuses an insert with `on conflict` (also `do nothing`) or with `select` inside the R-DB-17
  `no force` window on `app.retention`: only `insert into app.retention [(…)] values (…)` is allowed there, so a
  migration cannot change an existing retention period (spec migratiepoorten, AC-5; `scripts/kit/check-migrations.mjs`).
  Such an insert with a `\`, a `$` or `;` outside a string, or a quoted name other than `"name"` is refused too
  (fail-closed).

### Bij een update

- An app migration that inserts into `app.retention` between `no force` and `force` with `on conflict`, `select`,
  a `\`, a `$` or `;` outside a string, or a quoted name other than `"name"` now fails `pnpm check:migrations`. Run `pnpm check:migrations`
  after the update; only such an insert inside that window counts. A committed migration does not change (R-DB-07):
  report a failure to the template owner before you merge the update.
