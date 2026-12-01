---
status: voorstel
namespace: pin-toolchain
---

# Toolchain van de branch-pin voor de git-hooks

## Doel

Een branch die de Node- of pnpm-pin verhoogt, kan in een cloudsessie committen en pushen met de gewone git-hooks: één
kit-commando haalt de toolchain van de pin naar de werkmap, en de hooks gebruiken die alleen zolang hij bij de pin hoort.

## Aanleiding en gemeten feiten

Aanleiding (framework §1): leerpunt #1087. In PR #1085 (Node 26.13.0 → 26.13.1) draaide de pre-push-hook `pnpm gate:fast`
met de Node van `main` op PATH; `feiten.mjs` weigerde die (`✗ toolchain ontbreekt: Node v26.13.0, verwacht 26.13.1`),
ongeveer 80 unit-tests faalden, en de push kon niet. Kosten: 6,5 uur, 7 weigeringen, de eigenaar pushte lokaal.

| # | Feit | Bron |
|---|---|---|
| F1 | De cloudomgeving installeert de pins van `main`; `~/.local/bin/node` wijst naar de mise-installatie van die pin. | leerpunt #1087, stap 1 |
| F2 | In de Bash-sandbox is `~/.local` alleen-lezen; schrijfbaar zijn de werkmap en `$TMPDIR`. `bash scripts/cloud-setup.sh` werkt daarom niet vanuit de sessie, en pnpm die naar de `packageManager`-versie wil wisselen faalt met `ERR_PNPM_PRIVATE_INSTALL_CREATE`. | gemeten in de sessie van deze spec |
| F3 | `nodejs.org` en `registry.npmjs.org` staan niet standaard open; een commando met die host als toegestane host haalde `https://nodejs.org/dist/v26.13.1/SHASUMS256.txt` wel op. | gemeten in de sessie van deze spec |
| F4 | De startup-hook (ADR 0112, spec [cloud-toolchain-zelfherstel](cloud-toolchain-zelfherstel.md)) herstelt alleen als de installatie-invoer gelijk is aan `main`; een branch met een pin-bump valt daar bewust buiten. | die spec, Buiten scope |
| F5 | `mise exec -- node scripts/kit/gate-fast.mjs` was op dezelfde branch groen: alleen de toolchain van de hook klopte niet. | leerpunt #1087, stap 6 |
| F6 | `lefthook.yml` start alle jobs via PATH: `pnpm exec …` (pre-commit, `lefthook.yml:8` en `:11`), `node …` (commit-msg, `:18`), `pnpm gate:fast` (pre-push, `:23`). lefthook is 2.2.1 (`package.json:107`); het schema in `node_modules/lefthook/schema.json` kent een optie `rc` ("Provide an rc file - a simple sh script"). Hoe 2.2.1 die laadt (per job, `cwd`, wat een fout in het rc-bestand doet) is niet gemeten. | `lefthook.yml`, `package.json`, schema |
| F7 | `gate-fast.mjs` start elke gate als `pnpm <script>` (`scripts/kit/gate-fast.mjs:62`) en heeft geen voorcontrole van de toolchain. `passend` (`scripts/kit/toolchain.mjs:13`) en `pnpmPin` (`:82`) zijn niet geëxporteerd; de cloudmelding staat in `CLOUD_OORZAAK` (`:28`). | code |
| F8 | `ophalen` en `controleer_sha256` (`scripts/cloud-setup.sh:57`–`74`) halen archief en checksumbestand met `curl` en stoppen zonder regel of bij een andere hash; de architectuur komt uit `uname -m` (`:114`–`118`); pnpm gaat daar via `npm install --global --prefix` (`:89`–`91`). | code |

## Rollen en wie wat ziet

Geen app-gebruikers. De agent en de eigenaar zien de uitvoer van het kit-commando en, bij een afwijkende pin zonder gehaalde
toolchain, één regel van `gate:fast` in plaats van falende tests.

## Ontwerp

