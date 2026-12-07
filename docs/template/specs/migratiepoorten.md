---
status: goedgekeurd # voorstel in deze PR; de merge door de eigenaar is het besluit (ADR 0046)
namespace: migratiepoorten
---

# Migratiepoorten: statische en runtimecontroles zonder omweg

## Doel

Wat de databaseregels beloven (R-DB-05, R-DB-07, R-DB-08, R-DB-09, R-DB-14), houden de bestaande controles ook tegen als een
migratie of test de controle omzeilt: via een nieuw schema, een `-- migrate:down`-sectie, een tijdelijke `no force`, een
policynaam in commentaar, een search_path-lijst of een ongekwalificeerde naam na een komma of `using`. Aanleiding: review
`docs/reviews/2026-12-01-solidificeren.md` (WP4 en WP5), tegengelezen bevindingen met bestand en regel.

Dit is een strengere check (risicowerk: RLS en gegevensisolatie, R-WORK-04); volgens R-PRIN-09 en ADR 0046 punt 4 vraagt dat
geen ADR. Volledige straat: deze spec met spec-review, een aparte tester vóór de developer, onafhankelijke review,
eigenaarmerge. Alle controles zijn meteen hard (R-PRIN-13: bij twijfel hard; geen schaduw).

## Rollen en wie wat ziet

- Tester: falende fixtures en tests in `test/rails/` (nieuwe fixturebestanden; bestaande fixtures blijven ongewijzigd,
  R-ROLE-03) en een nieuw pgTAP-bestand `db/tests/migratiepoorten.sql` met probes.
- Developer: de scripts `scripts/kit/check-secdef.mjs`, `scripts/kit/check-migrations.mjs`,
  `scripts/kit/check-policies.mjs`; docs en regelteksten. Het sjabloon `scripts/kit/templates/migratie.sql.tmpl` blijft
  ongewijzigd.
- Geen rol, grant of productierecht verandert. Bestaande migraties en bestaande tests blijven ongewijzigd (R-DB-07, R-TEST-02).

## Datawijzigingen (met grants)

Geen migratie, tabel, grant of policy. Alleen controles: statisch in `gate:fast` (check-secdef, check-migrations) en tijdens
`pnpm test:db` (check-policies en pgTAP, alles in een teruggedraaide transactie). Elke bestaande migratie in `db/migrations/`
blijft groen onder elke nieuwe regel; dat is zelf een criterium (AC-13).

### A — Runtime (pgTAP, `db/tests/migratiepoorten.sql`)

1. **Schema-allowlist.** Elk schema in `pg_namespace` behalve `pg_catalog`, `information_schema`, `pg_toast` en tijdelijke
   schema's (`pg_temp_*`, `pg_toast_temp_*`) is `public`, `app`, `better_auth` of `tap`. Een migratie met
   `create schema billing` laat de invariant falen: anders ontsnapt elke tabel en functie in dat schema aan de invarianten,
   die op `public` en `app` filteren. De lijst staat vast in de template; een app die een eigen schema nodig heeft (bijv. voor
   een extensie) vraagt een app-ADR en een templatewijziging, geen app-lijst (R-ARCH-01, R-ARCH-07). Probes in andere
   pgTAP-bestanden (`security.sql`, `schrijfbaarheid.sql`) maken schema's in hun eigen teruggedraaide transactie en zijn
   daarom niet zichtbaar.
2. **FK-actie naar het account.** Elke foreign key vanuit `public` of `app` naar `better_auth."user"` heeft `confdeltype` `c`
   (cascade) of `n` (set null), zoals R-DB-14 eist. `references better_auth."user" (id)` zonder `on delete` faalt.
3. **Unieke policynamen.** Een policynaam komt in `public` en `app` samen hoogstens één keer voor, zodat één assert op naam
   (R-DB-05) precies één policy dekt.

### B — Statisch, `pnpm check:migrations` (in `gate:fast`)

4. **Geen down.** Na de down-markering staat in een migratie alleen commentaar en witruimte (R-DB-07 "geen down"). Geldt
   voor elk bestand in `db/migrations/`. De markering herkent de check zoals dbmate: elke regel die past op
   `^--\s*migrate:down`, ook binnen een string of body (dbmate splitst daar ook). Statements na de markering zijn een fout.
   Een migratie met `-- migrate:up transaction:false` en `no force row level security` faalt: de uitzondering van R-DB-17
   leunt op de migratietransactie.
