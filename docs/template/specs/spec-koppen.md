---
status: goedgekeurd
namespace: spec-koppen
---

# Elke kop van het spec-sjabloon staat erin

## Doel

Een nieuwe of gewijzigde spec heeft elke kop van haar sjabloon, met inhoud; een kop die niet van toepassing is, blijft staan
met "n.v.t. — reden" (besluit eigenaar B2, review 2026-12-01, bevinding `spec-skeleton-omit-heads`), zodat een spec-auteur
niet hoeft te gokken en de spec-review niet over de vorm discussieert.

## Rollen en wie wat ziet

Geen gebruikersrollen: een check in `pnpm ratchet` (lokaal, pre-push via `gate:fast`, CI). Wie een spec schrijft (architect
in een app, hoofdsessie in de template) ziet de melding met spec, kop en wat ontbreekt.

## Datawijzigingen (met grants)

n.v.t. — geen database.

## Routes en foutcodes

n.v.t. — geen route of permissie.

## Koppeling

n.v.t. — geen externe dienst.

## Kopieer de vorm van

- `scripts/kit/check-docs.mjs` — `dekkingKrimp`: per spec in de werkmap de tekst op de merge-base (met hernoemingen) uit
  `dekkingTegenBasis`, strikt via `docsKrimp`; `sjabloonViolations` voor de mini-marker. Niet `sectie`: die escapet de
  kop niet en matcht met `\b`; een kop wordt hier ge-escapet en verankerd vergeleken (`^## <kop>\s*$`).
- `scripts/kit/ac-toets.mjs` — `acItems` en `normaliseer`: wanneer een AC-item nieuw of gewijzigd is (AC-3).

## Hergebruik en UX

n.v.t. — geen UI; de melding volgt de vorm van de andere ratchetmeldingen (`✗ <check>: <sleutel>` en een regel uitleg).

## Acceptatiecriteria

Het volledige sjabloon heeft de koppen Doel, Rollen en wie wat ziet, Datawijzigingen (met grants), Routes en foutcodes,
Koppeling, Kopieer de vorm van, Hergebruik en UX, Acceptatiecriteria, Randgevallen, Raakt ook, Buiten scope, Testplan en
Open vragen. Het mini-sjabloon (`sjabloon: mini` in de frontmatter) heeft Doel, Rollen en wie wat ziet, Routes en
foutcodes, Kopieer de vorm van, Acceptatiecriteria, Hergebruik en UX, Datawijzigingen (met grants) en Open vragen. Een kop
telt als hij als regel `## <kop>` voorkomt, eventueel met witruimte erachter (`## Doel en scope` is niet de kop Doel); de
volgorde telt niet. Een spec is een bestand
volgens `SPEC_BESTAND` dat getrackt is, zoals het in de werkmap staat.

- **spec-koppen/AC-1** — Gegeven een spec die op de merge-base met origin/main niet bestaat en een kop van haar sjabloon
  mist, wanneer `pnpm ratchet` draait, dan is de uitslag rood met sleutel `docs:<spec>:kop-ontbreekt:<kop>` en een melding
  die spec en kop noemt en zegt dat een kop die niet van toepassing is blijft staan met "n.v.t. — reden"; een mini-spec
  wordt getoetst tegen de mini-koppen, en een kop die alleen in het volledige sjabloon staat, mag in een mini-spec ontbreken.
  Toets: `test/rails/spec-koppen.test.ts`
- **spec-koppen/AC-2** — Gegeven zo'n spec met een kop van haar sjabloon waaronder tot de volgende `## `-kop alleen
  witruimte of HTML-commentaar staat, of alleen "n.v.t." zonder reden (ook "n.v.t" of "N.v.t." met alleen leestekens of
  streepjes erachter), dan is de uitslag rood met sleutel `docs:<spec>:kop-leeg:<kop>`. Tekst onder een `### `-subkop telt
  als inhoud; "n.v.t. — geen database." telt als inhoud. Toets: `test/rails/spec-koppen.test.ts`
- **spec-koppen/AC-3** — AC-1 en AC-2 gelden ook voor een spec die op de merge-base bestaat en gewijzigd is: ze heeft een
  eigen AC-item dat daar niet gelijk genormaliseerd voorkomt (zoals ac-toets/AC-2 het bepaalt), of haar verzameling
  `## `-regels verschilt van die op de merge-base; herkent git het bestand als hernoemd (`git diff -M`), dan wordt
  vergeleken met het oude pad. Geen melding voor een spec die alleen elders in de tekst verandert (een link, een pad, een
  zin buiten de AC-items), die alleen hernoemd is, voor een spec met
  `status: vervallen` en voor bestanden buiten `SPEC_BESTAND` (zoals `_template.md`, `_mini.md` en `archief/`). Zonder
  merge-base toetst de regel niets; de melding daarvan geeft de bestaande `zonderBasis`.
  Toets: `test/rails/spec-koppen.test.ts`
- **spec-koppen/AC-4** — De regel draait in `docsKrimp` van `scripts/kit/check-docs.mjs`: een overtreding is altijd rood en
  `pnpm ratchet:update` neemt haar niet op in `.kit/baseline.json`. Toets: `test/rails/spec-koppen.test.ts`
