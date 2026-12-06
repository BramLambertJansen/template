---
status: goedgekeurd
namespace: vereiste-checks
---

# Register van de vereiste checks: wat lokaal draait en wat alleen in CI

## Doel

Een agent weet zonder te gokken welke vereiste check hij lokaal draait en welke hij alleen met CI-bewijs aantoont, en de
bindende docs noemen geen `pnpm`-script dat niet bestaat (review 2026-12-01, WP12, besluit B5: `pnpm build` blijft alleen
in CI).

## Rollen en wie wat ziet

Geen gebruikersrollen. Agents en de eigenaar lezen `node scripts/kit/feiten.mjs gates` en `docs/dod.md`; `pnpm ratchet`
(lokaal, pre-push, CI) toetst de scriptnamen in de docs.

## Datawijzigingen (met grants)

n.v.t. — geen database; alleen `scripts/kit/` en docs.

## Routes en foutcodes

n.v.t. — geen API-routes.

## Koppeling

n.v.t. — geen externe dienst.

## Kopieer de vorm van

- `scripts/kit/gates.mjs` — het gate-register als data met een test (`test/rails/gates.test.ts`).
- `scripts/kit/feiten.mjs` — de sectie `specs` met een eigen `json` en `inhoud` (`specsTekst`); `codeSecties.gates` in
  `scripts/kit/feiten-secties.mjs` krijgt zo'n splitsing in plaats van `plain`.
- `scripts/kit/check-docs.mjs` — `identifierViolations` voor de scriptcheck en zijn sleutelvorm.

## Hergebruik en UX

n.v.t. — geen UI. Tekst van een vereiste check in `feiten.mjs gates` (één regel per check, na de gates):

- met lokaal commando: `- vereist <check> · lokaal: <commando> · <wat alleen in CI draait, als dat er is>`
- zonder: `- vereist <check> · alleen CI · bewijs: pnpm pr:verify <nr> op de head-SHA (R-CI-08)`
- de rij met lokaal commando en een `alleenCi` eindigt op `· alleen in CI: <alleenCi>; bewijs: pnpm pr:verify <nr> op de head-SHA (R-CI-08)`

## Ontwerp

`scripts/kit/gates.mjs` exporteert naast `gates` een lijst `vereisteChecks` van `{ check, lokaal, alleenCi }`: `check` is
een naam uit `requiredChecks` in `.claude/decisions.json` (zelfde volgorde), `lokaal` een `pnpm`-commando of null, en
`alleenCi` een korte tekst over wat daarvan alleen in CI draait, of null. Indeling:

| Check | Lokaal | Alleen in CI |
|---|---|---|
| `gate:fast` | `pnpm gate:fast` | `pnpm build` (tsc -b en vite build) in het deel `checks` (besluit B5) en de kooi-proef (`node scripts/kit/kooi.mjs --proef` met bubblewrap) |
| `gate:slow` | `pnpm gate:slow` (in de runner, R-TOOL-02) | null |
| `check:new-resource` | `pnpm check:new-resource` | de kooi-proef |
| `secrets`, `image`, `check-core`, `codeql (javascript-typescript)`, `codeql (actions)`, `osv-scanner`, `leerpunt-bewijs` | null | de hele check |

`feiten.mjs gates` blijft één array (met `--json` de waarde onder `gates`). De gaterijen houden hun vorm (`{ script, soort, bewaakt }`, `soort` `snel` of `traag`);
daarna volgt per vereiste check een rij `{ soort: 'vereist', check, lokaal, alleenCi, bewijs }`, met `bewijs` altijd
`pnpm pr:verify <nr> op de head-SHA (R-CI-08)`: de CI-uitslag op de head-SHA is het bouwbewijs voor elke vereiste check. De
tekst komt uit een eigen weergave volgens Hergebruik en UX (de sectie gebruikt geen `plain` meer); de gaterijen blijven
in tekst gelijk aan nu. Een stap in `ci.yml` die nooit rood wordt (`check:docs-drift`, `leespad`) hoort niet in `alleenCi`. `docs/dod.md` "Always", eerste punt: draai lokaal elke vereiste check met een
lokaal commando; bewijs de rest, en `pnpm build`, met `pnpm pr:verify <nr>` op de head-SHA (R-CI-08).

`check-docs` toetst `pnpm <script>` tegen `package.json` ook in `docs/framework.md`, `docs/dod.md`, `docs/gouden-pad.md` en
elk getrackt `.md`-bestand onder `docs/operations/`; de padregel van `identifierViolations` houdt haar bereik (AGENTS.md,
CLAUDE.md, `.claude/**`). R-CI-01 noemt runner `ubuntu-26.04`, wat alle workflows al gebruiken.

## Acceptatiecriteria

- **vereiste-checks/AC-1** — Gegeven `scripts/kit/gates.mjs`, dan is de lijst `check` van `vereisteChecks` gelijk aan
  `requiredChecks` in `.claude/decisions.json`, in dezelfde volgorde; elk niet-null `lokaal` begint met `pnpm <script>` en
  dat script staat in `package.json`; `gate:fast` heeft een `alleenCi` die `pnpm build` en `kooi.mjs --proef` noemt en
  `check:new-resource` een die `kooi.mjs --proef` noemt, en `.github/workflows/ci.yml` draait beide stappen in de jobs
  `gate-fast-part` (`pnpm build` in het deel `checks`) en, voor de kooi-proef, ook in de job van `check:new-resource`. Een vereiste check die ontbreekt of te veel is, laat de
  test falen. Toets: `test/rails/vereiste-checks.test.ts`
