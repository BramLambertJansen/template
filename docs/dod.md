# Definition of Done

De reviewer bepaalt eerst welke fase uit `docs/roadmap.md` bij het werk hoort: de fase van de roadmap-items die de PR aanvinkt of raakt. De open items met hun fase staan in `node scripts/kit/feiten.mjs fase`; staat het item daar niet of is de fase onbekend, lees dan de roadmap. Raakt de PR meer fases, loop dan al die fases af; een lagere fase kiezen dan het werk vereist is niet toegestaan. Noteer de gekozen fase met reden in de PR; bij twijfel beslist de eigenaar. Loop daarna "Altijd" en de criteria van de gekozen fase(s) af; noteer bewijs of een concrete reden waarom een criterium niet van toepassing is in de PR.

## Altijd

- [ ] Vereiste checks zijn precies `requiredChecks` in `.claude/decisions.json` (R-CI-01), niet de scripts die toevallig in `package.json` staan. Draai lokaal elke vereiste check met een lokaal commando volgens `node scripts/kit/feiten.mjs gates`; bewijs een check die alleen in CI draait (en het deel van een check dat alleen in CI draait, zoals `pnpm build`) met `pnpm pr:verify <nr>` op de head-SHA (R-CI-08). Noteer per exacte opdracht de uitslag in de PR en lever alleen op met een geslaagde uitslag. Een rode of niet-uitgevoerde check blokkeert, tenzij de eigenaar in de PR expliciet akkoord geeft (wie en waarom). Enige uitzondering: een vereiste check die nog niet bestaat omdat zijn roadmap-item open staat (`[ ]`); meld die als niet uitgevoerd, claim geen groen resultaat en voer nooit een onbekend of alleen gedocumenteerd commando uit alsof het bestaat. `docs/roadmap.md` is een beschermd pad: een item heropenen (`[x]` → `[ ]`) om een check te omzeilen telt niet, en aanvinken of heropenen gebeurt met akkoord van de eigenaar.
- [ ] Een wijziging die een check, hook, script of testconfiguratie verwijdert, hernoemt of afzwakt (ook in `package.json`, `.github/` of `scripts/`) is een blokkerende bevinding tot de eigenaar akkoord geeft. Een weggehaalde check telt niet als "bestaat niet".
- [ ] Draai `pnpm ratchet` ook bij documentatiewijzigingen: check-docs draait alleen daar, los geeft het exit 1.
- [ ] Is het bewijs voor een roadmap-item beschikbaar (checkuitslag of test, eventueel met PR-nummer), dan vinkt dezelfde PR dat item af, met een verwijzing achter het vinkje (testpad, checknaam of PR-nummer; de uitslag staat in de PR) en met akkoord van de eigenaar. Of een spec gebouwd is, volgt uit de AC-dekking: elk levend eigen AC heeft een testbestand dat zijn id noemt (ADR 0104); niemand schrijft een statusregel `gebouwd`, en een bestaande oude gebouwd-regel telt als `goedgekeurd`. Het vinkje verwijst naar een testpad of checknaam, zodat geen nummer nodig is. Een item dat deze PR afrondt maar open blijft, is een bevinding van de reviewer, net als een vinkje zonder bewijs. `pnpm check:roadmap` (in `gate:fast`) eist bij een spec die in deze PR volledig gebouwd wordt en een roadmap-id noemt (`ST-<n>`, "roadmap stuk <n>") een wijziging van `docs/roadmap.md` in dezelfde PR; `check-docs` weigert de oude vorm met `; gevalideerd: <sha>`. Of het juiste item is afgevinkt en of de PR de spec echt af maakt, blijft een oordeel van de reviewer.
- [ ] Elk acceptatiecriterium voor gewijzigd gedrag heeft een inhoudelijke test (geen lege of triviale assertie). Bij wijzigingen zonder gedragsverandering, zoals alleen documentatie, noteer je voor dit criterium “n.v.t.” met reden; toepasselijke documentatiechecks blijven verplicht.
- [ ] Een claim dat iets dichtvalt (fail-closed: hook, check, guard) heeft een test voor elke tak met ontbrekende invoer (geen opname, geen config, lege payload, bestand of proces ontbreekt), niet alleen voor foute of te grote invoer. De reviewer somt die takken op uit de code en meldt een tak zonder test als blokkerende bevinding, tenzij de PR noemt waarom die tak niet te testen is (#504).
- [ ] Geen bestaande migratie gewijzigd. Een bestaande test is alleen gewijzigd als de spec of opdracht het geteste gedrag verandert, en staat met reden in de PR; geen test verwijderd of geskipt zonder akkoord van de eigenaar.
- [ ] Runnerchecks volgen R-RUNNER-01 t/m R-RUNNER-03: vaste opdracht, geïsoleerde teststack, ongewijzigde hostcode. Bij gewijzigde hostcode gebruikt de agent de wegwerp-CI. De hoofdsessie verzamelt werkelijke uitslagen op de juiste SHA; geen routineverzoek aan de eigenaar om tests zelf te draaien.
- [ ] De gekozen route (licht alleen voor beperkte fixes binnen bestaand gedrag; anders volledig) en de rollen die ze vraagt kloppen met framework §8 (R-WERK-02 t/m R-WERK-04); kleine codeomvang verandert dat niet.
- [ ] Bij nieuwe features, pagina's, interacties, migraties, routes of permissies bestaat een passende goedgekeurde spec in `docs/specs/` (template: `docs/template/specs/`); hergebruik mag, een ADR alleen bij de bestaande drempels. Zonder die spec is de PR niet klaar. De status `goedgekeurd` staat in het voorstel en de merge door de eigenaar is het besluit (R-WERK-08). Spec en bouw mogen in één PR na een spec-review (R-WERK-07); in een app gaat kritiek werk (R-WERK-05) eerst in een besluit-PR. De tests van de bouw noemen de AC-id's, zodat de AC-dekking en de dood-padcheck van `check-docs` in diezelfde PR al draaien; een gebouwd AC dat zijn test verliest, is rood in `pnpm ratchet` (R-WERK-08, ADR 0104).

### Beveiliging en data (geldt in elke fase)

- [ ] Nieuwe routes gebruiken `defineRoute` met permissie en hebben een test per verboden rol. Nieuwe foutcodes hebben een tekst in `src/web/copy/errors.ts`.
- [ ] Nieuwe tabellen hebben RLS aan en geforceerd, expliciete grants en een pgTAP-test per policy.
- [ ] De securitysuite (`test/security/`, `db/tests/security.sql`) is groen in `pnpm test:db`; een nieuwe resource staat in `test/security/resources.ts` met ingevulde samples.
- [ ] Nieuwe `unsafeCast`-aanroepen hebben een reden.
- [ ] Een wijziging aan de CSRF-middleware heeft de testmatrix uit ADR 0041 als tests (R-TEST-05) (`src/core/api/http/csrf.test.ts`).

## Fase 0 — Bewijs

- [ ] Voor elk bewijscriterium dat de roadmap aan het werk koppelt, noteer de uitvoerder, exacte testopzet en meetbare uitkomst. Bewijs waarvoor de eigenaar de lokale stack moet starten, is niet afgevinkt op basis van alleen code of documentatie.
- [ ] Leg de uitkomst vast in de ADR die de roadmap daarvoor aanwijst; maak geen nieuwe beslissing zonder eigenaarakkoord.

## Fase 1 — Fundament

- [ ] Voor elke gebouwde capability zijn de toepasselijke check, test en documentatie bijgewerkt; roadmap-items blijven open totdat de checkuitslag of het bewijs beschikbaar is.

## Features (fase 1 stuk 3 "gebruikersbeheer" en elke feature in fase 2)

- [ ] Elk acceptatiecriterium uit de toepasselijke goedgekeurde spec, of bij een lichte fix de verwachte uitkomst uit opdracht/PR, is gedekt door een inhoudelijke test; meld ontbrekende criteria afzonderlijk.
- [ ] Bij schermwerk: voer `pnpm ui:check` uit (375 en 1280 px + axe) en noteer de uitslag; claim geen UI-check als geslaagd die niet draaide.
- [ ] De feature volgt het gouden pad (`docs/gouden-pad.md`); een resource met een eigenaar per rij begint met `pnpm new:resource <naam>` (eerst het spec-skelet, na `goedgekeurd` de code). Past de generator niet (bijv. een view of security definer-functies), meld dat in de PR.

## Fase 3 — Release

- [ ] Volg de releasecriteria uit `docs/framework.md` §10 (R-REL-01 t/m R-REL-03) en de runbook van de gekozen host. Toon bewijs voor staging, schema-compatibiliteit, smoketest en vereiste CI-checks.
- [ ] Productierelease vereist de expliciete goedkeuring van de eigenaar via de beschermde omgeving; een agent voert die goedkeuring of release niet zelf uit.
