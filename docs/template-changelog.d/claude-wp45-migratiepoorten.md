---
soort: toegevoegd
---

- Strengere databasecontroles zonder omweg (spec `migratiepoorten`). `pnpm check:migrations` weigert SQL na
  `-- migrate:down`, `disable row level security` en `no force row level security` buiten de vorm van R-DB-17.
  `pnpm check:secdef` leest alleen de up-sectie, de hele search_path-lijst, weigert search_path via `alter` en toetst ook
  namen na een komma en na `using`. `check-policies` telt een policynaam alleen in een echte assert. Nieuw pgTAP-bestand
  `db/tests/migratiepoorten.sql`: alleen de schema's `public`, `app`, `better_auth` en `tap`, elke FK naar
  `better_auth."user"` met `on delete cascade` of `set null`, en unieke policynamen.

### Bij een update

- Draai `pnpm check:migrations` en `pnpm check:secdef` op de eigen migraties en `pnpm test:db`. Een eigen schema, een FK
  naar het account zonder `on delete`, een dubbele policynaam of een policy-assert alleen in commentaar of `pass()` wordt
  nu rood; los het op met een nieuwe migratie of test (R-DB-07), een eigen schema vraagt een app-ADR en een templatewijziging.
