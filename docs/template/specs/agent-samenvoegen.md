---
status: goedgekeurd # #796
namespace: agent-samenvoegen
---

# De agent werkt onder het eigenaaraccount; het mergescript beslist op de padtabel

## Doel

Werk komt zonder handwerk van de eigenaar op `main`: de agent werkt onder het account van de eigenaar, het mergescript voegt
een PR zonder eigenaarpad samen bij groene checks, en een PR met een eigenaarpad voegt de eigenaar samen met één klik
(ADR 0093). Naast de padtabel kijkt het script naar één stuk inhoud: een gewijzigde statusregel van een spec is altijd
een eigenaarbesluit (AC-12, besluit B1).

## Rollen en wie wat ziet

- **Eigenaar:** voegt een PR met een eigenaarpad samen op GitHub (browser of telefoon). Geeft in de vraagprompt akkoord voor
  het rulesetscript; draait zelf geen terminalcommando's voor dit onderwerp.
- **Hoofdsessie:** opent de PR onder het account van de eigenaar, wacht op de CI (`pnpm pr:verify <nr> --watch`) en draait dan
  `pnpm pr:merge <nr>`. Draait `scripts/github-ruleset.sh` alleen na akkoord van de eigenaar in de vraagprompt.
- **Subagents:** geen push, PR of samenvoeging (ongewijzigd, R-ROLE-12).
- **GitHub:** de ruleset op `main` eist een PR en groene verplichte checks, voor iedereen, zonder bypass. Tussen een vrij en een
  eigenaarpad maakt GitHub geen onderscheid meer; dat doet het mergescript (vangnet, geen grens).

## Datawijzigingen (met grants)

n.v.t. — geen database en geen migratie; alleen documentatie, checks en `.claude/settings.json`.

## Routes en foutcodes

n.v.t. — geen API-route.

## Koppeling

n.v.t. — geen externe dienst; `gh api` is een bestaand gereedschap van de agent.

## Kopieer de vorm van

- `scripts/kit/pr-merge.mjs` — pure functies die redenen teruggeven, een `Api`-functie als parameter, elke aanroep afgevangen,
  één schrijfactie aan het eind.
- `test/scripts/pr-merge.test.ts` — unit-tests met een nep-API per endpoint.

## Hergebruik en UX

Geen UI. Uitvoer in het Nederlands, zoals nu: bij succes de bestaande slotregels (`slotRegels`: de melding en de
steekproefregel), bij een reden exit 1 met `Geen merge (ADR 0069):` en per reden een regel. Hergebruik: `padNiveau`,
`samengevoegd`, `afgeleid` en `globMatch` uit `rails/hooks/lib/padtabel.mjs`; `prRedenen`, `checkRedenen`, `mainRedenen`,
`alle` en `bestandOp` in het mergescript blijven.

## Acceptatiecriteria

- **agent-samenvoegen/AC-1** — Padtoets, template: gegeven een padtabel waarvan `onderhoud.repository` gelijk is aan de
  repository, dan is een pad beschermd als zijn besluit niet `agent` is (`src/web/x.tsx` (voorbeeld) en `docs/x.md`
  (voorbeeld) vrij; `docs/roadmap.md`, `src/x.test.ts` (voorbeeld), `scripts/x.mjs` (voorbeeld), `package.json` en een pad
  zonder passende glob beschermd). Toets: `test/scripts/pr-merge-samenvoegen.test.ts`
