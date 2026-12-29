---
soort: gewijzigd
---

- The names in the files an app receives are English: `src`, `e2e`, `test/security`, `test/api` and the other test
  trees (spec `english-conversion-identifiers`, part B). There are no aliases. URL parameters, environment variables,
  stored values, actor kinds and the role flag `beheer` keep their names.

### Bij een update

- Change the names below in your own code. `pnpm typecheck` names each place that still uses an old one, with the one
  exception under "Optional fields".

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
  ignored: `rol`, `updateRij`, `rij` and `afronden`. Search for them:

  ```bash
  grep -rnwE "rol|updateRij|rij|afronden" test/security
  ```

- **Exports of `src` that an app imports**

  | Old | New |
  |---|---|
  | `SEED_ADMIN_TOTP_SLEUTEL` | `SEED_ADMIN_TOTP_KEY` |
  | `STATUSSEN`, `exportKern` | `STATUSES`, `exportCore` |
  | `naam` of a `shellContract` case | `name` |
  | `naam`, `bron`, `publiek`, `importnamen`, `varianten` of `ComponentMetadata` | `name`, `source`, `public`, `importNames`, `variants` |

- **Exports of `test/security`**

  | Old | New |
  |---|---|
  | `PERMISSIE_ORACLE`, `MFA_ROLLEN` | `PERMISSION_ORACLE`, `MFA_ROLES` |
  | `Bron` (`mfaRollen`), `ActorSoort`, `actorSoorten` (`soort`, `rol`) | `Source` (`mfaRoles`), `ActorKind`, `actorKinds` (`kind`, `role`) |
  | `verwachteUitkomst` (`toegestaan`), `beheerrollenMet` | `expectedOutcome` (`permitted`), `adminRolesWith` |
  | `ac4Gevallen`, `ac5Gevallen`, `appUseVerschil`, `beheerVerschil`, `oracleSleutelsVerschil` | `ac4Cases`, `ac5Cases`, `appUseDifference`, `adminDifference`, `oracleKeysDifference` |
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
  | `EIGENAAR_ROUTES`, `EigenaarProbe`, `openEigenaarProbe`, `labelsVan` | `OWNER_ROUTES`, `OwnerProbe`, `openOwnerProbe`, `labelsOf` |
