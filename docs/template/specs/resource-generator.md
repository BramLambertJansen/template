---
status: goedgekeurd
namespace: resource-generator
---

# Resource-generator: UUID-id, anker per lijst, één lijstpatroon

Werkpakket WP7 uit de [review van 1 december 2026](../../reviews/2026-12-01-solidificeren.md), bevindingen
`generator-id-geen-uuid`, `generator-anker-laatste-lijst`, `kopieer-vorm-alleen-accounts`, `two-list-table-patterns` en het
sjabloondeel van `infinite-list-error-wipes-table`. Besluit B6 (DataTable als standaardlijst) legde de eigenaar op 1 december 2026 bij
de hoofdsessie ("doe wat het beste is voor de template, stabiliteit eerst"); de merge van deze PR is het besluit.

## Doel

Wat `pnpm new:resource` maakt, erft elke nieuwe resource. Daarom valideert de uitvoer `:id` als UUID, zet de generator het menu-item
en de teksten altijd in de juiste lijst, wijzen de sjablonen naar het voorbeeld voor wijzigen en verwijderen van een eigen rij, en
heeft de gegenereerde lijst één patroon dat een mislukte "Meer laden" overleeft.

## Rollen en wie wat ziet

Geen nieuwe rol of permissie. De generator maakt nog steeds `<naam>:read` en `<naam>:write` voor de rollen uit `--rollen`
(`permissieEnApp` in `scripts/kit/new-resource.mjs`). Alleen de hoofdsessie draait de generator (`docs/gouden-pad.md:20-21`).

Risicowerk (R-WORK-04, spec-review): de diff legt de validatie van padparameters vóór de database vast in elke gegenereerde resource.
De aparte tester schrijft daarom eerst de tests. Kritiek werk is het niet: de eigenaar merget, want `docs/template/**` en `src/core/**`
zijn beschermd.

## Datawijzigingen (met grants)

n.v.t. — geen tabel of migratie.

## Routes en foutcodes

Geen nieuwe route in de template. Wel verandert het contract dat de generator maakt (`scripts/kit/templates/contract.ts.tmpl`):

| Methode | Pad | Permissie | Foutcodes |
|---|---|---|---|
| PATCH | /api/<naam>/:id | <naam>:write | UNAUTHENTICATED, FORBIDDEN, MFA_REQUIRED, VALIDATION, NOT_FOUND |
| DELETE | /api/<naam>/:id | <naam>:write | UNAUTHENTICATED, FORBIDDEN, MFA_REQUIRED, VALIDATION, NOT_FOUND |

Padparameter `:id`: vorm UUID (de kolom is `id uuid`, `scripts/kit/templates/migratie.sql.tmpl`). Contractschema:
`z.uuid().pipe(<Naam>Id)`. `z.uuid()` toetst de vorm; de pipe naar de branded id uit `src/shared/ids.ts` houdt het type
`<Naam>Id` in de handler. Het schema staat één keer in het contract, als `<naamCamel>IdParam`, en de invoer van PATCH en DELETE gebruikt het.
Ongeldige vorm geeft `VALIDATION` vóór de handler, dus vóór de database. Nu komt `abc` bij Postgres aan. Postgres antwoordt dan met
22P02, en die code vertaalt `translateDatabaseError` niet (`src/core/api/errors.ts:76-81`), dus de client krijgt een 500. `brandedId` uit `src/core/shared/ids.ts` toetst alleen lengte en blijft
ongewijzigd. Het item en de output van POST houden `<Naam>Id`: die komen uit de database, niet van de client.

## Koppeling

n.v.t. — geen externe dienst.

## Kopieer de vorm van

- `src/web/features/files/files-page.tsx` — `DataTable` met `loadMore` binnen `AsyncView` (het lijstpatroon dat het sjabloon overneemt)
- `src/api/routes/files.ts` — eigen rij verwijderen onder RLS met `.returning()`, 0 rijen is `NOT_FOUND` (de pointer die de sjablonen krijgen)
- `src/shared/contracts/files.ts` — `id: z.uuid()` voor een UUID-padparameter. Het sjabloon voegt daar bewust `.pipe(<Naam>Id)` aan
  toe, zodat het type de brand houdt. Let op: `src/web/features/files/files-page.tsx` geeft de rijen zonder `uniqueById` door. Het sjabloon houdt
  `uniqueById`, omdat `DataTable` bij dubbele ids een fout gooit (`src/core/web/ui/data-table.tsx:114`).

