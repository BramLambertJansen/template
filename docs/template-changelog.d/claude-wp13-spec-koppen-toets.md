---
soort: gewijzigd
---

- Spec-koppen (besluit B2, spec `spec-koppen`): een nieuwe of gewijzigde spec (nieuw of gewijzigd AC-item, of een andere
  set `## `-koppen) heeft elke kop van haar sjabloon met inhoud; een kop die niet van toepassing is, blijft staan met
  "n.v.t. — reden". `pnpm ratchet` is anders strikt rood (`docs:<spec>:kop-ontbreekt:<kop>`, `docs:<spec>:kop-leeg:<kop>`).
  `docs/specs/_template.md`, `docs/specs/_mini.md`, het `new:resource`-skelet en de skill `spec` zeggen nu hetzelfde.
- Toets-pad (spec `ac-toets`, AC-7 en AC-8): een AC die in de PR gebouwd of gewijzigd wordt, heeft een bestaand
  `Toets:`-pad zonder `(nieuw)` dat het id noemt; anders strikt rood (`docs:ac-toets:<spec>:<AC-n>:nieuw|bestaat-niet|noemt-niet:<pad>`).
- R-WERK-07: "spec <x>" verwijst naar `namespace: <x>`; R-WERK-18 noemt `docs/specs/_mini.md`; de architect onderscheidt bij
  de ADR-status `vervallen` tussen app en template.

### Bij een update

- Wijzig je een bestaande spec van de app (een AC of een kop), vul dan de ontbrekende koppen aan met inhoud of
  "n.v.t. — reden"; ongewijzigde specs blijven zoals ze zijn.
- Haal in de bouw-PR `(nieuw)` weg achter het `Toets:`-pad van elk AC dat gebouwd wordt, en laat het pad wijzen naar het
  testbestand dat het id noemt.
