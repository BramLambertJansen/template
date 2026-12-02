---
soort: toegevoegd
---

- `pnpm ratchet` (check-docs regel 22) toetst in elke spec die niet `vervallen` is de tabellen met de kolommen `Code` en
  `HTTP`: elke foutcode heeft de status die `statusFor` (`src/core/api/errors.ts`) geeft, dus 409 voor een app-code. Een
  nieuwe core-code in een templatespec is vrijgesteld (`scripts/kit/foutcode-status.mjs`, leerpunt #1037). Het
  spec-sjabloon noemt de tabelvorm (`docs/specs/_template.md`).

### Bij een update

- Zet een app-foutcode in een spec op HTTP 409. Een andere status vraagt een core-wijziging, en core is in een app dicht.
  Bestaat er al een spec met een afwijkende status, dan is `pnpm ratchet` rood: zet de status op 409 of leg de afwijking
  voor aan de eigenaar.
