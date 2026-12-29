---
soort: gewijzigd
---

- The names in the files an app receives are English: `src`, `e2e`, `test/security`, `test/api` and the other test
  trees (spec `english-conversion-identifiers`, part B). There are no aliases. URL parameters, environment variables,
  stored values, actor kinds and the role flag `beheer` keep their names.

### Bij een update

- Change the names below in your own code. `pnpm typecheck` names each place that still uses an old one, with two
  exceptions: "Optional fields" and "Fields of the password forms".

- **Rows in `test/security/app/resources.ts`** (`ResourceRegel` is `ResourceRow`, `RouteKlasse` is `RouteClass`, `Actie`
  is `Action`, `AfrondContext` is `FinishContext`)

  | Old | New |
  |---|---|
  | `rol`, `tabel`, `lijst`, `afronden` | `role`, `table`, `list`, `finish` |
  | `createTweede`, `updateRij`, `rij` (in `sample`) | `createSecond`, `updateRow`, `row` |
  | `actie` | `action` |
  | scope `'eigen-account'`, `'eigenaar'` | `'own-account'`, `'owner'` |
  | `antwoord`, `zend`, `pad`, `invoer`, `tekst` (in `FinishContext`) | `answer`, `send`, `path`, `input`, `text` |
  | `routeClassificatie`, `sampleVoor`, `resourcesBuitenProbe` | `routeClassification`, `sampleForRoute`, `resourcesOutsideProbe` |

- **Optional fields.** An old optional field that reaches a row through a spread passes the typecheck and is then
  ignored: `rol`, `updateRij`, `rij` and `afronden`, and `ruw` (now `raw`) of a `SentRequest`. Search for them:

  ```bash
  grep -rnwE "rol|updateRij|rij|afronden|ruw" test/security
  ```

- **Fields of the password forms.** The schemas in `src/core/shared/account/schemas.ts` read `password`, `repeat`,
  `current` and `newPassword` instead of `wachtwoord`, `herhaal`, `huidig` and `nieuw`. A form or test of your own that
  still gives the old ones passes the typecheck and is then refused. Search for them:

  ```bash
  grep -rnwE "wachtwoord|herhaal|huidig|nieuw" src e2e test
  ```

- **Exports of `src` that an app imports**

  | Old | New |
  |---|---|
  | `SEED_ADMIN_TOTP_SLEUTEL` | `SEED_ADMIN_TOTP_KEY` |
  | `STATUSSEN`, `exportKern` | `STATUSES`, `exportCore` |
  | `naam` of a `shellContract` case | `name` |
  | `toontBuildInfo`, `SCHIL_PATH`, `schilSearch`, `SchilKeuze`, `schilKeuze` | `showsBuildInfo`, `SHELL_PATH`, `shellSearch`, `ShellChoice`, `shellChoice` |
  | `VOORBEELD_ITEMS`, `voorbeeldHref`, `voorbeeldNav`, `SchillenSection` | `EXAMPLE_ITEMS`, `exampleHref`, `exampleNav`, `ShellsSection` |
  | `vakken`, `vakPanels`, `VakId`, `KitVakId`, `OWN_VAK`, `vakFrom`, `vakLabel` | `sections`, `sectionPanels`, `SectionId`, `KitSectionId`, `OWN_SECTION`, `sectionFrom`, `sectionLabel` |
  | `vakTabs`, `openVak` (`e2e/support/app-thema.ts`) | `sectionTabs`, `openSection` |
  | `naam`, `bron`, `publiek`, `importnamen`, `varianten` of `ComponentMetadata` | `name`, `source`, `public`, `importNames`, `variants` |