1. **Kit-commando** `node scripts/kit/pin-toolchain.mjs` (alleen `node:`-modules, zoals `scripts/kit/toolchain.mjs`, zodat
   het op de verkeerde Node draait). Het leest de pins met de lezers uit `scripts/kit/toolchain.mjs` (Node-regel uit
   `mise.toml`, `pnpmPin`; exporteren, niet kopiëren). Passen `process.version` (regel `passend`) én `pnpm --version` al bij
   de pin, dan haalt het niets. Anders haalt het beide naar `.toolchain/` in de projectroot:
   - Node: `node-v<pin>-linux-<arch>.tar.gz` en `SHASUMS256.txt` van `https://nodejs.org/dist/v<pin>/`, SHA256 van het
     archief tegen de regel voor precies die naam; geen regel of een andere hash: stoppen.
   - pnpm: het versiedocument `https://registry.npmjs.org/pnpm/<pin>`, daaruit `dist.tarball` (host moet
     `registry.npmjs.org` zijn) en `dist.integrity` (sha512); het tarball moet die integriteit hebben. Heeft het
     versiedocument `dependencies`, dan stopt het commando (pnpm wordt als één bundel gepubliceerd). Geen npm, dus geen
     `.npmrc` van de branch en geen lifecycle-scripts.
   - Downloaden met `curl -fsSL` zoals `ophalen` in `scripts/cloud-setup.sh` (volgt de proxy en de CA-bundel van de
     omgeving); de functie is injecteerbaar, zodat de tests zonder netwerk draaien.
   - Uitpakken met `tar` in een verse staging-map `.toolchain/.tmp-<pid>-<tijd>` (zelfde bestandssysteem), controleren
     (punt 3), dan atomisch hernoemen naar `.toolchain/node-v<pin>-linux-<arch>/` en `.toolchain/pnpm-<pin>/`, met een
     wrapper `.toolchain/pnpm-<pin>/bin/pnpm` (sh, `exec` met absolute paden naar de gehaalde `node` en `bin/pnpm.cjs`).
   - Tot slot `<gehaalde node> --version` moet `v<pin>` geven en de wrapper `<pin>`; pas dan schrijft het
     `.toolchain/pin.json` (`node`, `pnpm`, `platform`, `arch`, sha256 en integriteit), atomisch, als laatste stap.
     Oude `node-v*`- en `pnpm-*`-mappen in `.toolchain/` ruimt het daarna op.
   - Subcommando `pad`: print de twee bin-mappen (`<pnpm-bin>:<node-bin>`, absoluut) als `pin.json` hoort bij de huidige
     pins, `platform` en `arch` en beide mappen intact zijn; anders niets op stdout en, als `.toolchain/` bestaat, de
     `!`-regel op stderr. Exit altijd 0.
   - Subcommando `exec -- <commando> [args]`: draait het commando met de `pad`-mappen vóór op PATH (voor de vervolgstap
     `node_modules`, punt 5); zonder geldige `.toolchain/` de `✗`-regel en exit 1.
2. **Hooks.** `lefthook.yml` krijgt bovenaan `rc: scripts/kit/hook-toolchain.sh`, een POSIX-sh-bestand dat alleen iets doet
   als `.toolchain` een gewone map is (`[ -d ] && [ ! -L ]`): dan zet het de uitvoer van `node scripts/kit/pin-toolchain.mjs
   pad` vóór op PATH, als die niet leeg is. Bestaat `.toolchain/` niet (lokaal, CI, elke sessie zonder pin-bump), dan draait
   er geen proces en verandert niets. Het rc-bestand faalt nooit: een fout in `pad` laat PATH ongemoeid. Alle jobs (pre-commit,
   commit-msg, pre-push) krijgen zo dezelfde toolchain. Stap 1 van het Testplan meet het gedrag van `rc` in 2.2.1; past het
   niet, dan valt de bouw terug op een wrapper per job (zelfde `pad`-logica) en beslist de eigenaar vóór de bouw verdergaat.
