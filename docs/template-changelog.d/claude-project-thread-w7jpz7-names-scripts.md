---
soort: gewijzigd
---

- The names in the scripts of the kit, their tests and `test/setup` are English (spec `english-conversion-identifiers`,
  parts C to G). Commands, flags, file names, messages, the fields of a `--json` output or a
  written file, and the keys of `.claude/gates.json` keep their names.

### Bij een update

- Nothing to do, unless your own code imports a function from `scripts/`: then change the name. `pnpm typecheck` names
  each place that still uses an old one:

  | File | Old → new |
  |---|---|
  | `rails/eslint/klassen-kit.mjs` | `verbodenKlasse` → `forbiddenClass` |
  | `scripts/kit/basis.mjs` | `leesGit` → `readGit`, `bestandOpBasis` → `fileAtBase`, `korteNaam` → `shortName`, `geenBasisTekst` → `noBaseText`, `ONDIEP` → `SHALLOW`, `diffFoutTekst` → `diffErrorText`, `vergelijkingsbasis` → `comparisonBase` |
  | `scripts/kit/catalogus-index.ts` | `catalogusIndex` → `catalogueIndex` |
  | `scripts/kit/catalogus.mjs` | `componenten` → `components`, `catalogusFouten` → `catalogueErrors` |
  | `scripts/kit/check-migrations.mjs` | `NAAM` → `NAME`, `migratieRegels` → `migrationLines`, `migratieVormRegels` → `migrationFormLines`, `ouderToegevoegd` → `addedOlder`, `vergelijkingspunt` → `comparisonPoint`, `baseOnleesbaar` → `baseUnreadable`, `migratieOordeel` → `migrationVerdict`, `migratieFouten` → `migrationErrors` |
  | `scripts/kit/check-policies.mjs` | `policiesZonderTest` → `policiesWithoutTest`, `pgTapBronnen` → `pgTapSources`, `pgTapVormViolations` → `pgTapFormViolations`, `pgTapPlanMeldingen` → `pgTapPlanMessages` |
  | `scripts/kit/check-secdef.mjs` | `downRegel` → `downLine`, `downDeel` → `downPart`, `upDeel` → `upPart`, `zonderBodies` → `withoutBodies`, `viewRegels` → `viewLines`, `secdefRegels` → `secdefLines`, `secdefFouten` → `secdefErrors` |
  | `scripts/kit/commit-msg.mjs` | `commitFout` → `commitError` |
  | `scripts/kit/geheugen.mjs` | `geheugenKrap` → `memoryTight`, `hogeLast` → `highLoad`, `weinigGeheugen` → `littleMemory`, `krapEnBelast` → `tightAndLoaded` |
  | `scripts/kit/kooi.mjs` | `MELDING_GEEN_BWRAP` → `MESSAGE_NO_BWRAP`, `MELDING_PROEF` → `MESSAGE_TRIAL`, `controleerWerkmap` → `checkWorktree`, `oordeelProef` → `verdictTrial`, `beoordeelProef` → `judgeTrial`, `proefOordeel` → `trialVerdict`, `proef` → `trial`, `eisKooi` → `requireCage` |
  | `scripts/kit/main-achterstand.mjs` | `achterstandMelding` → `behindMessage`, `achterstand` → `backlog` |
  | `scripts/kit/migratie-volgorde.mjs` | `volgordeHernoemingen` → `orderRenames` |
  | `scripts/kit/new-resource.mjs` | `ROLLEN_FLAG` → `ROLES_FLAG`, `namen` → `names`, `controleerNaam` → `checkName`, `fase` → `phase`, `parseRollen` → `parseRoles`, `botsingen` → `collisions`, `migratieVersie` → `migrationVersion`, `pasToe` → `applyIt`, `bestandsplan` → `filePlan`, `schrijf` → `write` |
  | `scripts/kit/ontwerp-meten.mjs` | `naarOklch` → `toOklch`, `vatStijlenSamen` → `summarizeStyles`, `uitvoerToegestaan` → `outputPermitted`, `verzoekToegestaan` → `requestPermitted`, `volgRedirects` → `followRedirects`, `laadBron` → `loadSource`, `meetPagina` → `measurePage`, `voerUit` → `execute`, `GEBRUIK` → `USAGE`, `ONGELDIGE_NAAM` → `INVALID_NAME`, `ALLEEN_HTML` → `ONLY_HTML`, `GEEN_CHROMIUM` → `NO_CHROMIUM`, `nietGenegeerd` → `notIgnored` |
  | `scripts/poorten.mjs` | `STANDAARD_POORTEN` → `DEFAULT_PORTS`, `isVrij` → `isFree` |
  | `scripts/tokens.mjs` | `cssDeclaraties` → `cssDeclarations`, `tokenOverzicht` → `tokenOverview`, `tokensTekst` → `tokensText`, `leesTokens` → `readTokens` |

- The type check does not see an old name of an optional field when it arrives through a spread or from plain JavaScript;
  the field is then ignored. Search your own code for calls of `scripts/` with one of these:
  `git grep -nE '\b(streng|krapEnBelast|tot|vanaf|rollen|nu|totaal|beschikbaar)\s*[?:,}]' -- '*.ts' '*.mjs'`. New names:
  `strict` (`inKooi`, `bwrapArgs`), `tightAndLoaded`, `until`, `from`, `roles`, `now`, `total` and `available`. The
  cage without `strict: true` is the ordinary cage, not the strict one.