5. **Geen RLS uit.** `disable row level security` faalt altijd. `no force row level security` faalt, behalve op
   `app.retention` in exact de vorm van de uitzondering in R-DB-17: `alter table app.retention no force row level security;`,
   daarna alleen `insert into app.retention …`-statements, daarna `alter table app.retention force row level security;`, in
   dezelfde migratie en in die volgorde. Hoofdletters, extra witruimte, commentaar en aanhalingstekens rond namen veranderen
   het oordeel niet.

### C — Statisch, `pnpm check:secdef` (in `gate:fast`)

6. **Alleen de up-sectie telt.** De parser leest per migratie alleen de tekst vóór de down-markering (zelfde herkenning
   als regel 4). Een
   `drop function` of `drop view` daarna verbergt geen ontbrekende eigenaar meer.
7. **Search_path volledig gelezen.** De waarde na `set search_path =`/`to` wordt tot het einde van de lijst gelezen; alleen
   precies `''` mag. `set search_path = '', public` faalt.
8. **Geen search_path achteraf.** `alter function|procedure|routine <bekende security definer-functie> … set search_path …`
   (ook `= ''`: de waarde hoort in de definitie), `alter … <die functie> … reset search_path` en `alter … <die functie> … reset
   all` falen. Een losse `reset search_path;` op het hoogste niveau blijft toegestaan: R-DB-13 eist die na de
   `better_auth`-tabellen (`db/migrations/20261009190858_better_auth.sql`, `20261012200000_account_blocking.sql`).
9. **Ook na komma en using.** In een security definer-functie wordt elke tabel in een kommalijst na `from` en de tabel na
   `using` (in `delete … using` en `merge … using`) op een schema getoetst, zoals nu de eerste naam na `from`.

### D — Statisch, `check-policies` (in `pnpm test:db`)

10. **Alleen echte asserts tellen.** Een policynaam telt alleen als stringliteral `'<naam>: …'` in code, per statement
    gelezen (een beschrijving op een vervolgregel telt mee). Weg vóór het zoeken: regelcommentaar (`--` tot het regeleinde,
    ook ná code op dezelfde regel) en blokcommentaar (`/* … */`). Een stringliteral telt niet als het statement de functie
    `pass`, `skip`, `todo` of `diag` aanroept (een vaste uitsluitingslijst; elke andere aanroep, ook met een `pg_temp`-helper
    als argument zoals in `db/tests/files.sql`, telt). Een string binnen een `$$`-body of een `do`-blok telt niet.
    `pgTapStatements` levert nu hele regels zonder commentaar weg te halen; de developer voegt het weghalen toe en houdt de
    bestaande export en `test/rails/check-policies.test.ts` groen.

## Routes en foutcodes

n.v.t. — geen API-route, permissie of foutcode; alleen controles in de kit.

## Koppeling

n.v.t. — geen externe dienst.

## Kopieer de vorm van

- `scripts/kit/check-secdef.mjs` — `statements()`/`verwerk()` en de fixtures in `test/rails/fixtures/secdef/` met één bestand per
  overtreding en een goede.
- `db/tests/security.sql` — C1 met een catalogusfunctie in `pg_temp`, een lege uitkomst als bewijs en per regel een probe die
  gevangen wordt, binnen `begin; … rollback;`.
- `scripts/kit/check-policies.mjs` — `pgTapStatements`/`scanRegel` als basis voor het lezen per statement.

## Hergebruik en UX

- Bestaande componenten: de drie scripts en hun foutregels `<bestand>:<regel>: <wat> ; <wat je doet>` (zelfde vorm als nu).
- Elke nieuwe melding noemt het bestand, de regel, de overtreden norm en de toegestane vorm, zodat een agent niet hoeft te gokken.
  Voorbeelden van de letterlijke tekst legt de tester vast; vorm: `db/migrations/x.sql:7: na -- migrate:down staat SQL; een
  migratie heeft geen down (R-DB-07)`.
- Staten: n.v.t. (geen scherm).

## Acceptatiecriteria

- **migratiepoorten/AC-1** — Gegeven de gemigreerde database, dan geeft de schema-invariant een lege lijst; na
  `create schema invariant_probe_schema` binnen de testtransactie noemt ze precies dat schema. Toets:
  `db/tests/migratiepoorten.sql`
- **migratiepoorten/AC-2** — Gegeven de gemigreerde database, dan heeft elke FK uit `public`/`app` naar `better_auth."user"`
  `on delete cascade` of `set null`; een probe-tabel met `references better_auth."user" (id)` zonder `on delete` wordt
  gevangen, met `on delete set null` niet. Toets: `db/tests/migratiepoorten.sql`