3. **Vertrouwensgrens.** De hooks voeren de gehaalde binaries uit, lokaal ook bij de eigenaar.

   | Dreiging | Maatregel |
   |---|---|
   | Gemanipuleerd archief onderweg of op een spiegel | HTTPS naar vaste hosts; Node: SHA256 uit `SHASUMS256.txt` van dezelfde release; pnpm: sha512 uit `dist.integrity`; tarball-URL alleen op `registry.npmjs.org` |
   | Gecompromitteerde bron zelf (nodejs.org, registry) | Niet afgedekt, gelijk aan mise en de terugval in `scripts/cloud-setup.sh` (OV-4) |
   | `.toolchain` of een voorloopcomponent is een symlink, of ligt buiten de projectroot | `lstat` op elke component vanaf de root; `realpath` moet onder de root liggen; anders stoppen zonder te schrijven. `hook-toolchain.sh` en `pad` negeren een symlinkte `.toolchain` |
   | Symlink of hardlink in het archief naar buiten de doelmap | Na het uitpakken in de staging-map: elke symlink moet binnen de doelmap uitkomen, geen gewoon bestand met meer dan één link, geen apparaat- of fifo-bestand; anders staging wissen en stoppen |
   | Verkeerde architectuur of platform | Alleen `linux` met `x64` of `arm64` (uit `process.platform`/`process.arch`, zoals `uname -m` in `cloud-setup.sh`); `--version`-controle van de gehaalde binaries |
   | Halve of gelijktijdige installatie | Staging plus atomische hernoeming; `pin.json` als laatste; `pad` eist `pin.json` én intacte mappen |
   | Verouderde toolchain na een volgende pin-wijziging | `pad` vergelijkt `pin.json` met de huidige pins; geen match: PATH ongemoeid plus `!`-regel |
   | Per ongeluk gecommit | `/.toolchain/` in `.gitignore`; ESLint, Vitest en de bestandswandelingen van `pnpm ratchet` slaan de map over |
   | Root-processen (startup-hook, `cloud-setup.sh`) gebruiken de map | Ze lezen en starten niets uit `.toolchain/`; de hooks draaien met dezelfde rechten als de agent (Bash-sandbox) |
4. **Eén duidelijke regel.** `scripts/kit/gate-fast.mjs` controleert als eerste stap, puur en zonder proces, `process.version`
   tegen de Node-pin (de functie `toolchainProbleem` met alleen het Node-deel); past hij niet, dan één regel en exit 1, vóór
   er een gate start. In het normale geval gebeurt er niets anders dan vandaag.
5. **pnpm-bump en `node_modules`.** Na het halen draait het commando de controle van `toolchainProbleemIn` met de gehaalde
   toolchain op PATH. Ontbreekt `node_modules` of past het niet, dan noemt het de vervolgstap via het bestaande installatiepad
   (ADR 0110): `node scripts/kit/pin-toolchain.mjs exec -- node scripts/kit/pnpm-installeer.mjs --modus werkmap`. Het
   commando installeert `node_modules` niet zelf: één stap, één mogelijke fout.

## Kopieer de vorm van

- `scripts/cloud-setup.sh` — `ophalen` en `controleer_sha256`: archief plus checksumbestand van dezelfde release, controle op
  de exacte naam, bij twijfel stoppen zonder iets te installeren
- `scripts/kit/toolchain.mjs` — `passend`, `pnpmPin` en de meldingsvorm `✗ … → …`, zonder dependencies
- `scripts/kit/pnpm-installeer.mjs` — pure kern plus een dunne ingang met `import.meta.main`; schrijven alleen in de werkmap
- `test/scripts/cloud-setup.test.ts` — stubs op PATH, zonder netwerk
- `test/scripts/pnpm-installeer.test.ts` — toetsen dat er niets buiten de werkmap geschreven wordt

## Hergebruik en UX

