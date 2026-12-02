---
soort: gewijzigd
---

- De securitysuite zoekt afzonderlijk op `%` en `_` in eigenaarslijsten met `q`. Beide zoektermen moeten precies de tweede
  rij opleveren. Zie security/AC-16 in `docs/template/specs/security-suite.md`.

### Bij een update

- Pas voor bestaande eigenaarslijsten met `q` de voorbeelden in `test/security/resources.ts` aan. Zet het doorzochte veld
  als eerste niet-lege tekstwaarde in `sample.create` en `sample.createTweede`. Gebruik in `create` geen `%` of `_` en
  neem in `createTweede` beide tekens op. De rest van elk voorbeeld moet geldig blijven voor de aanmaakroute.