- **Exports of `test/security`**

  | Old | New |
  |---|---|
  | `PERMISSIE_ORACLE`, `MFA_ROLLEN` | `PERMISSION_ORACLE`, `MFA_ROLES` |
  | `Bron` (`mfaRollen`), `ActorSoort`, `actorSoorten` (`soort`, `rol`) | `Source` (`mfaRoles`), `ActorKind`, `actorKinds` (`kind`, `role`) |
  | `verwachteUitkomst` (`toegestaan`), `beheerrollenMet` | `expectedOutcome` (`permitted`), `adminRolesWith` |
  | `ac4Gevallen`, `ac5Gevallen`, `appUseVerschil`, `beheerVerschil`, `oracleSleutelsVerschil` (`alleenInOracle`, `alleenInTabel`) | `ac4Cases`, `ac5Cases`, `appUseDifference`, `adminDifference`, `oracleKeysDifference` (`onlyInOracle`, `onlyInTable`) |
  | `heeftBody`, `verplichteVelden`, `onjuisteVelden`, `metVeld`, `zonderVeld`, `teGroteBody` | `hasBody`, `requiredFields`, `wrongFields`, `withField`, `withoutField`, `tooLargeBody` |
  | `Antwoord`, `leesAntwoord`, `foutvormProblemen`, `mfaDoorgangProbleem` | `Answer`, `readAnswer`, `errorShapeProblems`, `mfaPassageProblem` |
  | `Verzoek` (`ruw`), `invoer` of a sample, `sjabloonStatements` | `SentRequest` (`raw`), `input`, `templateStatements` |
  | `appVoor`, `stuur`, `sluit` of a probe | `appFor`, `send`, `close` |
  | `stuurAls`, `stuurMetBrowser`, `verlopenBron`, `verlopenBrowser`, `bijwerkingen` (fixtures) | `sendAs`, `sendWithBrowser`, `expiredSource`, `expiredBrowser`, `sideEffects` |
  | `rijenVan`, `uitvoerVan`, `foutTekst`, `padParameters`, `codeVan`, `zonderRequestId` | `rowsOf`, `outputOf`, `errorText`, `pathParameters`, `codeOf`, `withoutRequestId` |
  | `Classificatie`, `Spelers`, `eigenaarTabellen`, `TabelVerslag` (`problemen`, `meldingen`) | `Classification`, `Players`, `ownerTables`, `TableReport` (`problems`, `messages`) |
  | `tabelEigenaarVerslag`, `tabelEigenaarProblemen`, `updaterechtUit` | `tableOwnerReport`, `tableOwnerProblems`, `updateRightFrom` |
  | `spoofDbProblemen`, `spoofApiProblemen`, `eigenaarApiProblemen`, `classificatieProblemen`, `strictProblemen` | `spoofDbProblems`, `spoofApiProblems`, `ownerApiProblems`, `classificationProblems`, `strictProblems` |
  | `Wie`, `Aanroep`, `Zender`, `EigenaarOpzet` (`zend`, `gebruikers`), `echteZender` | `Who`, `Call`, `Sender`, `OwnerSetup` (`send`, `users`), `realSender` |
  | `EIGENAAR_ROUTES`, `EIGENAAR_ROUTES_ONEINDIG`, `EIGENAAR_ROUTES_LOS`, `labelsVan` | `OWNER_ROUTES`, `OWNER_ROUTES_ENDLESS`, `OWNER_ROUTES_LOOSE`, `labelsOf` |
  | `EigenaarProbe` (`opzet`, `spelers`, `alsEigenaar`), `openEigenaarProbe`, `probeClassificatieProblemen` | `OwnerProbe` (`setup`, `players`, `asOwner`), `openOwnerProbe`, `probeClassificationProblems` |
  | `probeRouteClassificatie`, `generatorProbeRouteClassificatie` | `probeRouteClassification`, `generatorProbeRouteClassification` |
  | `Poging`, `Updaterecht`, `Inventaris`, `SoortRegel`, `Uitkomst`, `Geval` | `Attempt`, `UpdateRight`, `Inventory`, `KindRow`, `Outcome`, `TestCase` |