Geen UI. Hergebruik: de pinlezers en `passend` uit `scripts/kit/toolchain.mjs`, `scripts/kit/pnpm-installeer.mjs` voor
`node_modules`, de downloadvorm uit `scripts/cloud-setup.sh` (dat zelf ongewijzigd blijft). Zichtbare tekst, letterlijk
(`<…>` ingevuld):

- Gehaald: `✓ toolchain van de pin in .toolchain/: Node <pin>, pnpm <pin> (<s> s); de git-hooks gebruiken hem zolang de pin gelijk blijft`
- Niets nodig: `✓ Node <versie> en pnpm <versie> op PATH passen bij de pin; niets gehaald`
- Vervolgstap: `! node_modules past niet bij deze toolchain: node scripts/kit/pin-toolchain.mjs exec -- node scripts/kit/pnpm-installeer.mjs --modus werkmap`
- Niet bereikbaar: `✗ <url> niet bereikbaar (<reden>); in de cloud: draai dit commando met nodejs.org en registry.npmjs.org als toegestane hosts, zie docs/ENVIRONMENT.md, Problemen`
- Checksum: `✗ checksum van <naam> klopt niet of ontbreekt in SHASUMS256.txt; niets geïnstalleerd`
- Integriteit: `✗ integriteit van pnpm-<pin>.tgz klopt niet (dist.integrity van registry.npmjs.org); niets geïnstalleerd`
- Onveilige map: `✗ .toolchain is geen gewone map binnen <root> (symlink of daarbuiten); niets geïnstalleerd`
- Onveilig archief: `✗ <naam> bevat <pad> (link naar buiten, hardlink of speciaal bestand); niets geïnstalleerd`
- Platform: `✗ geen toolchain voor <platform>-<arch>; alleen linux-x64 en linux-arm64`
- Versiecontrole: `✗ de gehaalde <tool> geeft <werkelijk>, verwacht <pin>; niets geïnstalleerd`
- `pad` bij een verouderde map (stderr): `! .toolchain/ hoort bij Node <a> en pnpm <b>, de pin is Node <c> en pnpm <d>; de git-hooks gebruiken PATH. Opnieuw: node scripts/kit/pin-toolchain.mjs`
- `exec` zonder geldige map: `✗ geen toolchain voor deze pin in .toolchain/: draai eerst node scripts/kit/pin-toolchain.mjs`
- `gate:fast` bij een afwijkende Node: `✗ Node <versie> op PATH past niet bij de pin <pin> (mise.toml): node scripts/kit/pin-toolchain.mjs haalt de toolchain van deze branch, zie docs/ENVIRONMENT.md, Problemen`

## Acceptatiecriteria