- **agent-samenvoegen/AC-2** — Padtoets, app: gegeven een padtabel zonder `onderhoud` of met een andere repository, dan is een
  pad alleen beschermd als zijn besluit `besluit-pr` is, zijn schrijfniveau `voorReview` of `altijdVragen` is, een glob uit
  `migraties` past, of het onder `src/core/` of `docs/template/` valt. Vrij: `src/x.test.ts` (voorbeeld),
  `test/x.test.ts` (voorbeeld), `docs/roadmap.md`, `docs/specs/x.md` (voorbeeld), `src/api/app.ts`, `deploy/x/y.ts` (voorbeeld) en
  `src/web/x.tsx` (voorbeeld). Beschermd: `.github/workflows/x.yml` (voorbeeld), `package.json`, `scripts/x.mjs` (voorbeeld),
  `AGENTS.md`, `eslint.config.js`, `.claude/agents/x.md` (voorbeeld), `docs/adr/0001-x.md` (voorbeeld),
  `db/migrations/1_x.sql` (voorbeeld), `src/core/api/auth/x.ts` (voorbeeld), `src/core/web/x.tsx` (voorbeeld) en
  `docs/template/adr/x.md` (voorbeeld).
  Rijen uit `.claude/gates.app.json` op `main` tellen mee met strengste-wint: een rij met `besluit-pr` of schrijven
  `voorReview` maakt het pad beschermd, een rij met alleen `eigenaar` of `gate` niet. Toets: `test/scripts/pr-merge-samenvoegen.test.ts`
