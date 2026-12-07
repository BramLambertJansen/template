---
status: goedgekeurd # #724
namespace: release-versie
---

# Templateversie, eigen wijzigingenlijst en de eerste release

## Doel

De template heeft een versie die een app kan noemen en een draaiende server kan tonen, en een eigen wijzigingenlijst die bij een template-update niet botst met die van de app; daarmee kan de eerste release `v0.1.0` worden getagd en kan de proef-app een echte update binnenhalen.

## Rollen en wie wat ziet

`GET /api/health` is openbaar (zonder sessie, R-EXC-03) en toont voortaan ook de templateversie en de build-SHA (eigenaarbesluit 2026-11-15). Aanvaard risico: een buitenstaander ziet welke templateversie en commit een host draait en kan bekende fouten van die versie opzoeken. Geen permissie of scherm verandert.

## Ontwerp

- **Versie in code.** `src/core/shared/template-version.ts` exporteert `TEMPLATE_VERSION` (`'0.1.0'`, semver). Core is van de template, dus een app krijgt een nieuwe versie met de template-merge. Een test houdt de constante gelijk aan de nieuwste releasekop in de wijzigingenlijst van de template. `package.json` krijgt geen versie: dat bestand is van de app.
- **Eigen wijzigingenlijst.** De wijzigingen van de template verhuizen van `CHANGELOG.md` naar `docs/template-changelog.md` (eigenaarbesluit 2026-11-15: een gewoon docs-bestand met besluit `agent`, zodat een PR met alleen app-code en een regel in de lijst geen eigenaarmerge vraagt), met `## [Unreleased]` en daaronder `## [0.1.0] - 2026-11-15` met alles wat nu onder `[Unreleased]` staat. `CHANGELOG.md` in de hoofdmap is van de app: in de template bevat het alleen een kop en een verwijzing naar het templatebestand, en de template wijzigt dat bestand daarna niet meer.
- **Overgang voor een bestaande app.** Haar eerste update na deze wijziging geeft één keer een conflict op `CHANGELOG.md` (de template vervangt het bestand, de app heeft het gewijzigd); de app houdt haar eigen versie. Daarna botst het niet meer. `docs/template-changelog.md` komt zonder conflict binnen. Dit staat als "Bij een update" in de wijzigingenlijst.
- **`pnpm app:init`** schrijft `CHANGELOG.md` van de app opnieuw met `## [Unreleased]` en één regel `- Gestart vanaf template v<TEMPLATE_VERSION> (<sha>).`, en laat `docs/template-changelog.md` ongemoeid. Het script importeert `TEMPLATE_VERSION` uit `src/core/shared/template-version.ts`.
- **Build-SHA.** Nieuwe optionele omgevingsvariabele `BUILD_SHA` in het env-schema (`src/core/api/env.ts`, veld `buildSha`): 7 tot 40 kleine hexadecimale tekens; leeg telt als niet gezet; een andere vorm weigert de server bij opstart. De `Dockerfile` krijgt in de runtime-stage, na de `COPY`-stappen, `ARG BUILD_SHA` en zet hem als `ENV`. Lokaal en in tests is hij leeg.
- **Het pad naar het antwoord.** `env.buildSha` → `ServerAppDeps.build?` (`src/core/api/server/compose.ts`, afwezig als de variabele leeg is) → `BuildAppConfig.build?` in `src/api/app.ts` (de compositie-root van de app geeft hem door) → het configveld `build?` van `createApp`. `createApp` importeert `TEMPLATE_VERSION` zelf.
- **Health.** `GET /api/health` geeft `{ ok: true, version: TEMPLATE_VERSION }` en, als `build` is meegegeven, ook `build`. De route blijft van niets afhangen (geen database, geen rate limit). `GET /api/ready` blijft `{ ok }`.
- **De image-check.** `scripts/check-image.sh` leest `version` en vergelijkt hem met `TEMPLATE_VERSION` uit het bronbestand. Met de omgevingsvariabele `EXPECT_BUILD_SHA` eist het script `build` gelijk aan die waarde; zonder eist het dat `build` ontbreekt. De job `image` blijft in deze PR zonder build-arg en is dus groen; de build-arg en `EXPECT_BUILD_SHA` in `.github/workflows/ci.yml` komen in een kleine vervolg-PR die de eigenaar pusht (de App mag geen workflow pushen), met `github.event.pull_request.head.sha || github.sha`.
- **De tag.** `v0.1.0` zet de eigenaar na de merge op de merge-commit; de agent tagt niet (R-REL-01).

## Datawijzigingen (met grants)

n.v.t. — geen tabel of migratie.