- **migratiepoorten/AC-3** — Gegeven de gemigreerde database, dan is elke policynaam in `public` en `app` uniek; een tweede
  probe-tabel met een policy met dezelfde naam als een bestaande wordt gevangen. Toets: `db/tests/migratiepoorten.sql`
- **migratiepoorten/AC-4** — Een migratie met `drop function`, `create table` of een ander statement na `-- migrate:down` faalt
  in check-migrations met bestand, regel en R-DB-07, ook met de markering `--migrate:down` zonder spatie; een down-sectie met
  alleen commentaar en witruimte is groen; `-- migrate:up transaction:false` samen met `no force row level security` faalt.
  Toets:
  `test/rails/check-migrations-vorm.test.ts`
- **migratiepoorten/AC-5** — `alter table public.x disable row level security` faalt; `alter table public.x no force row level
  security` faalt, ook gevolgd door `force`; `no force` op `app.retention` gevolgd door iets anders dan inserts in
  `app.retention`, of zonder afsluitende `force`, faalt; de exacte R-DB-17-vorm (ook in hoofdletters en met commentaar) is
  groen. Toets: `test/rails/check-migrations-vorm.test.ts`
- **migratiepoorten/AC-6** — Een security definer-functie zonder `owner to app_definer` met `drop function` in de
  down-sectie faalt in check-secdef op de ontbrekende eigenaar (de down-sectie telt niet mee). Toets:
  `test/rails/check-secdef-poorten.test.ts`
- **migratiepoorten/AC-7** — `set search_path = '', public` in een security definer-functie faalt; `set search_path = ''`
  is groen. Toets: `test/rails/check-secdef-poorten.test.ts`
- **migratiepoorten/AC-8** — Na een goede security definer-functie faalt `alter function <die functie> set search_path =
  public`, `… set search_path = ''`, `… reset search_path` en `… reset all`; `alter function … owner to app_definer` en een
  losse `reset search_path;` op het hoogste niveau blijven groen. Toets:
  `test/rails/check-secdef-poorten.test.ts`
- **migratiepoorten/AC-9** — In een security definer-functie falen `from public.a, foo`, `delete from public.a using foo` en
  `merge into public.a using foo on …` op de ongekwalificeerde `foo`; met `public.foo` zijn ze groen. Toets:
  `test/rails/check-secdef-poorten.test.ts`
- **migratiepoorten/AC-10** — Voor check-policies telt de naam niet in `-- 'p_select_own: later'`, niet in `/* 'p: x' */`,
  niet ná code op dezelfde regel (`select ok(true, 'a: x'); -- 'p: y'`), niet in `pass('p: x')`, `skip('p: x', 1)`,
  `todo('p: x', 1)` of `diag('p: x')`, niet binnen een `$$`-body; in `ok(true, 'p: x')`, `is(…, 'p: x')`,
  `results_eq(…, 'p: x')` en een beschrijving op een vervolgregel wel. Toets: `test/rails/check-policies-poorten.test.ts`
- **migratiepoorten/AC-11** — De migratie die `pnpm new:resource` schrijft (ongewijzigd sjabloon), haalt de nieuwe regels van
  check-migrations en check-secdef. Toets: `test/rails/check-migrations-vorm.test.ts`
- **migratiepoorten/AC-12** — Elke foutmelding van een nieuwe regel noemt bestand en regel, de norm (R-id) en de toegestane
  vorm. Toets: `test/rails/check-migrations-vorm.test.ts`
- **migratiepoorten/AC-13** — Alle bestaande migraties in `db/migrations/` zijn groen onder de nieuwe regels van
  check-migrations en check-secdef. Toets: `test/rails/check-migrations-vorm.test.ts`

## Randgevallen

| Situatie | Gedrag | Foutcode |
|---|---|---|
| `-- migrate:down` ontbreekt | geen down-sectie; groen | — |
| Een regel `-- migrate:down` in een string of functiebody | telt als markering, zoals in dbmate (regel 4); de rest van de body staat dan na de markering en faalt | — |
| `no force` op `app.retention` in een migratie die geen tabel maakt | toegestaan zolang de vorm exact is; de reviewer toetst het doel (R-DB-17) | — |
| Tijdelijk schema van een sessie (`pg_temp_3`) tijdens pgTAP | buiten de allowlist-controle | — |
| Policy met dezelfde naam in `better_auth` | buiten AC-3 (alleen `public` en `app`) | — |

## Raakt ook