- **vereiste-checks/AC-2** — Gegeven `node scripts/kit/feiten.mjs gates`, dan staat na de gates voor elke vereiste check
  precies één regel in de vorm uit Hergebruik en UX: met lokaal commando `lokaal: <commando>`, zonder `alleen CI` en
  `pnpm pr:verify <nr>`; de regel van `gate:fast` noemt `pnpm build`. Met `--json` is de uitvoer één array: de gaterijen
  ongewijzigd, daarna per vereiste check een rij met precies `soort: 'vereist'`, `check`, `lokaal`, `alleenCi` en
  `bewijs`. Toets: `test/rails/vereiste-checks.test.ts`
- **vereiste-checks/AC-3** — Gegeven `docs/dod.md`, dan zegt het eerste punt onder "Always" dat je lokaal de vereiste
  checks met een lokaal commando draait, verwijst het naar `node scripts/kit/feiten.mjs gates` en zegt het dat een check
  die alleen in CI draait bewezen wordt met `pnpm pr:verify <nr>` op de head-SHA; de zin "Voer elke vereiste check uit die
  al bestaat" staat er niet meer. De rest van het punt (geslaagde uitslag, akkoord van de eigenaar, de uitzondering voor een
  check met een open roadmap-item, de regel over `docs/roadmap.md`) blijft. Toets: `test/rails/vereiste-checks.test.ts`
- **vereiste-checks/AC-4** — Gegeven een tijdelijke repo met `pnpm bestaat-niet` tussen backticks in `docs/framework.md`,
  `docs/dod.md`, `docs/gouden-pad.md` of `docs/operations/recepten.md`, wanneer `docsViolations` draait, dan per bestand een
  overtreding `docs:<bestand>:script:bestaat-niet`; met een script dat bestaat, of een pnpm-commando zoals `pnpm install`,
  niets; een niet-bestaand pad tussen backticks in die bestanden geeft geen `:pad:`-overtreding uit deze regel (de eigen
  padregel van `docs/framework.md`, regel 9 van `check-docs`, blijft). Toets:
  `test/rails/check-docs-scripts.test.ts`
- **vereiste-checks/AC-5** — Gegeven `docs/framework.md`, dan noemt R-CI-01 de runner `ubuntu-26.04`, en elke `runs-on:` in
  `.github/workflows/*.yml` is precies die runner. Toets: `test/scripts/github-ruleset.test.ts`

## Randgevallen

| Situatie | Gedrag | Foutcode |
|---|---|---|
| Nieuwe vereiste check in `decisions.json` zonder registerrij | test rood (AC-1) | n.v.t. |
| Script hernoemd, framework noemt de oude naam | `pnpm ratchet` rood (AC-4) | n.v.t. |
| `pnpm build` rood in CI, lokaal `gate:fast` groen | verwacht (B5); `feiten.mjs gates` noemt het, bewijs via `pr:verify` | n.v.t. |
| Workflow naar een nieuwe runner zonder R-CI-01 | test rood (AC-5) | n.v.t. |

## Raakt ook

`scripts/kit/gates.mjs` (export, kopcommentaar: de zin "check-docs neemt dat over" klopt niet en vervalt, en het
`bewaakt`-veld van `ratchet` noemt de scriptnamen in framework, dod, gouden pad en `docs/operations/`),
`docs/framework.md` R-ROLE-10 (noemt het vervallen script als `rolhek:overnemen` zonder `pnpm`-vorm, anders is de uitgebreide
check meteen rood; het enige geval vandaag) en R-CI-04 (pre-push draait `gate:fast` zoals CI, zonder de alleen-CI-stappen
uit `feiten.mjs gates`),
`scripts/kit/feiten-secties.mjs`, `scripts/kit/check-docs.mjs` (bereik en kopcommentaar), `docs/dod.md`, `docs/framework.md`
R-CI-01, een changelogfragment. `.github/workflows/ci.yml` (het AppArmor-commentaar noemt 24.04) blijft: `.github/` is een
eigenaarpad met `altijdVragen`; dat commentaar beschrijft een eigenschap van Ubuntu, geen runnerkeuze. `check:secdef`,
`test:db`, `test/security/resources.ts` en permissietests: n.v.t.

## Buiten scope

`pnpm build` in `gate:fast` (besluit B5: nee). De padregel van `identifierViolations` uitbreiden naar de docs (veel
voorbeeldpaden in proza). `bestand:regel`-verwijzingen en verboden formuleringen (meta-gate uit de review, ander pakket).

## Testplan

`test/rails/vereiste-checks.test.ts` leest `gates.mjs`, `decisions.json`, `ci.yml`, `docs/dod.md` en draait
`feiten.mjs gates` (tekst en `--json`). `test/rails/check-docs-scripts.test.ts`: een tijdelijke repo per bronbestand, zoals de
bestaande check-docs-tests. `test/scripts/github-ruleset.test.ts` krijgt de runnertoets. De tester schrijft ze eerst.

## Open vragen

- **OV-1 ✅ besloten** — `pnpm build` blijft alleen in CI; register en `feiten.mjs gates` noemen dat (eigenaar 2026-12-01,
  B5).
