---
soort: gewijzigd
---

- Lichte route volgt ADR 0090: buiten risicowerk geen aparte tester, ook niet bij een lichte fix met gedragswijziging; de
  developer schrijft dan eerst zelf de falende test (R-WERK-03, ADR 0058 en 0090 punt 3, `AGENTS.md`, `tester.md`,
  `developer.md`). R-TEST-02 volgt het rolhek: asserties van een foute test past de tester aan na akkoord van de eigenaar;
  verwijderen, skippen of gevallen weghalen doet de hoofdsessie. R-WERK-11, de skill `opleveren` en `reviewer.md` noemen
  het reviewpakket (`node scripts/kit/reviewpakket.mjs [--sinds <sha>]`); een goedkeuring onder voorbehoud van runnerchecks
  betekent dat de eigenaar merget, en na het bijhalen van `main` of een roadmapvinkje volgt een fixdiff-review
  (`docs/operations/agent-doorloop.md`). R-TEST-04 noemt de tester als eigenaar van de securitysuite-declaratie en samples.

### Bij een update

- Een lichte gedragsfix buiten risicowerk krijgt geen aparte tester meer: laat de developer eerst de falende test schrijven.