- **agent-samenvoegen/AC-3** — Het mergescript leest de bestanden van de PR via `repos/<repo>/pulls/<nr>/files` (alle
  pagina's) en toetst van elk bestand `filename` en, als het er is, `previous_filename`, tegen de padtabel op de kop van
  `main` (`.claude/gates.json`, in een app samengevoegd met `.claude/gates.app.json`). Raakt er één een beschermd pad, dan is
  de reden `raakt een beschermd pad (<hoogstens vijf paden>[, en <n> meer]): de eigenaar voegt samen` en volgt geen
  schrijfactie. Een onleesbare lijst, meer dan tien pagina's, een bestand zonder `filename`, of een onleesbare padtabel op
  `main` (ook een `gates.app.json` dat bestaat maar geen geldige JSON is) geeft de reden
  `de bestanden van de PR of de padtabel op main zijn niet te lezen: de eigenaar voegt samen`. Een `gates.app.json` dat niet
  bestaat (404) telt als leeg. Toets: `test/scripts/pr-merge-samenvoegen.test.ts`
- **agent-samenvoegen/AC-4** — Samenvoegen: zonder reden uit de modus (`merge` is `niet-kritiek`; een andere modus stopt nog
  steeds als eerste), `prRedenen`, de padtoets, `checkRedenen` en `mainRedenen` voegt het script samen met squash en de
  head-SHA als voorwaarde, en drukt het de bestaande slotregels af. Elke reden betekent geen schrijfactie. De grenscontrole
  van templateregime/AC-14 bestaat niet meer: `grensRedenen` en de vier `REDEN_`-teksten zijn weg, en een repository zonder
  ruleset, met een bypass of met fouten in `CODEOWNERS` geeft daar geen reden. Toets: `test/scripts/pr-merge-samenvoegen.test.ts`
- **agent-samenvoegen/AC-5** — Rulesetscript: de payload heeft `require_code_owner_review` gelijk aan `false` en een lege
  `bypass_actors`; de optie `--bypass-beheerder` bestaat niet meer (exit 2 met de gebruiksregel); de overige regels en de
  melding voor een privé-repo zonder betaald abonnement zijn ongewijzigd. De controle op fouten in `CODEOWNERS` na het zetten
  vervalt. Toets: `test/scripts/github-ruleset-templateregime.test.ts`
- **agent-samenvoegen/AC-6** — Weg zijn `scripts/kit/agent-token.mjs` (vervallen),
  `test/scripts/agent-token.test.ts` (vervallen) en `test/scripts/merge-ruleset.test.ts` (vervallen); de tests van AC-3 en AC-4 vervangen die laatste. De spec van het
  tokenscript is verwijderd; in de spec `templateregime` zijn templateregime/AC-1, -6 en -14 en het deel van templateregime/AC-7 over de
  inhoudstoets gemarkeerd als vervallen door ADR 0093. Eigenaarakkoord voor het verwijderen van die tests via deze spec
  (R-TEST-02). Toets: `test/scripts/pr-merge-samenvoegen.test.ts`
- **agent-samenvoegen/AC-7** — Vervallen door ADR 0100 (procesbewijs is geen acceptatiecriterium). Was: Bewijs na de merge, in de eerste PR daarna zonder beschermd pad: de hoofdsessie opent hem onder
  het account van de eigenaar en voegt hem bij groene checks samen met `pnpm pr:merge`; de uitvoer staat in de thread. En op
  een PR met een beschermd pad weigert het script met de reden uit AC-3; die uitvoer staat in die PR. Vooraf sluit de
  hoofdsessie proef-PR #795 zonder merge.
- **agent-samenvoegen/AC-8** — `pnpm pr:merge <nr>`
  (`scripts/kit/pr-merge.mjs`) leest modus en kop van `main` via REST (`GET …/branches/main`,
  `GET …/contents/.claude/gates.json?ref=<sha>`), niet uit de lokale `origin/main`; ontbrekend of onleesbaar telt als
  `"eigenaar"`. `requiredChecks` komt uit `.claude/decisions.json` op dezelfde main-SHA. Een reden, elk met een eigen regel en
  exit 1 zonder schrijfactie: modus niet `niet-kritiek`; PR dicht, draft, basis niet `main`, een fork, head niet gelijk aan de
  lokale HEAD; een verplichte check op de head ontbreekt, is niet `success` of komt van een andere app; de laatste uitslag op
  de kop van `main` is niet `success`, loopt nog of ontbreekt. Een ongeldig argument (leeg, `0`, twee nummers, `7;x`, `abc`)
  geeft `Gebruik: pnpm pr:merge <nummer>`. Samenvoegen alleen via `PUT /repos/{repo}/pulls/{nr}/merge` met
  `merge_method=squash` en `sha=<head-SHA>`; alleen REST. Bewijs nu: `test/scripts/pr-merge.test.ts:73`. Toets: `test/scripts/pr-merge.test.ts`
- **agent-samenvoegen/AC-9** — Het rolhek weigert elke
  rol `gh pr merge`, `gh api …/merge` en auto-merge, en geeft alleen de hoofdsessie in de repo-root `allow` voor precies
  `pnpm pr:merge <nr>` (`<nr>` cijfers), als `trustedMerge` waar is: modus `niet-kritiek` in het anker en `MERGE_FILES`
  (`HOST_FILES` uit `rails/hooks/lib/runner-authority.mjs` plus `rails`) lokaal en gecommit gelijk aan het anker, zonder
  geplante `gh`, `git` of `node` (ook `.exe`) in `node_modules/.bin`; anders `deny` met de reden. Elke andere vorm
  (`node scripts/kit/pr-merge.mjs`, `pnpm run pr:merge`, een omhulsel, een glob, een extra argument) en elke subagent:
  `deny`. Lezen van het script met `cat`, `head`, `tail`, `grep`, `wc`, `ls`, `diff`, `stat` of git `log`, `show`, `diff`,
  `blame`, `ls-files`, `grep` blijft vrij. `.claude/settings.json` houdt `deny` voor `Bash(gh pr merge*)`,
  onder meer `Bash(gh api */merge*)`, `Bash(gh api */auto*merge*)` en `Bash(gh api *mergePullRequest*)` (agent-recepten/AC-9),
  `ask` voor `Bash(pnpm pr:merge *)`, `pnpm pr:merge *` in `sandbox.excludedCommands`, en geen `allow`-regel met
  `pr:merge`. Toets: `test/hooks/rolhek-pr-merge.test.ts`.
- **agent-samenvoegen/AC-10** — Een externe
  reviewdienst is geen voorwaarde: `beoordeelMerge` leest geen reacties, check-suites, reviews, inline-commentaar of
  branch-PR's, en een 👀 of een samenvatting (ook met open punten) van een reviewbot geeft geen reden. `slotRegels(nummer,
  head)` geeft precies twee regels: de slotregel en `Meld deze merge als steekproef (ADR 0069 punt 5).` (`STEEKPROEF`). Bewijs
  nu: `test/scripts/pr-merge-omvang-steekproef.test.ts:93`. Toets: `test/scripts/pr-merge-omvang-steekproef.test.ts`
- **agent-samenvoegen/AC-11** — Geen externe
  reviewdienst in de actieve werkstraat: `git grep --untracked -I -i -n <naam van de dienst>` over `scripts`, `.claude`,
  `README.md`, `docs/operations`, `test`, `src`, `rails`, `db`, `e2e`, `.github`, `package.json`, `AGENTS.md`, `CLAUDE.md`,
  `docs/framework.md` en `docs/dod.md`, zonder `test/rails/fixtures`, geeft alleen de docs-test zelf en in
  `test/scripts/pr-merge-omvang-steekproef.test.ts` de regels die de botnaam of de marker nabouwen. Bewijs nu:
  `test/docs/geen-externe-review-docs.test.ts:76` en `:104`. Toets: `test/docs/geen-externe-review-docs.test.ts`
- **agent-samenvoegen/AC-12** — Specstatus blijft een eigenaarbesluit (besluit B1, 2026-12-01): een pad is een specpad als
  het onder `docs/specs/` of `docs/template/specs/` valt en op `.md` eindigt. Een bestand uit `pulls/<nr>/files` raakt de
  statusregel van een spec (`specStatusGeraakt(item)` is `true`) als:
  (a) `filename` of `previous_filename` een specpad is en zijn `patch` een toegevoegde of verwijderde regel heeft die direct
  na de `+` of `-` begint met `status:` (de kopregels `+++` en `---` tellen niet; ook een wijziging van alleen het
  commentaar `# #<PR>` op die regel telt);
  (b) `filename` of `previous_filename` een specpad is, `patch` geen tekst is (ontbreekt of `null`: te groot of binair) en
  `changes` niet het getal 0 is (ontbreekt of een ander type telt als geraakt);
  (c) `previous_filename` bestaat en precies één van `filename` en `previous_filename` een specpad is (een spec komt de map
  in of gaat eruit, ook bij `changes` 0 en `status` `renamed` of `copied`).
  Een hernoemde spec binnen de specmappen zonder wijziging (`changes` 0, geen `patch`) raakt hem niet. Elke status telt
  even zwaar, ook terug naar `voorstel` en `gebouwd` naar `goedgekeurd` (R-WORK-08). Raakt er één de statusregel, dan is de
  reden `wijzigt de statusregel van een spec (<hoogstens vijf paden>[, en <n> meer]): de eigenaar voegt samen`, met per
  bestand `filename`, ontdubbeld in de volgorde van de lijst, en volgt geen schrijfactie. De toets geldt in de template
  en in een app, naast de padtoets van AC-3 en uit dezelfde bestandenlijst (één keer gelezen); in de template is een spec
  al een eigenaarpad, dus daar komt alleen een tweede reden bij. Een onleesbare lijst geeft alleen de reden van AC-3.
  `specStatusGeraakt` staat in `scripts/kit/merge-door.mjs`, dat alleen ingebouwde modules van Node en
  `rails/hooks/lib/padtabel.mjs` importeert (zodat `feiten.mjs pad` ook zonder toolchain werkt). Toets:
  `test/scripts/merge-specstatus.test.ts`