## Routes en foutcodes

| Methode | Pad | Permissie | Foutcodes |
|---|---|---|---|
| GET | `/api/health` | geen (openbaar) | geen |

Antwoord: `200 { ok: true, version: string, build?: string }`. Geen invoer, geen padparameters.

## Koppeling

n.v.t. — geen externe dienst.

## Kopieer de vorm van

- `src/core/shared/limits.ts` met zijn gelijkheidstest: een constante in core die een test gelijk houdt aan een tweede plek.
- `src/core/api/env.ts`: een optionele variabele met vormcontrole (zoals `CLIENT_IP_HEADER`) en `unsetIfEmpty`.
- `scripts/kit/app-init.mjs` met `test/scripts/app-init.test.ts`, en `test/scripts/check-image-inputs.test.ts` (het script met een nagebootste docker en curl).

## Hergebruik en UX

Geen nieuwe schermen. Addendum (eigenaarbesluit 2026-11-26, roadmap fase 1, stuk 3f): versie en build staan ook onderaan in de app.

- **Voet in het frame.** `ShellFrame` (`src/core/web/ui/shell-frame.tsx`) krijgt de optionele prop `buildInfo`
  (`{ version: string; build?: string }`) en rendert hem onder `main` als `<footer>` met kleine, gedempte tekst:
  `Versie <version>`, en als `build` er is ` · build <eerste 7 tekens>`. Zonder `buildInfo` geen voet. Verborgen bij
  afdrukken. Elke schil geeft `buildInfo` uit `ShellProps` door aan het frame; dus in elke schil, niet op schermen zonder
  schil (`CenteredCard`: inloggen, verificatiecode). `shellContract` krijgt een geval dat dit eist, dus ook een eigen schil
  van een app.
- **Data.** De API-client in core krijgt naast `health()` (die alleen `ok` leest) `buildInfo()`: `GET /api/health`, en bij een
  2xx-status met een niet-lege tekst `version` het object `{ version, build? }` (een `build` die geen niet-lege tekst is valt
  weg); bij een status buiten 2xx, een netwerkfout of een andere vorm `null`, nooit een fout. De app haalt het op
  in `src/web/features/layout/queries.ts` (`useBuildInfo`: één keer per sessie, geen herhaalpoging) en `AppLayout` geeft het
  aan de schil, behalve op `/design-system`: die pagina doet alleen voorbeelddata en geen aanroep buiten `/api/me`
  (design-system/AC-10, R-WEB-08), dus daar geen voet (eigenaarbesluit 2026-11-27). Zonder `BUILD_SHA` (lokaal, tests) staat er alleen de versie; antwoordt health niet, dan staat er niets.

## Acceptatiecriteria

Bestaande tests blijven groen; alleen de onder "Raakt ook" genoemde tests wijzigen (een voorwaarde voor de hele wijziging, geen eigen testbaar criterium).

