---
soort: gewijzigd
---

- Elke weigering van het rolhek voor een kale glob of een kitscriptnaam als pad (vitest, eslint, prettier of tsc) noemt nu
  de route; de regels zelf blijven gelijk. De reviewer mag `node <werkmaproot>/scripts/kit/feiten.mjs …` naast de relatieve
  vorm. De tester-stop blokkeert alleen nog op tsc- en eslint-fouten in bestanden onder `testpaden`; fouten daarbuiten meldt
  hij niet-blokkerend als "buiten je rol" (spec `rolhek-weigerroute`, `rails/hooks/lib/rolhek.mjs`,
  `rails/hooks/lib/werkstraat.mjs`).
