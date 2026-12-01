---
soort: gewijzigd
---

- Alleen de agent `reviewer` telt als onafhankelijke review; een ad-hoc subagent is onderzoek, geen review (R-ROL-05,
  `CLAUDE.md`). `CLAUDE.md` en de receptkaart (`docs/operations/recepten.md`, rij "Nieuwe branch") noemen de enige
  uitzondering op één commando per aanroep (`git fetch origin main && git switch --no-track -c <naam> origin/main`), de
  exacte globregel van het rolhek en dat alleen hoofdsessie en developer een eigen `node`-script in `$TMPDIR` draaien.
  `reviewer.md` zegt dat `feiten.mjs` alleen met het relatieve pad mag; `docs/ENVIRONMENT.md` dat een hook
  `.claude/gates.json` uit het anker leest, niet van de branch.

### Bij een update

- Laat review alleen doen door de agent `reviewer`; een review door een ad-hoc subagent telt niet meer als reviewbewijs.