- **agent-samenvoegen/AC-13** — Wie merget, per pad: `node scripts/kit/feiten.mjs pad <pad>` zet achter de bestaande regel
  `, merge eigenaar` of `, merge hoofdsessie`, volgens dezelfde functie als het mergescript (`beschermdPad`, verhuisd naar
  `scripts/kit/merge-door.mjs`; het mergescript exporteert hem verder). Alles komt uit de padtabel in de werkmap
  (samengevoegd met het app-bestand): met `onderhoud` de template (de repository uit `onderhoud`), zonder een app. Is
  `merge` daar niet `niet-kritiek` (ook ontbrekend), dan is het altijd `, merge eigenaar (modus)`. Voor een specpad dat de
  hoofdsessie anders zou mergen, volgt ` (statusregel van een spec: eigenaar)`. Voorbeelden met modus `niet-kritiek`,
  template: `src/web/x.tsx` (voorbeeld) `merge hoofdsessie`, `src/shared/permissions.ts` `merge eigenaar`; app:
  `docs/specs/x.md` (voorbeeld) `merge hoofdsessie (statusregel van een spec: eigenaar)`, `src/api/app.ts` en
  `payments/x.ts` (voorbeeld) `merge hoofdsessie`, `src/core/x.ts` (voorbeeld) en `db/migrations/1_x.sql` (voorbeeld)
  `merge eigenaar`. Het niveau leest geen GitHub; het mergescript op `main` blijft leidend. Toets:
  `test/scripts/feiten-pad-merge.test.ts`