- `scripts/kit/gates.mjs`: de beschrijving van `check:migrations` en `check:secdef` noemt de nieuwe regels (feiten `gates`).
- `docs/framework.md` §6 noemt de controles in de regel "Afgedwongen door"; `.claude/rules/database.md` noemt ze onder
  "Gebouwd". De tekst van R-DB-05, R-DB-07, R-DB-08 en R-DB-14 zelf verandert niet (geen krimp, spiegel blijft letterlijk).
- `.claude/skills/migratie/SKILL.md` noemt de nieuwe meldingen niet; de scripts zeggen zelf wat mag.
- Bestaande tests en fixtures blijven ongewijzigd; nieuwe gevallen komen in nieuwe bestanden.

## Bekende grenzen

De statische checks lezen tekst, geen SQL-boom. Ze worden strenger dan op `main`, maar vangen niet alles:

- Regel 5 zoekt de verboden zinnen in de statementtekst met strings (ook `execute '…'`, `format(…)` en een geneste
  dollar-quote) en is daarmee fail-closed voor tekst; een zin die uit stukken wordt samengevoegd (`'disable row ' || 'level
  security'`) ziet hij niet. Elke `execute` in een `do`-blok van een migratie weigeren zou dat dichten; dat is een besluit
  van de eigenaar en hoort niet in deze spec. De runtime-invariant (RLS aan en geforceerd in de eindtoestand) blijft gelden.
- Regel 9 ziet een volgende naam in een kommalijst na een gewone tabelnaam; na een functieaanroep, een subquery of
  `join … on` stopt de lijst, en na `using` telt alleen de eerste naam. Omdat elke security definer-functie op
  `search_path ''` draait, faalt een ongekwalificeerde naam daar alsnog bij uitvoeren.

## Buiten scope

- `scripts/db-migrate.sh` beperken tot `up`/`status`/`wait` (laag risico; `pnpm db:migrate` geeft `up` al expliciet mee).
- Een kolomlijst in de bewaarregel van `migratie.sql.tmpl`: die zou de bestaande tests `test/rails/new-resource.test.ts:165`
  en `test/rails/privacyregister.test.ts:11` (parser op `insert into app.retention values`) breken of stil verzwakken. Dat
  vraagt een eigen voorstel met akkoord van de eigenaar op die testwijzigingen.
- Bestaande migraties omzetten naar een kolomlijst in de bewaarregel (R-DB-07).
- De gedeelde git-basis en het beleid zonder `origin/main` (WP11 uit de review).

## Testplan

- Testoppervlak, vast zodat tester en developer hetzelfde kiezen: check-migrations exporteert een pure functie
  `migratieVormRegels(bestanden)` met `bestanden: { naam, sql }[]` die foutregels teruggeeft, met nieuwe fixtures in een
  nieuwe map `migrations-vorm` onder `test/rails/fixtures`; check-secdef blijft `secdefRegels([{ naam, sql }])` gebruiken,
  met nieuwe fixtures in een nieuwe map `secdef-poorten` daarnaast; check-policies blijft `policiesZonderTest(policies,
  sources)` gebruiken.
- Tester vóór de developer: elke nieuwe test faalt op `main` op een assertie (fixtures en probes), behalve AC-11 en AC-13:
  die bewaken dat de generatoruitvoer en de echte migraties groen blijven, en falen op `main` alleen doordat
  `migratieVormRegels` nog niet bestaat. AC-12 toetst de letterlijke meldingen die de tester in de tests van AC-4 en AC-5
  vastlegt.
- Developer: `pnpm exec vitest run test/rails`, `pnpm check:migrations`, `pnpm check:secdef`, `pnpm ratchet`.
- `test/datapad/policies.int.test.ts` draait check-policies op de echte pgTAP-bronnen en moet ongewijzigd groen blijven
  (geen bestaande policy-assert mag na regel 10 wegvallen).
- `pnpm test:db` (pgTAP en check-policies) draait in de runner; in een cloudsessie start de kooi niet, dan geldt de
  CI-uitslag op de head-SHA (`pnpm pr:verify <nr>`).

## Open vragen

- **OV-1 ✅ besloten** — Eén nieuw pgTAP-bestand in plaats van uitbreiding van `invarianten.sql`/`security.sql`: die blijven
  ongewijzigd en de nieuwe regels zijn als groep te vinden.
- **OV-2 ✅ besloten** — De statische FORCE- en down-regels horen bij `check:migrations` (vorm van een migratie), niet bij
  `check:secdef` (security definer en views).
- **OV-3 ✅ besloten** — Unieke policynamen (AC-3) in plaats van matchen op `<tabel>.<naam>`, omdat het geen bestaande test
  hoeft te veranderen en een naam dan eenduidig is; er zijn nu geen dubbele namen.
