---
soort: opgelost
---

- `readEnv` (`src/core/api/env.ts`) behandelt een lege app-variabele (`KEY=` in een .env-bestand) als niet gezet, net als
  het coreschema. Een optionele variabele is dan `undefined` in plaats van een fout op `min(1)`; een verplichte faalt als
  ontbrekend, en `z.coerce.number()` maakt van een lege waarde niet stil `0` (bevinding readenv-empty-string-inconsistent).

### Bij een update

- Leest de app een variabele met `readEnv` waarvan een lege waarde iets betekent (bijv. een lege string als geldige waarde),
  dan komt die nu als `undefined` binnen; geef zo'n variabele een echte waarde of een `.default(…)` in `src/api/env.ts`.
