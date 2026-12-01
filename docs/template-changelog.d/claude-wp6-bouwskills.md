---
soort: documentatie
---

- De bouwskills `nieuw-route`, `migratie`, `nieuw-scherm` en `nieuwe-koppeling` volgen de rolverdeling uit framework §8:
  bouwen pas na spec-review, tests vóór de handler (de tester bij een nieuwe of verruimde permissie), de tester zet de
  securitysuite-declaratie en vult de samples, één nieuwe migratie per PR (velden in de gegenereerde migratie), elke
  nieuwe functie in de catalogus en een rij in `app.retention`, en als bewijs tijdens het bouwen gerichte checks; de
  volledige `gate:fast` draait pre-push en CI. Het gouden pad zegt hetzelfde, en de opmerking in de migratie die
  `pnpm new:resource` genereert (`scripts/kit/templates/migratie.sql.tmpl`) zegt nu dat velden en grants in die migratie
  komen, niet in een nieuwe.