- **pin-toolchain/AC-1** — Gegeven een Node die `passend` is en een `pnpm --version` gelijk aan `packageManager` (stubs),
  wanneer het commando draait, dan roept het de downloadfunctie niet aan, maakt het `.toolchain/` niet en geeft het precies de
  regel `✓ Node … en pnpm … op PATH passen bij de pin; niets gehaald`, exit 0. Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-2** — Gegeven een afwijkende Node-pin en een downloadstub die een in de test gebouwd archief en een
  bijpassende `SHASUMS256.txt` levert, en een versiedocument plus tgz met kloppende `dist.integrity`, wanneer het commando
  draait, dan staan `.toolchain/node-v<pin>-linux-<arch>/`, `.toolchain/pnpm-<pin>/bin/pnpm` en als laatste `pin.json`,
  vroeg het precies de URL's uit Ontwerp punt 1 op, en is de stdout de `✓ toolchain van de pin`-regel. Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-3** — Een archief waarvan de SHA256 afwijkt, een `SHASUMS256.txt` zonder regel voor de naam, een tgz
  met een andere sha512 dan `dist.integrity`, een `dist.tarball` op een andere host, of een versiedocument met
  `dependencies`, geeft elk de bijbehorende `✗`-regel, exit 1, en laat `.toolchain/` zonder nieuwe map en zonder
  staging-map achter. Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-4** — Een archief met een symlink naar buiten de doelmap (`../../x` of absoluut), met een hardlink, of
  met een fifo geeft de regel `✗ … bevat …; niets geïnstalleerd` en exit 1, en na afloop bestaat geen bestand buiten
  `.toolchain/` dat de test niet zelf schreef; een symlink binnen de doelmap (zoals `bin/npm`) is toegestaan.
  Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-5** — Is `.toolchain` een symlink (ook naar een map binnen de root), of is de projectroot via een
  symlinkte component zo bereikt dat `.toolchain` daarbuiten uitkomt, dan schrijft het commando niets en geeft het de regel
  `✗ .toolchain is geen gewone map binnen …`; `pad` geeft dan geen uitvoer op stdout. Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-6** — Met `platform` anders dan `linux` of `arch` anders dan `x64`/`arm64` geeft het commando de
  `✗ geen toolchain voor`-regel zonder download; een gehaalde node-stub die een andere versie dan `v<pin>` meldt, geeft de
  `✗ de gehaalde node geeft`-regel en geen `pin.json`. Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-7** — `pad` print `<pnpm-bin>:<node-bin>` (absoluut) alleen als `pin.json` hoort bij de huidige pins,
  het platform en de arch en beide mappen intact zijn; met een gewijzigde pin, een ontbrekende `pin.json` of een
  ontbrekende map print het niets op stdout, en bestaat `.toolchain/`, de `!`-regel op stderr. `pad` eindigt altijd met
  exit 0. Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-8** — In een tijdelijke repo met de echte lefthook uit `node_modules` en het echte
  `scripts/kit/hook-toolchain.sh`, en jobs die `command -v node`, `command -v pnpm` en `pwd` naar een bestand schrijven: (a)
  zonder `.toolchain/` is PATH in elke job van pre-commit, commit-msg en pre-push gelijk aan dat van de aanroeper; (b) met een
  geldige `.toolchain/` voor de pin wijzen `node` en `pnpm` in elke job naar `.toolchain/`; (c) met een `pad` dat exit 1
  geeft of een symlinkte `.toolchain` draait elke job met het PATH van de aanroeper. Toets: `test/scripts/pin-toolchain-lefthook.test.ts` (nieuw)
- **pin-toolchain/AC-9** — `lefthook.yml` heeft `rc: scripts/kit/hook-toolchain.sh`; de jobs zelf zijn ongewijzigd, en geen
  job bevat `--no-verify`, `LEFTHOOK=0` of `|| true` rond een check (alleen de bestaande `main-achterstand`). Toets: `test/scripts/pin-toolchain-lefthook.test.ts` (nieuw)
