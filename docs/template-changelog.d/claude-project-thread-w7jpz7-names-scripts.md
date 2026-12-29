---
soort: gewijzigd
---

- The names in the scripts of the kit, their tests and `test/setup` are English (spec `english-conversion-identifiers`,
  parts C to G). Commands, flags, file names, messages and the keys of `.claude/gates.json` keep their names.
  The fields of `stijlen.json` (`scripts/kit/ontwerp-meten.mjs`) are English too, except `geblokkeerd`.

### Bij een update

- Nothing to do, unless your own code imports a function from `scripts/`: then change the name. `pnpm typecheck` names
  each place that still uses an old one. The ones an app is most likely to use:

  | File | Old | New |
  |---|---|---|
  | `scripts/poorten.mjs` | `STANDAARD_POORTEN`, `isVrij` | `DEFAULT_PORTS`, `isFree` |
  | `scripts/tokens.mjs` | `leesTokens`, `tokenOverzicht`, `cssDeclaraties` | `readTokens`, `tokenOverview`, `cssDeclarations` |
  | `scripts/kit/basis.mjs` | `leesGit`, `bestandOpBasis`, `vergelijkingsbasis` | `readGit`, `fileAtBase`, `comparisonBase` |
  | `scripts/kit/kooi.mjs` | `eisKooi`, `proefOordeel` | `requireCage`, `trialVerdict` |