## Randgevallen

| Situatie | Gedrag | Foutcode |
|---|---|---|
| Hernoemen van een beschermd pad naar een vrij pad | beschermd, via `previous_filename` (AC-3) | n.v.t. |
| PR met meer dan 1000 bestanden | onleesbaar: de eigenaar voegt samen (AC-3) | n.v.t. |
| Push na de toets, vóór de samenvoeging | GitHub weigert: de head-SHA klopt niet meer; opnieuw draaien toetst de nieuwe head | n.v.t. |
| App zonder `.claude/gates.app.json` op `main` (404) | alleen de padtabel van de template telt | n.v.t. |
| Padtabel op `main` zonder `paden` (oude vorm) | onleesbaar: de eigenaar voegt samen (AC-3) | n.v.t. |
| Privé-repo zonder ruleset, checks groen | samenvoegen (AC-4): het script toetst de checks zelf | n.v.t. |
| PR met beschermd pad en een mislukte check | beide redenen in de uitvoer, geen schrijfactie | n.v.t. |
| App-PR met een nieuwe spec (`status: voorstel` of `goedgekeurd`) en code | statusregel geraakt: de eigenaar voegt samen (AC-12) | n.v.t. |
| App-PR die alleen de tekst van een spec wijzigt, niet de statusregel | geen reden uit AC-12; de padtoets beslist | n.v.t. |
| Spec verwijderd | zijn statusregel staat als verwijderde regel in de patch: geraakt (AC-12) | n.v.t. |
| Spec met een zeer grote diff (geen `patch`) | geraakt (AC-12) | n.v.t. |
| `docs/specs/_template.md` of `_mini.md` met een gewijzigde statusregel | telt als spec: de eigenaar voegt samen (AC-12) | n.v.t. |
| Regel `status:` in de tekst van een spec, buiten de kop | telt als statusregel: de eigenaar voegt samen (bij twijfel weigeren) | n.v.t. |
| Werkmap met `onderhoud` die niet de template is | `feiten.mjs pad` rekent als template; dat is strenger zolang `db/migrations/**` en de core-zones geen besluit `agent` hebben (check-docs eist niet-`agent` bij schrijven ≥ `gate`); `pnpm pr:merge` toetst de repository zelf (AC-13) | n.v.t. |
| Vrij bestand met `status: goedgekeurd` in één PR, `git mv` naar `docs/specs/` in de volgende | geraakt via (c): de eigenaar voegt samen (AC-12) | n.v.t. |
| Spec verplaatst van `docs/specs/` naar een andere map | geraakt via (c) (AC-12) | n.v.t. |
| Spec hernoemd binnen `docs/specs/`, geen wijziging | niet geraakt (AC-12) | n.v.t. |
| App-PR die alleen `status: gebouwd` naar `goedgekeurd` zet, een spec terug naar `voorstel` zet of alleen `# #<PR>` wijzigt | geraakt: de eigenaar voegt samen (AC-12) | n.v.t. |
| Modus `eigenaar` of geen `merge` in de werkmap | `feiten.mjs pad`: altijd `merge eigenaar (modus)` (AC-13) | n.v.t. |

## Raakt ook

- `docs/template/adr/0093-agent-onder-eigenaaraccount.md` (nieuw); `Herzien:`-regels in ADR 0089, 0069, 0045, 0039 en 0091.
- Vervolg, niet in deze PR (het rolhek blijft erbuiten): commentaar dat de review van een code-eigenaar nog de grens noemt
  in `rails/hooks/rolhek.mjs`, `rails/hooks/lib/document-state.mjs`, `.github/workflows/leerpunt-bewijs.yml` en
  `test/scripts/github-ruleset.test.ts`.
