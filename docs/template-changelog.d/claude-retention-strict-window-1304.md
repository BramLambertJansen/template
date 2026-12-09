---
soort: gewijzigd
---

- `pnpm check:migrations` accepts between `alter table app.retention no force row level security;` and the closing
  `force` only `insert into app.retention [(…)] values (…)` with literal values (`'…'`, `null`, `interval '…'`) and no
  comment, so a migration cannot change an existing retention period there (no `on conflict`, `select`, `returning`,
  function call or escape string). The window is read with a lexer that follows Postgres, so a nested comment or a `$`
  in a name no longer hides a statement (spec migratiepoorten, AC-5; `scripts/kit/check-migrations.mjs`).

### Bij een update

- An app migration whose retention insert between `no force` and `force` uses anything other than literal values, or
  has a comment inside that window, now fails `pnpm check:migrations`. Run `pnpm check:migrations` after the update;
  only such a window counts. A committed migration does not change (R-DB-07): report a failure to the template owner
  before you merge the update.