## Hergebruik en UX

- Bestaande componenten: `AsyncView` (met de bestaande optie `refresh`), `DataTable` met `loadMore`, `ListToolbar`, `PageHeader`,
  `Text`. Geen nieuw component; `src/core` wijzigt niet.
- Staten per scherm (gegenereerde lijst):
  - laden: de tekst uit AsyncView;
  - leeg: `empty` of `emptyFiltered`;
  - fout bij de eerste pagina: de foutweergave van AsyncView;
  - bezig met meer laden: de knop van DataTable toont `loadingMore` en heeft `aria-busy`;
  - verouderd: een serverfout (5xx) of een netwerkfout (geen `ApiError`) bij "Meer laden" of bij een herhaalde ophaling laat de
    geladen rijen staan, met de
    melding `stale` en "Opnieuw proberen" (AsyncView `refresh`, `src/core/web/ui/async-view.tsx:36-66`);
  - tijdens een ophaling staat `refreshing` in een `role="status"` (van AsyncView). Bij een zoekwijziging staat daarnaast `loading`
    in de bestaande `aria-live`-regel van de pagina; de knop zelf wisselt alleen van label (`loadingMore`). Twee aankondigingen bij een
    zoekwijziging nemen we bewust voor lief: het bundelen ervan hoort bij AsyncView (WP14), niet bij het sjabloon.
- Alle zichtbare tekst letterlijk, in het copy-blok dat de generator maakt (de app vervangt ze door die uit de spec):
  - `loadingMore`: "Meer laden…"
  - `refreshing`: "Lijst bijwerken…"
  - `stale`: "De lijst is mogelijk niet bijgewerkt."
  - de bestaande teksten blijven: `more`: "Meer laden", `loading`: "Bezig met laden…", `created`: "Aangemaakt".
- Focusvolgorde en toetsenbord: zoekveld, sortering, tabel, "Meer laden". Bij een fout bij "Meer laden" blijven de tabel en
  de knop staan.

## Acceptatiecriteria

- **resource-generator/AC-1** — Gegeven `pnpm new:resource notities`, wanneer de gegenereerde `notitiesUpdateInput` en de input van
  `notitiesDeleteContract` `{ id: 'abc' }` of `{ id: '..%2F..%2Fx' }` parsen, dan faalt de parse. Een geldige UUID
  (`'3f2c1a9e-8b7d-4c6e-9f1a-2b3c4d5e6f70'`) slaagt bij beide. Toets: `test/rails/new-resource-id.test.ts`
- **resource-generator/AC-2** — Gegeven een `src/web/lib/nav.ts` met na `navItems` een tweede geëxporteerde lijst (`export const
  portalItems = [ … ];`, zoals het gouden pad bij een tweede schil voorschrijft), wanneer de generator het plan maakt, dan staat het
  menu-item van de resource in `navItems`, en is `portalItems` letterlijk ongewijzigd. Toets: `test/rails/new-resource-anker.test.ts`
- **resource-generator/AC-3** — Gegeven een `src/web/copy/ui.ts` met na het object `copy` nog een object op topniveau dat eindigt
  op `\n} as const;`, wanneer de generator het plan maakt, dan staat het tekstblok van de resource in `copy`, en is het andere object
  letterlijk ongewijzigd. Toets: `test/rails/new-resource-anker.test.ts`
- **resource-generator/AC-4** — Gegeven een `nav.ts` zonder `export const navItems` of een `ui.ts` zonder `export const copy = {`,
  wanneer de generator het plan maakt, dan gooit hij `NewResourceError` met het pad en de gezochte declaratie in de melding, en
  schrijft hij niets. Toets: `test/rails/new-resource-anker.test.ts`
- **resource-generator/AC-5** — Gegeven `pnpm new:resource notities`, dan rendert de pagina de lijst met `DataTable` en
  `loadMore`: `hasMore` uit `hasNextPage`, `loading` uit `isFetchingNextPage`, en `onLoadMore` roept `fetchNextPage` aan. `rows`
  komt uit `uniqueById(data.pages.flatMap(…))`, `busy` is `query.isPlaceholderData`, en de regel met `aria-live` en `loading` of
  `shown` blijft. De pagina
  importeert geen `Table`, `TableRow` of `Button`. `AsyncView` krijgt de optie `refresh` met de teksten `refreshing` en `stale`, en het
  copy-blok heeft `loadingMore`, `refreshing` en `stale`. Toets: `test/rails/new-resource-lijstvorm.test.ts`
