---
status: voorstel # voorstel | goedgekeurd | vervallen — architect of hoofdsessie zet de status in het voorstel, de merge door de eigenaar is het besluit (ADR 0046); gebouwd volgt uit de AC-dekking (ADR 0104)
namespace: <resource>
---

# <Feature>

Elke kop hieronder blijft staan en heeft inhoud. Is een kop niet van toepassing, schrijf dan "n.v.t. — reden", bijvoorbeeld
"n.v.t. — geen database." Een nieuwe of gewijzigde spec met een ontbrekende of lege kop maakt `pnpm ratchet` rood (spec
spec-koppen). Inhoudelijk verplicht zodra het werk het raakt: Datawijzigingen (met grants) bij een migratie, Routes en
foutcodes bij een route of permissie, Koppeling bij een externe dienst, Raakt ook bij risicowerk (R-WORK-04); de
spec-review toetst of er niets ontbreekt. Ontbreekt een antwoord, dan vraagt de agent het.

## Doel

<één zin>

## Rollen en wie wat ziet

## Datawijzigingen (met grants)

## Routes en foutcodes

| Methode | Pad | Permissie | Foutcodes |
|---|---|---|---|

Bij routes: beschrijf per padparameter de vorm, het contractschema, de foutcode en validatie vóór een externe aanroep.
Leg de foutvolgorde en eventuele voor-stappen vast, met gecombineerde foutgevallen als acceptatiecriteria;
zie "Padparameters en foutvolgorde" in `docs/gouden-pad.md`. Zonder routes: "n.v.t. — reden".
Een nieuwe foutcode staat in een tabel `| Code | Plek | HTTP |`; een app-code krijgt altijd 409 van `statusFor`
(`src/core/api/errors.ts`), en `pnpm ratchet` toetst de kolom HTTP daartegen.

## Koppeling

Zonder externe dienst: "n.v.t. — reden". Anders volgens de skill `nieuwe-koppeling` en het app-ADR dat de partner noemt.
Indeling: machtiging, richting, ritme, gevoeligheid, kosten en quota, bron van waarheid; elke waarde gebouwd volgens
`node scripts/kit/feiten.mjs koppelingen`. Per aanroep:

| Methode | Padsjabloon | Time-out | Herhaalbaar | Schema | Foutcode |
|---|---|---|---|---|---|

## Kopieer de vorm van

Per regel een bestaand pad uit `docs/gouden-pad.md` (accountbeheer) en wat je overneemt; `check-docs` controleert het pad.

- `src/api/routes/accounts.ts` — <wat je overneemt>

## Hergebruik en UX

- Bestaande componenten:
- Staten per scherm: laden, leeg, fout, bezig, gelukt, verouderd
- Alle zichtbare tekst letterlijk:
- Focusvolgorde en toetsenbord:

## Acceptatiecriteria

Elk criterium eindigt met `Toets:` en het testbestand dat `<namespace>/AC-n` noemt, met `(nieuw)` erachter zolang het niet
bestaat. Een nieuwe of gewijzigde AC zonder geldige `Toets:` maakt `pnpm ratchet` meteen rood. Noemt een test het id, dan
is de AC gebouwd; in de PR die haar bouwt of wijzigt, moet het `Toets:`-pad dan bestaan, zonder `(nieuw)`, en het id
noemen, anders is `pnpm ratchet` rood (spec ac-toets, AC-7). Is het bewijs alleen een CI-uitslag of een stap in de PR, dan is het geen
criterium maar een regel in het Testplan.

- **<namespace>/AC-1** — Gegeven … wanneer … dan … Toets: `test/<pad>.test.ts` (nieuw)

## Randgevallen

| Situatie | Gedrag | Foutcode |
|---|---|---|

## Raakt ook

## Buiten scope

## Testplan

## Open vragen

Een vraag zonder aanbeveling (de eigenaar kiest) blokkeert `goedgekeurd`; een vraag met aanbeveling mag blijven staan. `check-docs` telt elke regel in deze sectie met het waarschuwingsteken en "open" (ook met U+FE0F of hoofdletter, ook zonder opsommingsteken).

- **OV-1 ⚠ open** — <vraag>; <opties> (geen aanbeveling: de eigenaar kiest)
- **OV-2** — <vraag>; <opties>. Aanbeveling: <keuze en reden>
- **OV-3 ✅ besloten** — <besluit en reden>
