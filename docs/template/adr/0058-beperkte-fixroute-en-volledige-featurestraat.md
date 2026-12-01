# 0058 — Beperkte fixroute en volledige featurestraat

Status: geaccepteerd

Herzien: 2026-10-30 (#385): in punt 6 vervalt "broncodemandaat"
([0063](0063-compacte-kennisbasis-en-lichtere-werkstraat.md)).
Herzien: 2026-11-12 (#703): punt 2, in de volledige route schrijft de developer buiten risicowerk de tests eerst; architect in de template op verzoek (ADR 0090 punt 1 en 3)
Herzien: 2026-11-16 (#744): ingekort tot wat nog geldt; de puntnummers zijn ongewijzigd, de oude tekst staat in git
Herzien: 2026-12-01: punt 3 en Aanleiding, een aparte tester alleen bij risicowerk; anders schrijft de developer de falende regressietest
(besluit B3 van de eigenaar in de review van 2026-12-01, ADR 0090 punt 3)

Wijzigt [0057](0057-risicogestuurde-werkstraat.md) punt 1 en 4 en de mini-specplicht uit
[0056](0056-functionele-ui-in-een-pr.md) voor uitsluitend de lichte route hieronder.
Drempel: A3 (review zonder verplichte technische rolscheiding bij beperkte fixes), A4 (bestaande werkstraatafspraken).

## Aanleiding

De eigenaar wil geen groei van ADR's en specs door kleine fixes. Op 26 oktober 2026 beperkte hij de lichte route tot
bugs en heel kleine UI- of functionaliteitsaanpassingen aan bestaand gedrag. Nieuwe features, pagina's en interacties
moeten de volledige straat krijgen. In de lichte route komt een falende test vooraf alleen bij gedragswijzigingen terug.

## Besluit

1. **Licht is beperkt.** Alleen een afgebakende bugfix of heel kleine aanpassing binnen een bestaande functionaliteit
   en bestaande interactie kan licht zijn. Voorbeelden: een lokale fout in bestaande validatie herstellen, een label
   corrigeren of bestaande layout/focus herstellen. Geen nieuwe feature, pagina, interactie, publiek contract,
   component-API, route, permissie, migratie of dependency. Auth, gegevensisolatie, het RLS-/rollenmodel,
   vertrouwensgrenzen, moeilijk herstel en A2/A3/A4 zijn altijd volledig. Twijfel of scopegroei gaat naar volledig.
2. **Volledige featurestraat.** Nieuwe features, pagina's en interacties krijgen altijd een spec (architect: 0090 punt 1),
   contract waar van toepassing, tests vóór implementatie (tester: 0090 punt 3), bouwer, onafhankelijke review, volledige
   CI en eigenaarmerge. Dat geldt ook als de code kort of omkeerbaar is. Een passende bestaande feature-spec kan worden
   hergebruikt; de bestaande besluitroute voor wijzigingen van bindende specs blijft gelden.
3. **Eerst een falende test wanneer gedrag verandert.** Licht werk dat functioneel gedrag verandert of herstelt krijgt
   eerst een test: van een aparte tester vóór de bouwer bij risicowerk, anders van de developer zelf (0090 punt 3). Die
   test is een inhoudelijke regressie tegen de bedoelde uitkomst, eerst rood op een
   assertie. Zuivere tekst-, opmaak- of documentcorrecties zonder functioneel of toegankelijkheidsgedrag hoeven
   geen falende test vooraf. Toepasselijke bestaande controles blijven; in de volledige straat geldt 0090 punt 3.
4. **Geen document per kleine fix.** Licht werk krijgt geen nieuwe ADR, spec of mini-spec en geen apart
   goedkeuringsrecord. Verwacht gedrag, begrensde scope en bewijs staan kort in de opdracht/PR; bestaande
   feature-specs blijven bindend. Werk relevante bestaande gebruiksdocs mee bij. Dit geldt ook voor beperkte fixes
   aan bestaande core-UI in de template, binnen de UI-paden van 0056; een app wijzigt core nog steeds niet.
   Nieuwe functionaliteit krijgt een feature-spec, niet automatisch een ADR. De ADR-drempels blijven ongewijzigd.
5. **Reviewagent bij licht werk.** Een aparte reviewagent krijgt schone, taakgerichte context, alleen leesopdrachten,
   de diff, verwachte uitkomst en testbewijs. De bouwer reviewt zichzelf niet. Gebruik technische rolbeperking waar
   beschikbaar; ontbreken daarvan alleen verplicht bij licht werk geen menselijke of externe reviewer. Claim dan
   geen technisch afgedwongen onafhankelijkheid. De tester schrijft alleen tests. Ontbreekt een aparte reviewagent
   geheel, dan reviewt de eigenaar. Voor volledig werk blijven technische rolscheiding en eigenaar-terugval gelden.
6. **Controles en rechten blijven.** De classificatie geeft geen extra schrijfrechten en omzeilt geen beschermd pad,
   RLS, testregel of bestaande bindende beslissing. Geen test verwijderen, skippen of afzwakken op
   grond van de lichte route. Volledige pre-push en CI blijven voor iedere PR; geen oude groene uitslag hergebruiken.
   De eigenaar blijft beslissen over merge. Er komt geen extra label, triageregister of documentcontrole per fix.
7. **Eén implementatie van deze afspraak.** Framework, agentprofielen, skills en gebruiksdocs volgen dezelfde twee routes.

## Gevolgen

Een bug in een bestaand formulier kan via bouwer (eerst een falende test) en reviewagent worden afgehandeld zonder nieuwe spec.
Een nieuwe knop met een nieuwe actie, een nieuwe pagina of een uitbreiding van het rechtenmodel gaat volledig.
De routekeuze is een inhoudelijk oordeel van hoofdsessie en reviewer; alleen het woord "bug" of een kleine diff
bewijst geen laag risico. Vergelijk rolwissels en doorlooptijd via de bestaande meting, zonder tokenwinst te verzinnen.