- `docs/framework.md`: R-REPO-01, R-REPO-02, R-CI-07, R-ROLE-10, R-WORK-05, R-DOC-09 en stap 7 van §8; `AGENTS.md` (de regel
  over wie samenvoegt); `.claude/skills/opleveren/SKILL.md` (hoofdsessie met Edit, akkoord eigenaar);
  `docs/operations/agent-doorloop.md`. R-WORK-12 wijzigt niet.
- `docs/nieuwe-app.md`: 4.1 (de let-op over de App), 6.2 (ruleset zonder review van een code-eigenaar, geen App, geen token),
  fase 10 (wat er nog niet is, en de regel "Later aanzetten" over `--bypass-beheerder`), "A protected path of your own" (in een app
  beschermt `besluit-pr` of `voorReview`).
- `docs/template/specs/templateregime.md` (templateregime/AC-1, -2, -6, -7, -14 en de randgevallen daarbij),
  `docs/template/specs/app-padtabel.md` en `docs/template/specs/leerlus-bewijs.md` (elk één zin over de code-eigenaar of de App),
  `docs/roadmap.md` (het item over de GitHub-bescherming), `docs/template-changelog.md`.
- `scripts/github-ruleset.sh`, `test/scripts/github-ruleset.test.ts`, `test/scripts/github-ruleset-templateregime.test.ts`.
- Bestaande tests die wijzigen omdat deze spec het gedrag verandert (R-TEST-02): in
  `test/scripts/schrap-documentbewaking-templateregime.test.ts` het geval dat eist dat het mergescript geen `/files` leest
  (vervalt: de padtoets leest ze weer); in `test/scripts/pr-merge.test.ts`, `test/scripts/pr-merge-padtabel.test.ts` en
  `test/scripts/pr-merge-omvang-steekproef.test.ts` krijgt de nep-API het `files`-endpoint en verdwijnen de endpoints van de
  grenscontrole; de verwachtingen over modus, PR, checks, `main` en slotregels blijven. Uitzondering: in
  `test/scripts/pr-merge-padtabel.test.ts` verwacht het geval met de oude vorm van de padtabel (zonder `paden`) voortaan de
  reden "niet te lezen" in plaats van een samenvoeging, omdat het script de tabel weer leest en bij twijfel weigert.
- `docs/template/specs/padtabel.md`: Werking 7 en AC-5 ("het mergescript leest alleen nog de modus") krijgen een verwijzing
  naar deze spec.
- `.claude/gates.json`: alleen het `$comment` (wat `merge` en `CODEOWNERS` betekenen). De padtabel zelf wijzigt niet.
- Niet: `rails/hooks/lib/rolhek.mjs`. De regels blijven; `pnpm pr:merge <nr>` van de hoofdsessie laat het rolhek al door.
- AC-12 en AC-13 (WP2 van de review van 2026-12-01): `scripts/kit/merge-door.mjs` (nieuw), `scripts/kit/pr-merge.mjs`,
  `scripts/kit/feiten.mjs`. Bestaande tests die wijzigen omdat AC-13 de uitvoer van `feiten.mjs pad` verlengt (R-TEST-02):
  de verwachtingen met `toBe` in `test/scripts/app-padtabel-feiten.test.ts` krijgen `, merge …` aan het eind; verder niets.
  De verwachtingen gaan uit van de fixture `nieuw()` uit `test/rails/padtabel-kit` (met `onderhoud` en modus
  `niet-kritiek` of zonder, zoals de fixture is): de tester legt de werkelijke uitkomst per geval vast in de nieuwe tests,
  de hoofdsessie neemt die over in de oude.
  Docs: de termen gate-pad en eigenaarpad in `docs/framework.md` (§8 met stap 7 en R-WORK-04, -08, -12, R-ROLE-01, -08,
  R-DOC-09, §10 met R-REPO-01, -03, R-CI-07, §13), `AGENTS.md`, `.claude/rules/core.md` (spiegel van R-REPO-03), de
  skills, `docs/gouden-pad.md`, `docs/operations/agent-doorloop.md` en `docs/operations/recepten.md`; R-REPO-01, stap 7,
  R-WORK-08, R-WORK-12, R-DOC-09 en AGENTS.md noemen daarbij de voorwaarde "geen statusregel van een spec". R-WORK-08 krijgt de zin dat ook terug
  naar `voorstel` in een app via de eigenaar gaat. Vervolg, niet in deze PR, omdat beide `besluit-pr` zijn en een eigen
  besluit-PR vragen: de woorden "beschermd pad" in de meldingen van het rolhek (`rails/hooks/**`) en de `merge`-zin in het
  `$comment` van `.claude/gates.json` (die noemt de specstatus nog niet). ADR 0093 wijzigt niet: besluit B1 staat in OV-5
  en in deze spec.
