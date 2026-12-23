---
soort: gewijzigd
---

- `pnpm check:migrations` now fails on an added migration that would lock or lose data in a filled database, such as
  `create index` without `concurrently`, a drop or rename, or a backfill next to a schema change, unless the migration
  gives a reason: `-- unsafe-ok(<rule>): <reason>` (spec migration-safety; `scripts/kit/migration-safety.mjs`).

### Bij een update

- An own app migration that is not merged yet can turn red. Write the safe form that the message names, or give a
  reason directly above the statement. Migrations already on `main` and unchanged template migrations are not checked.
