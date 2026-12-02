---
name: spec
description: Een spec schrijven voor nieuwe features, pagina's, interacties, migraties, routes of permissies volgens docs/specs/_template.md. Hergebruik passende specs; beperkte fixes vragen geen nieuw document (framework §8).
allowed-tools: Bash(node scripts/kit/feiten.mjs *)
---

# Spec schrijven

Wanneer: nieuwe feature, pagina, interactie, migratie, route of permissie (volledige straat, framework §8); een lichte fix
krijgt geen spec. Hergebruik een passende bestaande feature-spec; de feiten hieronder tonen alleen open specs, zoek een
gebouwde op aanvraag met `node scripts/kit/feiten.mjs specs --alle` of in `docs/specs/` (template: `docs/template/specs/`). Een ADR is alleen nodig bij de
bestaande beslisdrempels.

Wie schrijft (ADR 0090): in een app de architect; in de template de hoofdsessie, de architect op verzoek; bij
risicowerk stelt de hoofdsessie hem voor aan de eigenaar.
Spec en bouw gaan in één PR (ADR 0062): na de spec-review (stap 7) schrijft bij risicowerk de tester de tests, anders de
developer eerst, en bouwt de developer verder op dezelfde branch; de goedkeuring van de eigenaar op de PR is het besluit. In
een app bouwt kritiek werk pas als de spec met status `goedgekeurd` op main staat (besluit-PR, R-WERK-05). De route verandert
niets aan spec-review of eigenaarbesluit. Bindende specs inhoudelijk wijzigen volgt de bestaande besluitroute. Van het regelboek lees je alleen de geraakte hoofdstukken (`node scripts/kit/feiten.mjs hoofdstuk <n>`).

Feiten nu:

!`node scripts/kit/feiten.mjs specs routes permissies foutcodes`

Stappen:
1. Een resource met een eigenaar per rij: `pnpm new:resource <naam>` maakt het skelet `docs/specs/<naam>.md` (alleen de
   hoofdsessie; als architect kopieer je het zelf, zie `docs/gouden-pad.md`). Functionele UI in de template (R-WERK-18,
   `scope: functionele-ui`) of kort app-werk zonder migratie op bestaande rijen, rollen/RLS-model of `security definer`:
   kopieer de mini-spec `docs/specs/_mini.md`. Anders: kopieer `docs/specs/_template.md`. Het doel is
   `docs/specs/<naam>.md` (template: `docs/template/specs/<naam>.md`), met `status: goedgekeurd` (`voorstel` alleen voor een bewust geparkeerd voorstel).
2. Elke kop van het sjabloon blijft staan en heeft inhoud; een kop die niet van toepassing is krijgt "n.v.t. — reden",
   nooit weglaten (een ontbrekende of lege kop in een nieuwe of gewijzigde spec maakt `pnpm ratchet` rood, spec
   spec-koppen). Teksten letterlijk; acceptatiecriteria toetsbaar: elk criterium eindigt met `Toets:` en het testbestand dat
   `<namespace>/AC-n` noemt, met `(nieuw)` erachter zolang het niet bestaat; de bouw-PR haalt `(nieuw)` weg, en een gebouwd
   AC met `(nieuw)`, een niet-bestaand pad of een pad dat het id niet noemt, maakt `pnpm ratchet` rood (ac-toets/AC-7). Is het bewijs
   alleen een CI-uitslag of een stap in de PR, dan is het geen criterium: zet het in het Testplan (mini-spec: de
   PR-beschrijving). Een AC zonder zo'n test is niet gebouwd en een gebouwd AC dat zijn test verliest, maakt `pnpm ratchet` rood (ADR 0104); een nieuwe of gewijzigde AC zonder geldige `Toets:`
   maakt `pnpm ratchet` meteen rood (spec ac-toets).
3. "Kopieer de vorm van": per regel een bestaand pad uit `docs/gouden-pad.md` (accountbeheer) en wat je overneemt.
   "Hergebruik en UX": noem de bestaande componenten (`node scripts/kit/feiten.mjs componenten`); een nieuw component alleen met reden.
4. Routes en foutcodes: hergebruik bestaande codes uit de feiten; een nieuwe code krijgt een tekst. Leg voor iedere
   padparameter vorm, contractschema en validatie vóór een externe aanroep vast. Toets foutvolgorde en voor-stappen
   volgens "Padparameters en foutvolgorde" in `docs/gouden-pad.md`, inclusief gecombineerde foutgevallen.
5. Open beslissingen staan in "Open vragen": `⚠ open` zonder aanbeveling (blokkeert `goedgekeurd`), anders met `Aanbeveling:`. Vul geen aanname in; vraag de eigenaar.
6. Afsluitcheck:
   - de paden in "Kopieer de vorm van" bestaan (`pnpm ratchet`);
   - route-, permissie-, tabel- en foutcodenamen zijn gelijk over de hele spec;
   - elke padparameter heeft een vorm en contractschema; ongeldige invoer bereikt geen externe aanroep;
   - een voor-stap verbergt geen rol- of MFA-fout; gecombineerde fouten hebben een verwachte foutcode en test;
   - elk acceptatiecriterium kan falen en noemt achter `Toets:` het testbestand dat zijn id noemt (`pnpm ratchet`, ac-toets);
   - een AC met een verbod of afwezigheid ("geen", "zonder", "nooit") over dezelfde uitvoer als een andere AC noemt de uitzondering met het id van die AC, bijvoorbeeld "geen rij van B, behalve de eigen regels van A uit AC-5" (leerpunt #1081);
   - elke bewering over bestaand gedrag waar de spec op leunt (script, kooi, hook, check) noemt `bestand:regel` en is tegen de code gelezen; een tekst- of zoekregel in een AC is vóór de review op de huidige repo gedraaid, en de AC noemt de echte treffers (`bestand:regel`) als herkend of toegestaan voorbeeld (leerpunt #1005);
   - "Raakt ook" noemt de checks die de spec raakt: `check:migrations`, `check:secdef`, `test:db`/policies, `test/security/resources.ts`, permissietest per verboden rol;
   - een nieuwe module krijgt vóór de tests een stub met de definitieve signaturen, die de developer na de spec-review neerzet: een test faalt op een assertie, niet op een import- of typefout (`.claude/agents/tester.md` punt 4; leerpunt #677);
   - verruimt de spec een weigering van het rolhek: toets haar tegen R-ROL-10 (niet verder uitkleden, behalve leesvormen) en de geaccepteerde valse positieven in R-ROL-11, en noem een botsing in de vraag aan de eigenaar; elke terugval in zo'n verruiming noemt een mechanisme dat het gedrag echt verandert, geen vlag die al aanstaat (leerpunt #956);
   - bij een koppeling (skill `nieuwe-koppeling`): elk kenmerk gebouwd volgens `node scripts/kit/feiten.mjs koppelingen`, elke aanroep met de zes velden uit "Koppeling", alleen het app-ADR noemt de partner;
   - geen `⚠ open` bij `goedgekeurd`: los de vraag eerst op met de eigenaar, of geef haar een `Aanbeveling:`.
7. Laat de reviewer elke spec in spec-modus toetsen (`.claude/agents/reviewer.md`), vóór het bouwen; hij toetst ook of het werk kritiek is.
8. Commit de spec vóór de eerste code of test (afspraak, ADR 0089 punt 8; geen check meer). Kritiek werk in een app: eigen besluit-PR met alleen de spec, bouwen in een volgende PR (R-WERK-05); in de template één PR. Zie `docs/operations/agent-doorloop.md`.