- Na de merge, door de hoofdsessie met akkoord in de vraagprompt: `scripts/github-ruleset.sh BramLambertJansen/template`
  (haalt de bypass van de proef en de review van een code-eigenaar uit de ruleset).

## Buiten scope

- `gebouwd` afleiden uit de merge (overnameplan punt 4a): eigen PR daarna.
- Auto-merge van GitHub en een melding achteraf (ADR 0093, Alternatieven).
- Een machineaccount of de review van een code-eigenaar terug voor een app met echte gebruikers: eigen app-ADR.
- `CODEOWNERS` en `scripts/kit/codeowners.mjs` verwijderen; het rolhek wijzigen; een lichtere reviewroute voor docs.
- De App `bram-template-agent` van de repo halen: dat doet de eigenaar op GitHub.

## Testplan

Tests eerst (R-PRIN-04), door de tester (risicowerk). AC-1 en AC-2 als unit-tests op een pure functie
`beschermdPad(pad, tabel, repo)` met de echte `.claude/gates.json`, een variant zonder `onderhoud`, en een `gates.app.json` met
een rij `besluit-pr`, een rij `voorReview` en een rij `eigenaar`. AC-3 en AC-4 in `test/scripts/pr-merge-samenvoegen.test.ts`
met een nep-API per endpoint: per reden geen schrijfactie, en bij succes een lege redenenlijst. AC-5 in de bestaande
rulesettests op de payload en de opties. AC-6 als test dat de bestanden weg zijn en de statussen kloppen. AC-7 is bewijs na de
merge, geen test.

AC-12 en AC-13, tests eerst door de tester (een `besluit-pr`-pad met code is risicowerk) in nieuwe testbestanden: AC-12 als
unit-tests op `specStatusGeraakt` en via `beoordeelMerge` met een nep-API (één `files`-aanroep, beide redenen naast elkaar,
de reden van AC-3 bij een onleesbare lijst); AC-13 door `feiten.mjs pad` te draaien in een fixture-map met en zonder
`onderhoud`.

## Open vragen

- **OV-1 ✅ besloten** — Identiteit: het account van de eigenaar, geen App of machineaccount (eigenaar, 2026-11-18).
- **OV-2 ✅ besloten** — Ruleset zonder review van een code-eigenaar en zonder bypass; het mergescript beslist op de padtabel
  (eigenaar, 2026-11-18, na de proef met #794 en #795).
- **OV-3 ✅ besloten** — App: smalle lijst (auth, migraties, bewaking, core); template: breed zoals nu; privé-repo zonder
  ruleset: zachte modus (eigenaar, 2026-11-18). "Bewaking" is uitgewerkt als schrijfniveau `voorReview` of hoger; tests zijn
  in een app vrij.
- **OV-4 ✅ besloten** — Geen auto-merge: het script voegt samen bij groen op de getoetste head-SHA (eigenaar, 2026-11-18, na
  de spec-review).
- **OV-5 ✅ besloten** — De specstatus blijft in een app een eigenaarbesluit, met een check in `pr:merge` (eigenaar,
  2026-12-01, besluit B1 van de review solidificeren; AC-12).