- **pin-toolchain/AC-10** — `gate:fast` met een Node-versie die niet `passend` is voor de pin in `mise.toml` (ingespoten)
  start geen enkele gate, geeft precies de regel `✗ Node … op PATH past niet bij de pin … node scripts/kit/pin-toolchain.mjs
  haalt de toolchain van deze branch, zie docs/ENVIRONMENT.md, Problemen` en exit 1; met een passende Node start het de
  gates zoals vóór deze spec, zonder extra proces. Toets: `test/scripts/gate-fast-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-11** — Gegeven een gehaalde toolchain en een stub voor `toolchainProbleemIn` die
  `node_modules ontbreekt` meldt, dan eindigt de uitvoer met de `! node_modules past niet`-regel en installeert het commando
  niets; `exec -- <stub>` start de stub met de `pad`-mappen vóór op PATH, en zonder geldige `.toolchain/` geeft `exec` de
  `✗ geen toolchain voor deze pin`-regel en exit 1. Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-12** — Twee gelijktijdige runs met dezelfde stubs eindigen beide met exit 0 en laten precies één intacte
  map per tool, één geldige `pin.json` en geen `.tmp-`-map achter; een run na een pin-wijziging ruimt de mappen van de oude
  pin op. Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-13** — `.gitignore` bevat `/.toolchain/`; de ESLint- en Vitest-configuratie negeren `.toolchain/**`;
  `scripts/kit/pin-toolchain.mjs` en `scripts/kit/hook-toolchain.sh` importeren of starten niets onder `node_modules`, en
  `scripts/cloud-setup.sh` en `rails/hooks/` noemen `.toolchain` niet. Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-14** — `docs/ENVIRONMENT.md` heeft onder Problemen een kop met de melding van `gate:fast` uit
  Hergebruik en UX, die de cloudroute voor een pin-bump noemt: het commando, de toegestane hosts `nodejs.org` en
  `registry.npmjs.org`, de vervolgstap `node_modules`, en dat een nieuwe sessie op de branch het niet oplost (ADR 0112).
  Toets: `test/docs/pin-toolchain.test.ts` (nieuw)

## Randgevallen

| Situatie | Gedrag |
|---|---|
| Lokaal en in CI, geen `.toolchain/` | hooks ongewijzigd, geen extra proces (AC-8a) |
| Node-patchbump op de branch, nog niets gehaald | pre-commit werkt zoals nu; pre-push: één regel van `gate:fast` (AC-10) |
| pnpm-bump op de branch, nog niets gehaald | pnpm meldt zelf `ERR_PNPM_PRIVATE_INSTALL_CREATE` in elke pnpm-job (OV-2); de kop in `docs/ENVIRONMENT.md` noemt die melding ook |
| Na het halen; branch later gelijk aan `main` en de omgeving klopt weer | `pin.json` hoort nog bij de pin: de hooks gebruiken `.toolchain/` met dezelfde versies (OV-1) |
| Pin wijzigt opnieuw | `pad` geeft niets plus de `!`-regel; hooks vallen terug op PATH (AC-7) |
| Node op PATH nieuwer binnen dezelfde major | `passend`: geen melding, niets gehaald (AC-1) |
| `pnpm install` wist `node_modules` | `.toolchain/` staat buiten `node_modules` en blijft |
| Geen netwerk of host niet toegestaan | `✗ … niet bereikbaar`-regel, niets geïnstalleerd |
| macOS of andere arch | `✗ geen toolchain voor`-regel (AC-6) |
| Werkmap verwijderd | `.toolchain/` gaat mee; geen opruimtaak buiten de werkmap |

## Raakt ook

- Nieuw: `scripts/kit/pin-toolchain.mjs`, `scripts/kit/hook-toolchain.sh`. Gewijzigd: `lefthook.yml` (`rc`),
  `scripts/kit/gate-fast.mjs` (voorcontrole), `scripts/kit/toolchain.mjs` (pinlezers exporteren, gedrag gelijk),
  `.gitignore`, ESLint- en Vitest-configuratie. Niveau per pad: `node scripts/kit/feiten.mjs pad <pad>`.
- Invoer van de startup-hook: `lefthook.yml` en `scripts/kit/` vallen onder `INVOER` van cloud-toolchain-zelfherstel; de
  lijst verandert niet (`scripts/kit/hook-toolchain.sh` valt al onder `scripts/kit/`).
- Bestandswandelingen die niet via `git ls-files` lopen (`pnpm ratchet`, depcruise, `check:catalogus`): de bouwer
  controleert dat ze `.toolchain/` niet lezen.
- `docs/ENVIRONMENT.md` (Problemen), `docs/operations/agent-doorloop.md` als die de pushroute beschrijft, `CHANGELOG.md` en
  `docs/template-changelog.md` (een app krijgt het met een template-update), `docs/roadmap.md` met #1087 als aanleiding.
- Leerpunt #1087 sluiten met verwijzing naar het bewijs op `main`.
- `pnpm ratchet`, `pnpm test:unit`, `pnpm lint`, `pnpm format:check`, `pnpm typecheck`.

## Buiten scope

- Herstel door de startup-hook op een branch met een afwijkende pin, en elke wijziging aan
  `rails/hooks/lib/toolchain-herstel.mjs` en `scripts/cloud-setup.sh`.
- De toolchain van de Bash-tool zelf (PATH van de sessie); de agent gebruikt `exec` waar nodig.
- Andere tools uit `mise.toml` (dbmate, betterleaks, osv-scanner).
- macOS en Windows.
- Handtekeningcontrole van `SHASUMS256.txt` (OV-4).
- `node_modules` automatisch installeren (Ontwerp punt 5).
- Een rail die schrijven in `.toolchain/` buiten het commando weigert: de hooks draaien met dezelfde rechten als de agent.

## Testplan

**Stap 1 — meten, vóór de bouw:** lefthook 2.2.1 met `rc` in een tijdelijke repo: wordt het bestand per job geladen, in welke
`cwd`, gelden de PATH-wijzigingen voor `run`-jobs van alle drie de hooks, en wat doet een rc-bestand dat faalt. Bron: het
gedrag zelf (AC-8 als test), niet de documentatie. **Stopgrond:** geldt `rc` niet voor alle jobs of breekt een fout erin de
job, dan legt de bouwer de wrapper per job voor aan de eigenaar.

**Stap 2 — bouwen:** eerst stubs met de definitieve signaturen (`haal(deps)`, `pad(deps)`, `exec`, voorcontrole in
`gate-fast.mjs`), zodat elke test op een assertie faalt. Alle downloads via een geïnjecteerde functie; archieven, checksums,
versiedocument en tgz bouwt de test zelf in `$TMPDIR` (ook de kwaadaardige varianten van AC-3 en AC-4). Geen netwerk.
Elke negatieve test faalt op de huidige code (R-PRINC-04).

**Stap 3 — na de samenvoeging, in de cloud:** een branch die de Node-patch verhoogt: het commando met `nodejs.org` en
`registry.npmjs.org` als toegestane hosts, daarna `git push` zonder weigering en een groene pre-push. Uitslag in deze spec.

## Open vragen

- **OV-1** — Wanneer gebruiken de hooks `.toolchain/`? Opties: (a) altijd als `pin.json` bij de huidige pin hoort; (b)
  alleen als ook de Node of pnpm op PATH afwijkt. Aanbeveling: (a). De letterlijke wens is (b), maar (b) vraagt per job een
  `pnpm --version` (tot 20 s, kan hangen), en een exacte pin gebruiken is nooit fout; het commando haalt alleen bij een
  afwijking, dus zonder pin-bump bestaat de map niet.
- **OV-2** — Pre-commit bij een pnpm-bump zonder gehaalde toolchain: (a) geen extra job, pnpm meldt zelf
  `ERR_PNPM_PRIVATE_INSTALL_CREATE` en `docs/ENVIRONMENT.md` heeft die melding als tweede kop; (b) een eerste pre-commit-job
  met de voorcontrole, die in het normale geval een extra proces kost. Aanbeveling: (a), het normale geval blijft gelijk.
- **OV-3** — `feiten.mjs` zegt in de cloud bij een afwijkende versie "start een nieuwe sessie" (cloud-toolchain-zelfherstel
  AC-11); op een branch met een pin-bump helpt dat niet. Opties: (a) de melding uitbreiden met
  `node scripts/kit/pin-toolchain.mjs` en AC-11 daar met een `Herzien:`-regel bijwerken, in deze PR; (b) later. Aanbeveling:
  (a), het is de eerste regel die een agent ziet.
- **OV-4** — Handtekening van `SHASUMS256.txt` controleren (Node-releasesleutels in de repo, `gpg` nodig)? Aanbeveling: nee,
  nu niet; zelfde niveau als mise en de terugval in `scripts/cloud-setup.sh`, eventueel later voor alle drie samen.
- **OV-5** — ADR nodig (R-WERK-06)? Aanbeveling: nee. Geen contract tussen zones, geen nieuwe dependency (Node en pnpm zijn al
  pins), geen rechten verruimd of check afgezwakt, geen geaccepteerd ADR gewijzigd; ADR 0112 blijft ongewijzigd.