- **release-versie/AC-1**: `TEMPLATE_VERSION` is een semver-tekst en gelijk aan de nieuwste kop `## [x.y.z] - JJJJ-MM-DD` in `docs/template-changelog.md`; een test faalt bij verschil, bij een releasekop zonder datum en als `## [Unreleased]` ontbreekt of niet de eerste kop is. Toets: `src/core/api/http/health-build.test.ts`
- **release-versie/AC-2**: `docs/template-changelog.md` bevat `## [Unreleased]` en `## [0.1.0] - 2026-11-15`. Dat elke regel die onder `[Unreleased]` in `CHANGELOG.md` stond nu onder `[0.1.0]` staat, is eenmalig bewijs in de PR (de verplaatsing in de diff, door de reviewer getoetst), geen blijvende test. Toets: `test/scripts/template-version.test.ts`
- **release-versie/AC-3**: `CHANGELOG.md` in de hoofdmap van de template bevat alleen een kop en een verwijzing naar `docs/template-changelog.md` (de test legt vast dat er geen releasekop van de template in staat; hij geldt ook in een app, waar het bestand van de app is, en wordt nergens overgeslagen). Toets: `test/scripts/template-version.test.ts`
- **release-versie/AC-4**: `pnpm app:init` schrijft `CHANGELOG.md` met `## [Unreleased]` en de regel `- Gestart vanaf template v<TEMPLATE_VERSION> (<sha>).`, en wijzigt `docs/template-changelog.md` niet. Ontbreekt `src/core/shared/template-version.ts`, dan stopt het script met een melding die het bestand noemt. Toets: `test/scripts/app-init-changelog.test.ts`
- **release-versie/AC-5**: De compatibiliteitstest van `app:init` (`test/scripts/app-init-template.test.ts`, leest in een app de invoer uit de git-historie) blijft groen voor een app die met een oudere template is gestart, waar `template-version.ts` en `docs/template-changelog.md` niet in die historie staan. Toets: `test/scripts/app-init-changelog.test.ts`
- **release-versie/AC-6**: `GET /api/health` zonder `build` in de config geeft `200 { ok: true, version: TEMPLATE_VERSION }` zonder sleutel `build`; met `build: 'abc1234'` geeft het ook `build: 'abc1234'`. Zonder sessie, zonder databaseaanroep. `GET /api/ready` blijft `{ ok }`. Toets: `src/core/api/http/health-build.test.ts`
- **release-versie/AC-7**: `BUILD_SHA` ontbreekt of is leeg: geldig, `buildSha` is `undefined`. Zeven en veertig kleine hexadecimale tekens: geldig. Zes tekens, 41 tekens, een hoofdletter of een ander teken: de omgeving wordt geweigerd met de naam `BUILD_SHA` in de melding en zonder de waarde. Toets: `src/core/api/env-build-sha-vorm.test.ts`
- **release-versie/AC-8**: `composeServer` geeft `build` in `deps` aan `buildApp` als `env.buildSha` gezet is, en laat de sleutel anders weg; `buildApp` van de app geeft hem door aan `createApp` (een test op `src/api/app.ts` met `build: 'abc1234'` ziet hem terug op `/api/health`). Toets: `src/api/app-health-build.test.ts`
- **release-versie/AC-9**: `scripts/check-image.sh` met de nagebootste docker en curl: slaagt bij `{"ok":true,"version":"<TEMPLATE_VERSION>"}` zonder `EXPECT_BUILD_SHA`; faalt bij een andere of ontbrekende `version`; faalt als `build` aanwezig is zonder `EXPECT_BUILD_SHA`; met `EXPECT_BUILD_SHA=abc1234` slaagt het alleen bij `"build":"abc1234"`. Dat de echte image met `--build-arg BUILD_SHA=<sha>` die waarde toont, is alleen in CI of bij de eigenaar te bewijzen en hoort bij de vervolg-PR. Toets: `test/scripts/check-image-versie.test.ts`
- **release-versie/AC-10**: Een PR die code wijzigt en `docs/template-changelog.md` bijwerkt, geeft geen docs-drift-waarschuwing (`test/rails/check-docs-drift-template-changelog.test.ts`; `check-docs-drift` zelf verandert niet, het telt alles onder `docs/` al als docs). Toets: `test/rails/check-docs-drift-fragment.test.ts`
- **release-versie/AC-11**: `ShellFrame` met `buildInfo={{ version: '0.2.0', build: '<40 hextekens>' }}` toont in een `contentinfo` de tekst `Versie 0.2.0 · build <eerste 7 tekens>`; met alleen `version` `Versie 0.2.0` zonder het woord build; zonder `buildInfo` is er geen `contentinfo`. De voet staat buiten `main` en is verborgen bij afdrukken. `SidebarShell` en `TopbarShell` geven `buildInfo` door, en `shellContract` laat een schil falen die hem niet doorgeeft. Toets: `src/core/web/ui/shell-build-info.test.tsx`, `src/core/web/ui/shell-contract.test.tsx`.
- **release-versie/AC-12**: `buildInfo()` van de API-client geeft bij een 2xx-status met `{ ok, version, build }` het object `{ version, build }`, met `{ ok, version }` alleen `{ version }`, met een `build` die geen tekst is ook alleen `{ version }`, en `null` bij een status buiten 2xx, een netwerkfout, een antwoord dat geen JSON is of een `version` die geen niet-lege tekst is; het gooit nooit. Toets: `src/core/web/lib/api-client-build-info.test.ts`.
- **release-versie/AC-13**: Tegen de echte stack staat onder een ingelogd scherm in de voet precies `Versie <version>`, met ` · build <eerste 7 tekens>` alleen als `GET /api/health` een `build` geeft (beide uit dat antwoord), en axe vindt in die staat geen overtreding. Toets: `e2e/shell.spec.ts`.
- **release-versie/AC-14**: Op `/design-system` (ook met een slash erachter) haalt `AppLayout` geen buildInfo op en staat er geen voet, zodat de pagina geen aanroep buiten `/api/me` doet (design-system/AC-10 en designsystem-toolbox/AC-8 blijven ongewijzigd, R-WEB-08); op elk ander pad wel. Toets: `src/web/features/layout/build-info-pad.test.ts`, `e2e/design-system.spec.ts`.

## Randgevallen

