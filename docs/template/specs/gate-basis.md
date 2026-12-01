---
status: goedgekeurd
namespace: gate-basis
---

# Eén vergelijkingsbasis voor de gates, en check-docs bestand tegen de toestand van git

## Doel

Elke gate die met `origin/main` vergelijkt, bepaalt zijn basis met één gedeelde functie en volgt één beleid als die basis
ontbreekt (rood, met de hint `git fetch origin main`), en `check-docs` geeft bij een ongestagede delete of een niet-ASCII-pad
een leesbare uitslag in plaats van een stacktrace; zo betekent lokaal groen ook groen in CI (review 2026-12-01, T7, WP11).

## Rollen en wie wat ziet

Geen gebruikersrollen: scripts in `pnpm ratchet`, `pnpm check:roadmap` en `pnpm check:migrations` (lokaal, pre-push via
`gate:fast`, CI). Wie een gate draait, ziet bij een ontbrekende basis per check één rode regel met de oorzaak en het
commando dat haar oplost.

## Kopieer de vorm van

- `scripts/kit/check-migrations.mjs` — `vergelijkingspunt`: merge-base, en op main de eerste ouder van HEAD (leerpunt
  #809); `baseOnleesbaar` voor de tekst met `git fetch origin main`.
- `scripts/kit/leesbudget.mjs` — `basisVan` (nu al gedeeld met `scripts/kit/ac-dekking.mjs` en `scripts/kit/check-docs.mjs`) en `zonderBasis`.
- `scripts/kit/check-roadmap.mjs` — `existsSync`-filter op `git ls-files -z`.

## Hergebruik en UX

n.v.t. — geen UI. De melding zonder basis volgt de vorm van de bestaande ratchetmeldingen (`✗ <check>: <sleutel>` en een
regel uitleg). Teksten:

- Zonder basis, voor elke check die nu "let op" meldde (`<wat>` per check, zie AC-5):
  `geen basis: refs/remotes/origin/main ontbreekt of heeft geen merge-base met HEAD, dus <wat> toetst niets; haal hem op met git fetch origin main (in CI: fetch-depth: 0)`.
- `check:roadmap` en `check:migrations` houden hun bestaande tekst (`origin/main is niet te lezen; …`); die noemt
  `git fetch origin main` al.
- Een pad in de index dat niet op schijf staat, sleutel `docs:index-zonder-bestand:<pad>`, strikt:
  `<pad> staat in de index maar niet op schijf; git rm <pad> (verwijderen) of git restore <pad> (terugzetten)`.

## Ontwerp

Nieuwe module `scripts/kit/basis.mjs` met `vergelijkingsbasis(root, base = 'refs/remotes/origin/main')`. Uitkomst:
`{ basis: string | null, opMain: boolean, fout: string | null }`.

| Toestand | `basis` | `opMain` | `fout` |
|---|---|---|---|
| `base` niet te lezen, of geen merge-base met HEAD (ondiepe kloon, losse geschiedenis) | null | false | tekst |
| merge-base ≠ HEAD (branch met eigen commits, PR-merge in CI) | merge-base | false | null |
| merge-base = HEAD en getrackte bestanden in werkmap of index wijken af van HEAD (`git diff --quiet HEAD` faalt) | HEAD | false | null |
| merge-base = HEAD, werkmap en index gelijk aan HEAD (push op main, herhaalde run, branch zonder eigen werk) | HEAD^1 | true | null |
| zoals hierboven, maar HEAD heeft geen ouder (eerste commit, nieuwe app) | null | true | null |

`basis: null` met `fout: null` betekent: niets te vergelijken, groen. `basis: null` met `fout` betekent: rood. De rij met
een vuile werkmap houdt het lokale werk op een verse branch (nog geen commit) vergelijkbaar met HEAD; zonder die rij zou de
vorige merge op main meegeteld worden en vergeleek een fixture met één commit met niets.

Gebruikers: `ac-toets.mjs`, `schaduw.mjs` (`schaduw-register`), `leesbudget.mjs` (`basisVan`, `zonderBasis`, dus ook de
krimpcontrole, `ac-dekking.mjs` en in `check-docs.mjs` fragment- en changelogbehoud en de AC-dekking), `onderdrukkingen.mjs`,
`check-roadmap.mjs` en `check-migrations.mjs` (ook via `migratie-volgorde.mjs`). Geen van die bestanden roept nog zelf
`git merge-base` aan. De parameter `inCi`/`ci` en de "let op"-regels zonder basis vervallen: lokaal en CI geven dezelfde
uitslag. `GITHUB_ACTIONS` blijft alleen het voorvoegsel `::error::` van `check:roadmap` bepalen.

`check-docs.mjs` leest de getrackte bestanden met `git ls-files -z` (gesplitst op `\0`). Een pad dat in de index staat maar
niet op schijf, valt uit de lijst voor alle regels en geeft de strikte overtreding uit Hergebruik en UX in `docsKrimp`.

## Acceptatiecriteria

- **gate-basis/AC-1** — Gegeven een tijdelijke repo met `origin/main` en een branch met een eigen commit, wanneer
  `vergelijkingsbasis` draait, dan is `basis` de merge-base, `opMain` false en `fout` null; met dezelfde branch plus een
  ongecommitte wijziging niets anders. Toets: `test/rails/gate-basis.test.ts`
- **gate-basis/AC-2** — Gegeven HEAD gelijk aan `origin/main` met twee commits en een schone werkmap, dan is `basis` de
  eerste ouder van HEAD en `opMain` true; met HEAD een voorouder van `origin/main` (herhaalde run) ook; met één commit
  (geen ouder) is `basis` null, `opMain` true en `fout` null. Toets: `test/rails/gate-basis.test.ts`
- **gate-basis/AC-3** — Gegeven HEAD gelijk aan `origin/main` en een gewijzigd of gestaged getrackt bestand, dan is `basis`
  HEAD en `opMain` false; een alleen niet-getrackt bestand verandert dat niet (rij 4 geldt). Toets: `test/rails/gate-basis.test.ts`
- **gate-basis/AC-4** — Gegeven een repo zonder `refs/remotes/origin/main`, of met een `origin/main` zonder gemeenschappelijke
  geschiedenis met HEAD, dan is `basis` null en noemt `fout` `git fetch origin main`; de uitkomst is gelijk met en zonder
  `GITHUB_ACTIONS=true`. Toets: `test/rails/gate-basis.test.ts`
- **gate-basis/AC-5** — Gegeven een werkmap zonder `origin/main` en zonder `GITHUB_ACTIONS`, wanneer `pnpm ratchet` draait,
  dan is de uitslag rood met strikte overtredingen `docs:normen:geen-basis` (`<wat>`: de krimpcontrole, het fragment- en
  changelogbehoud en de AC-dekking tegenover main), `docs:ac-toets:geen-basis` (`<wat>`: ac-toets),
  `onderdrukkingen:geen-basis` (`<wat>`: de ratchet op eslint-suppressions.json) en `merge-base` in
  `schaduw-register` (`<wat>`: schaduw-register), elk met de tekst uit Hergebruik en UX; geen melding in de ratchet begint
  nog met `let op: geen merge-base`. Met `GITHUB_ACTIONS=true` dezelfde sleutels.
  Toets: `test/rails/gate-basis.test.ts`
- **gate-basis/AC-6** — Gegeven een repo waarin HEAD op `origin/main` staat met een schone werkmap en de laatste commit een
  AC zonder `Toets:` toevoegt, dan is `ac-toets` rood voor die AC; voegt de laatste commit een `[x]` zonder bewijs toe aan
  `docs/roadmap.md`, dan is `check:roadmap` rood; zonder zulke wijziging in de laatste commit groen. Op main vergelijken
  de diffgates dus de laatste commit met zijn eerste ouder, niet HEAD met HEAD. Toets: `test/rails/gate-basis.test.ts`
- **gate-basis/AC-7** — Geen van `scripts/kit/ac-toets.mjs`, `schaduw.mjs`, `leesbudget.mjs`, `onderdrukkingen.mjs`,
  `check-roadmap.mjs`, `check-migrations.mjs` en `check-docs.mjs` bevat de tekst `'merge-base'`, en elk dat met de basis
  vergelijkt importeert `vergelijkingsbasis` (direct of via `basisVan` uit `leesbudget.mjs`). Toets: `test/rails/gate-basis.test.ts`
- **gate-basis/AC-8** — Gegeven een getrackt bestand `docs/café.md` en een getrackt document dat ernaar linkt
  (een Markdown-link met dat pad), wanneer `docsViolations` draait (standaard `core.quotePath`), dan geen dode link en geen ontbrekend pad
  voor `docs/café.md`. Toets: `test/rails/check-docs-index.test.ts`
- **gate-basis/AC-9** — Gegeven een getrackt `.md`-bestand dat met `rm` (niet `git rm`) verwijderd is, wanneer `pnpm ratchet`
  draait, dan eindigt het niet in een exceptie: `docsKrimp` geeft precies één overtreding `docs:index-zonder-bestand:<pad>`
  met de tekst uit Hergebruik en UX, en `docsViolations` en `docsMeldingen` slaan het pad over zonder fout.
  Toets: `test/rails/check-docs-index.test.ts`

Herziene AC's in andere specs (R-TEST-02: het gedrag verandert, de test krijgt een `GEWIJZIGD`-regel):

- `ac-toets/AC-5`, `krimp-op-normen/AC-5`, `onderdrukkingen-ratchet/AC-3` (alleen het deel zonder merge-base; een
  ongeldig bestand op de basis blijft lokaal een melding en in CI rood), `gebouwd-zonder-nummer/AC-26`: zonder basis lokaal
  en in CI rood volgens gate-basis/AC-5.
- `template-update/AC-8`: "op main" volgt de tabel in Ontwerp; een branch zonder eigen commits mét getrackte wijzigingen
  vergelijkt met HEAD.
- De zin over de ontbrekende basis in het ontwerp van `schaduwmodus` volgt mee.

## Randgevallen

| Situatie | Gedrag | Foutcode |
|---|---|---|
| Verse cloudsessie zonder `git fetch origin main` | rood met de hint (AC-4, AC-5) | n.v.t. |
| Verse branch op `origin/main`, nog niets gecommit, wel gewijzigd | vergelijkt met HEAD (AC-3) | n.v.t. |
| Verse branch zonder enige wijziging | vergelijkt de laatste main-commit met zijn ouder; die was al groen | n.v.t. |
| Eerste commit van een nieuwe app op main | niets te vergelijken, groen (AC-2) | n.v.t. |
| Squash-merge op main | de squash-commit tegen zijn ouder (AC-6) | n.v.t. |
| Bestand hernoemd met `mv` zonder `git add` | oude pad: AC-9; nieuwe pad telt pas na `git add` | n.v.t. |
| `format:check` met een ongestagede delete | buiten scope: prettier meldt het pad (zie Buiten scope) | n.v.t. |

## Raakt ook

`scripts/kit/basis.mjs` (nieuw), `scripts/kit/ac-toets.mjs`, `scripts/kit/schaduw.mjs`, `scripts/kit/leesbudget.mjs`,
`scripts/kit/ac-dekking.mjs`, `scripts/kit/onderdrukkingen.mjs`, `scripts/kit/check-docs.mjs`, `scripts/kit/check-roadmap.mjs`,
`scripts/kit/check-migrations.mjs`, `scripts/kit/migratie-volgorde.mjs`, `scripts/kit/ratchet.mjs` (geen `inCi` meer, geen
"let op"-regels zonder basis, kopcommentaar), `scripts/kit/gates.mjs` (beschrijving van `pnpm ratchet`),
`test/scripts/ratchet-modules-los.test.ts` (de nieuwe module), de bestaande tests van de herziene AC's, de specs met
herziene AC's, `docs/operations/agent-doorloop.md` (zonder `origin/main` is de ratchet rood), een changelogfragment.
`check:secdef`, `test:db`, `test/security/resources.ts` en permissietests: n.v.t. (geen database, route of permissie).

## Buiten scope

`format:check` en `format` in `package.json` (eigenaarpad, besluit-PR): prettier faalt daar al met het pad in de melding.
`leespad.mjs`, `reviewpakket.mjs`, `leerpunt-bewijs.mjs` en `check-core.mjs`: meting of eigen basisargument, geen gate van
deze soort. Een ongeldig `eslint-suppressions.json` op de basis (onderdrukkingen-ratchet/AC-3) houdt zijn gedrag.

## Testplan

`test/rails/gate-basis.test.ts`: tijdelijke git-repo's per toestand uit de tabel (AC-1 t/m AC-4), de ratchet-kanalen zonder
`origin/main` met en zonder `GITHUB_ACTIONS` (AC-5), een repo op main met een slechte laatste commit (AC-6) en een tekstscan
van de scripts (AC-7). `test/rails/check-docs-index.test.ts`: AC-8 en AC-9 in een tijdelijke repo. Per AC minstens één fout
geval dat rood moet zijn (R-PRINC-04). De tester schrijft eerst de falende tests en de `GEWIJZIGD`-regels in de bestaande
tests; daarna de bouw.

## Open vragen

- **OV-1 ✅ besloten** — Beleid zonder basis: rood, lokaal en in CI, met `git fetch origin main` (opdracht eigenaar
  2026-12-01, WP11).
- **OV-2 ✅ besloten** — "Op main" vraagt ook een schone werkmap voor getrackte bestanden; anders vergelijkt lokaal werk op
  een verse branch met de vorige merge (hoofdsessie, dit ontwerp; de spec-review toetst het).