- **resource-generator/AC-6** — Gegeven `AsyncView` met `refresh` en een `useInfiniteQuery` waarvan de eerste pagina geladen is,
  wanneer `fetchNextPage` faalt met HTTP 500, dan staan de rijen van de eerste pagina er nog en toont een `role="alert"` de melding
  `stale` met "Opnieuw proberen". Dit is een beschermtest van bestaand gedrag, waar het sjabloon nu op leunt.
  Toets: `src/core/web/ui/async-view-meer-laden.test.tsx`
- **resource-generator/AC-7** — Gegeven `pnpm new:resource notities` zonder spec, dan noemt het specskelet onder "Kopieer de vorm
  van" `src/api/routes/files.ts` met `.returning()` en `NOT_FOUND`, en onder "Hergebruik en UX" `DataTable`. Onder "Routes en
  foutcodes" zegt het dat het contract de UUID-vorm controleert, en niet langer dat alleen de lengte gecontroleerd wordt. Met een
  goedgekeurde spec noemt de gegenereerde route `src/api/routes/files.ts` boven de update- en delete-route.
  Toets: `test/rails/new-resource-lijstvorm.test.ts`

## Randgevallen

| Situatie | Gedrag | Foutcode |
|---|---|---|
| `PATCH /api/<naam>/abc` op een gegenereerde, gebouwde route | contract weigert vóór de handler | `VALIDATION` |
| Hoofdletter-UUID | `z.uuid()` accepteert hem; Postgres ook | — |
| Fout bij "Meer laden" met 4xx (bijv. 429) | AsyncView houdt data alleen bij 5xx vast: de lijst wijkt nog voor de foutweergave. Dit is de kitbeperking uit WP14, buiten scope | — |
| `nav.ts` met meerdere lijsten vóór `navItems` | het anker zoekt pas vanaf `export const navItems`: geen effect | — |

## Raakt ook

- `pnpm check:new-resource` (CI) maakt een resource uit de nieuwe sjablonen en bewijst dat de uitvoer `gate:fast` haalt
  (`scripts/kit/check-new-resource.mjs`).
- `docs/gouden-pad.md`:
  - stap 9 krijgt de zin over het lijstpatroon;
  - het generatordeel noemt naast `accounts.ts` ook `src/api/routes/files.ts` voor een eigen rij;
  - de zin dat `brandedId` alleen lengte controleert, blijft staan: hij gaat over core.
- Bestaande tests blijven ongewijzigd. `test/rails/new-resource-lijst.test.ts` leest het copy-blok en de pagina (`uniqueById`), en
  beide blijven gelden. Geen migratie, permissie of securitydeclaratie: `check:migrations`, `test/security/resources.ts` en de
  permissietests zijn niet geraakt.

## Buiten scope

- AsyncView zelf (`isFetchNextPageError`, retry met `fetchNextPage` naast de knop, 4xx bij de volgende pagina): WP14, core.
- `src/web/features/accounts/accounts-page.tsx` naar DataTable ombouwen: het blijft een werkend voorbeeld met selectie. Het gouden pad
  wijst voor een nieuwe lijst naar DataTable.
- TextLink (de tweede helft van B6), en `busy` of native `disabled` op de knop "Meer laden" van DataTable
  (`src/core/web/ui/data-table.tsx:167`, bevinding `busy-pattern-inconsistent`): WP15.

## Testplan

- Rail-tests (unit), die de tester eerst schrijft:
  - `test/rails/new-resource-id.test.ts` laadt het gegenereerde contract echt, zoals `test/rails/new-resource-lijst.test.ts` doet (AC-1);
  - `test/rails/new-resource-anker.test.ts` met eigen fixtures voor `nav.ts` en `ui.ts` (AC-2 t/m AC-4);
  - `test/rails/new-resource-lijstvorm.test.ts` op de gegenereerde tekst (AC-5, AC-7).
- Componenttest `src/core/web/ui/async-view-meer-laden.test.tsx` in het project `web` (AC-6).
- `pnpm check:new-resource` in CI: de uitvoer compileert, lint en haalt unit.

## Open vragen

- **OV-1 ✅ besloten** — B6: wordt DataTable met `loadMore` het standaardlijstpatroon? De eigenaar legde de keuze bij de hoofdsessie,
  met stabiliteit voorop. Besluit: ja. Eén patroon met de borging van de kit (unieke ids, colspan, busy), en een fix in de kit geldt
  dan voor elke lijst.