n.v.t. — de randgevallen staan in "Ontwerp" (een lege of anders gevormde `BUILD_SHA`, een ontbrekend `src/core/shared/template-version.ts`, health zonder `build`) en in de Acceptatiecriteria.

## Raakt ook

- Kritiek werk (ADR 0049 wijzigt, `Dockerfile`, `scripts/**`, `src/core/**`): de eigenaar keurt de PR goed. Geen aparte tester: de developer schrijft de tests eerst (env-vorm, health, `app:init`, het imagescript).
- Nieuw: `src/core/shared/template-version.ts`, `docs/template-changelog.md`. Gewijzigd: `CHANGELOG.md`, `src/core/api/env.ts`, `src/core/api/http/create-app.ts`, `src/core/api/server/compose.ts`, `src/api/app.ts`, `Dockerfile`, `scripts/check-image.sh`, `scripts/kit/app-init.mjs`.
- Bestaande tests die volgen, met reden: `test/scripts/app-init.test.ts`, `test/scripts/app-init-template.test.ts` en `test/scripts/proef-fixture.ts` (gesplitste wijzigingenlijst, nieuw invoerbestand); `src/core/api/http/create-app.test.ts` (titel en verwachting "alleen { ok: true }"), `src/core/api/server/compose.test.ts` (de twee plekken die het health-antwoord vergelijken) en `test/scripts/check-image-inputs.test.ts` (het nagebootste antwoord): health krijgt `version`. De `{ ok: true }` van `/api/ready` in die tests blijft.
- Niet in deze PR: `.github/workflows/ci.yml`, `.env.example` (de variabele is optioneel), `scripts/kit/check-docs-drift.mjs`, `rails/hooks/**`, `.claude/gates.json` (de rij `CHANGELOG.md` met besluit `agent` blijft voor het bestand van de app; `docs/**` dekt het nieuwe bestand).
- Docs: R-DEPLOY-01 gesplitst (health `{ ok, version, build? }`, ready `{ ok }`) met spiegels, ADR 0049 punt 1 (health toont versie en build, met het aanvaarde risico) met herzieningsregel, `docs/README.md` (de link "wat een template-update verandert"), `docs/nieuwe-app.md` en `docs/operations/agent-doorloop.md` waar ze `CHANGELOG.md` als plek voor templatewijzigingen noemen, `AGENTS.md`/`CLAUDE.md` alleen als ze het pad noemen.
- Wijzigingenlijst, "Bij een update": een app houdt bij het conflict haar eigen `CHANGELOG.md`, en geeft `build` door in `buildApp` als ze haar config uitpakt in plaats van doorgeeft.
- Verwijzingen naar `CHANGELOG.md` in specs met status gebouwd of vervallen blijven staan. Roadmap: het item dat versie en build "onderaan in de app" vraagt, bleef in de eerste PR open; het addendum (AC-11 tot AC-13) bouwt het en vinkt het af.
- Addendum: nieuw `src/web/features/layout/queries.ts`; gewijzigd `src/core/web/lib/api-client.ts`, `src/core/web/ui/shell-frame.tsx`, `sidebar-shell.tsx`, `topbar-shell.tsx`, `testing.tsx` (contractgeval), `src/core/web/copy/ui.ts`, `src/web/features/layout/app-layout.tsx`; docs `docs/gouden-pad.md` (een eigen schil geeft `buildInfo` door). Kritiek werk (`src/core/**`): de eigenaar keurt de PR goed. Bestaande test die volgt, met reden: `src/core/web/ui/shell-contract.test.tsx` (de voorbeeldschil `EigenSchil` geeft `buildInfo` door, anders faalt het nieuwe contractgeval).
- Addendum, wijzigingenlijst "Bij een update": `AppLayout` en `queries.ts` zijn app-code; een app neemt `useBuildInfo` over en geeft `buildInfo` aan haar schil, en een eigen schil geeft `buildInfo` uit `ShellProps` door aan `ShellFrame` (anders faalt haar `shellContract`).

## Buiten scope

De build-arg in de CI-job (vervolg-PR van de eigenaar); de update-procedure in `docs/nieuwe-app.md` en de check op migratievolgorde (volgende PR); app-configuratie naast templateconfiguratie; een release-workflow; versie en build op schermen zonder schil (`CenteredCard`).

## Testplan

n.v.t. — elke AC noemt zijn testbestand achter `Test:`; de voorwaarde voor de bestaande tests staat bovenaan de Acceptatiecriteria.

## Open vragen

Geen. Besloten door de eigenaar op 2026-11-15: versie en build-SHA in het openbare health-antwoord; de wijzigingenlijst van de template staat in `docs/template-changelog.md`.