- **spec-koppen/AC-5** — De lijsten `KOPPEN_VOL` en `KOPPEN_MINI` die `scripts/kit/check-docs.mjs` exporteert, zijn precies
  de `## `-koppen van `docs/specs/_template.md` en `scripts/kit/templates/spec.md.tmpl` (vol) en van `docs/specs/_mini.md`
  (mini), als verzameling (de volgorde mag verschillen); geen van die drie sjablonen bevat het woord "weglaten" of een
  zin met "laat" gevolgd door "weg", en elk noemt "n.v.t. — reden". Ook `.claude/skills/spec/SKILL.md`, die de regel
  herhaalt, noemt "n.v.t. — reden" en bevat "weglaten" alleen als "nooit weglaten" en geen zin met "laat" gevolgd door
  "weg". `.claude/agents/architect.md` (Engels, english-conversion-rulebook/AC-14) noemt "n/a — reason", bevat "omit"
  alleen als "never omit" en geen zin met "leave" gevolgd door "out". Toets: `test/rails/spec-koppen.test.ts`

## Randgevallen

| Situatie | Gedrag | Foutcode |
|---|---|---|
| Bestaande spec, ongewijzigd, mist koppen | geen melding (AC-3; geen massawijziging) | n.v.t. |
| Bestaande spec, één AC gewijzigd, mist koppen | rood (AC-3): de auteur vult de koppen aan | n.v.t. |
| Bestaande spec, alleen een link of pad aangepast | geen melding (AC-3) | n.v.t. |
| Bestaande spec krijgt een kop erbij | kopset gewijzigd: rood als er dan nog een kop ontbreekt (AC-3) | n.v.t. |
| Spec alleen hernoemd | geen melding (AC-3) | n.v.t. |
| Kop met andere hoofdletters of extra tekst (`## Doel en scope`) | telt niet als die kop (AC-1) | n.v.t. |
| Extra kop die niet in het sjabloon staat | mag | n.v.t. |
| Kop alleen met een tabelkop of plaatshouder (`<één zin>`) | telt als inhoud; de spec-review vangt een vergeten plaatshouder | n.v.t. |
| Het skelet van `pnpm new:resource` | heeft elke kop met inhoud, zodat een vers skelet niet rood is | n.v.t. |
| Spec niet getrackt | telt pas na `git add`, zoals bij `check-docs` | n.v.t. |
| `## `-regel in een fenced codeblok | telt als kop (zoals `sectie` in check-docs); vermijd zo'n regel in een spec | n.v.t. |
| Hernoemde spec zonder `namespace:` | de namen van het oude en het nieuwe pad tellen als eigen, in beide teksten (AC-3) | n.v.t. |

## Raakt ook

`scripts/kit/check-docs.mjs` (regel 23 in het kopcommentaar, `docsKrimp`, de exports), `docs/specs/_template.md`,
`docs/specs/_mini.md`, `scripts/kit/templates/spec.md.tmpl`, skill `spec` stap 1 en 2, R-WERK-07 en R-WERK-18 in
`docs/framework.md`, `scripts/kit/gates.mjs` (beschrijving van `pnpm ratchet`), `test/rails/new-resource-spec-vorm.test.ts`
als die het skelet toetst, een changelogfragment. De teksten die de regel noemen landen in dezelfde PR als de bouw.
`MINI_KOPPEN` (regel 3, vijf koppen, alle mini-specs) blijft ongewijzigd naast `KOPPEN_MINI` (alleen nieuw of gewijzigd),
zodat bestaande mini-specs niet rood worden. `check:migrations`, `check:secdef`, `test:db`/policies,
`test/security/resources.ts` en permissietests: n.v.t. (geen database, route of permissie).

## Buiten scope

Bestaande specs aanvullen (opdracht WP13: geen massawijziging); de volgorde van de koppen; toetsen of een plaatshouder is
ingevuld.

## Testplan

`test/rails/spec-koppen.test.ts`: per AC een tijdelijke git-repository met een `origin/main` (basis) en een werkmap (head),
zoals `test/rails/ac-toets.test.ts`, en `docsKrimp` als ingang; AC-5 leest de drie sjablonen uit de repo. Per AC minstens
één fout geval dat rood moet zijn (R-PRINC-04).

## Open vragen

- **OV-1 ✅ besloten** — Een kop die niet van toepassing is, blijft staan met "n.v.t. — reden" (eigenaar B2, 2026-12-01).
- **OV-2 ✅ besloten** — De regel geldt voor nieuwe en gewijzigde specs, bestaande specs blijven zoals ze zijn (opdracht
  WP13, 2026-12-01).
- **OV-3 ✅ besloten** — "Gewijzigd" is een nieuw of gewijzigd AC-item of een gewijzigde kopset, niet elke tekstwijziging,
  zodat een linkfix of padhernoeming over veel specs geen koppen afdwingt (eigenaar liet de keuze aan de hoofdsessie,
  stabiliteit voorop, 2026-12-01).
