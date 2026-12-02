---
soort: gewijzigd
---

- `pnpm new:resource` (spec `resource-generator`):
  - Het gegenereerde contract valideert `:id` met `z.uuid().pipe(<Naam>Id)`. Een ongeldige id geeft nu `VALIDATION` in plaats van een 500 uit Postgres.
  - Het menu-item en de teksten landen altijd in `navItems` en `copy`, ook als `nav.ts` of `ui.ts` daarna nog een lijst heeft.
  - De lijstpagina gebruikt `DataTable` met `loadMore` binnen `AsyncView` met `refresh`, zodat een mislukte "Meer laden" de geladen rijen laat staan.
  - De spec en de route verwijzen voor verwijderen van de eigen rij (en wijzigen naar analogie) naar `src/api/routes/files.ts`.

### Bij een update

- Een resource die eerder met `pnpm new:resource` is gemaakt, valideert `:id` nog alleen op lengte. Zet de invoer van PATCH
  en DELETE in het contract over op `z.uuid().pipe(<Naam>Id)`, zoals `scripts/kit/templates/contract.ts.tmpl` nu doet.
