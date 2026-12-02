---
status: goedgekeurd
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
| F6 | `lefthook.yml` start alle jobs via PATH: `pnpm exec …` (pre-commit, `lefthook.yml:8` en `:11`), `node …` (commit-msg, `:18`), `pnpm gate:fast` (pre-push, `:23`). lefthook is 2.2.1 (`package.json:107`). | code |
| F7 | `gate-fast.mjs` start elke gate als `pnpm <script>` (`scripts/kit/gate-fast.mjs:62`) en heeft geen voorcontrole van de toolchain. `passend` (`scripts/kit/toolchain.mjs:13`) en `pnpmPin` (`:82`) zijn niet geëxporteerd; de cloudmelding staat in `CLOUD_OORZAAK` (`:28`). | code |
| F8 | `ophalen` en `controleer_sha256` (`scripts/cloud-setup.sh:57`–`74`) halen archief en checksumbestand met `curl` en stoppen zonder regel of bij een andere hash; de architectuur komt uit `uname -m` (`:114`–`118`); pnpm gaat daar via `npm install --global --prefix` (`:89`–`91`). | code |
| F9 | `node_modules/.modules.yaml` noemt de pnpm-versie die de boom installeerde, als `"packageManager": "pnpm@<versie>"`. | `node_modules/.modules.yaml` in deze werkmap |

**Gemeten op 1 december 2026 (Testplan, stap 1)** door de hoofdsessie, met lefthook 2.2.1 in een tijdelijke repo
(`lefthook install`, echte `git commit`, `commit.gpgsign` uit):

| # | Uitkomst |
|---|---|
| L1 | lefthook zet `rc` in het gegenereerde hooktemplate `.git/hooks/<hook>` als regel `[ -f <rc> ] && . <rc>`: één keer per hook, in de hook-shell, vóór lefthook de jobs start; niet per job. Wat het rc-bestand exporteert, erven alle jobs van die hook. |
| L2 | De regel staat er pas na `lefthook install` of de sync die lefthook zelf doet bij een gewijzigde configuratie; `scripts/cloud-setup.sh` draait `lefthook install` per sessie. |
| L3 | Ontbreekt het rc-bestand (bijvoorbeeld een oudere branch of een worktree zonder het bestand), dan slaagt de commit en draaien de hooks ongewijzigd (afgevangen door `[ -f ]`). |
| L4 | Een rc-bestand met een syntaxfout laat de hook falen (`Syntax error`, exit 1); een rc-bestand met `exit 3` ook. |
| L5 | `. rc.sh` zonder `/` zoekt via PATH (dash: `not found`); het pad in `rc` moet een `/` bevatten. |

Gevolg: een kapot rc-bestand breekt elke hook. Daarom is het bestand minimaal, slikt het elke fout in, en toetsen AC-9 en
AC-10 het met `sh -n`, `dash` en de echte lefthook-binary; CI draait die toetsen, ook na een upgrade van lefthook.

## Rollen en wie wat ziet

Geen app-gebruikers. De agent en de eigenaar zien de uitvoer van het kit-commando en, bij een afwijkende pin zonder gehaalde
toolchain, één regel van `gate:fast` of `feiten.mjs` in plaats van falende tests.

## Ontwerp

1. **Kit-commando** `node scripts/kit/pin-toolchain.mjs` (alleen `node:`-modules, zoals `scripts/kit/toolchain.mjs`, zodat
   het op de verkeerde Node draait). Projectroot is de `realpath` van de map van het script, twee niveaus omhoog, niet de
   `cwd`. Het leest de pins met de lezers uit `scripts/kit/toolchain.mjs` (Node-regel uit `mise.toml`, `pnpmPin`;
   exporteren, niet kopiëren) en valideert elke pin tegen `^\d+\.\d+\.\d+$` vóór hij in een URL of pad komt. Volgorde:
   1. Pin ongeldig: `✗`-regel, niets gedaan.
   2. Een geldige toolchain voor de huidige pins staat er al (punt 1g): de regel "hoort al bij de pin", niets gehaald, ook
      als de Node van de sessie nog oud is.
   3. `process.version` is `passend` en `pnpm --version` is gelijk aan de pin: de regel "op PATH passen", niets gehaald, en
      opruimen (punt 1h).
   4. Anders halen naar één map `.toolchain/pin-<nodepin>-<pnpmpin>-linux-<arch>/`:
   - a. Node: `node-v<pin>-linux-<arch>.tar.gz` en `SHASUMS256.txt` van `https://nodejs.org/dist/v<pin>/`, SHA256 van het
     archief tegen de regel voor precies die naam; geen regel of een andere hash: stoppen.
   - b. pnpm: het versiedocument `https://registry.npmjs.org/pnpm/<pin>`, daaruit `dist.tarball` (host moet
     `registry.npmjs.org` zijn) en `dist.integrity` (sha512); het tarball moet die integriteit hebben. Heeft het
     versiedocument `dependencies`, dan stopt het commando (pnpm wordt als één bundel gepubliceerd). Geen npm, dus geen
     `.npmrc` van de branch en geen lifecycle-scripts.
   - c. Downloaden met `curl -fsSL` zoals `ophalen` in `scripts/cloud-setup.sh` (volgt de proxy en de CA-bundel van de
     omgeving); de functie is injecteerbaar, zodat de tests zonder netwerk draaien.
   - d. Per archief, in deze volgorde: eerst de hash (a, b); dan de entries vooraf lezen met `tar -tvzf` en weigeren bij een
     absoluut pad, een component `..`, een hardlink, een apparaat- of fifo-bestand, of een symlink met een absoluut doel of
     een doel buiten de map (de symlinks `bin/npm`, `bin/npx` en `bin/corepack` van Node blijven binnen de map en mogen);
     pas dan `tar -xzf … -C <staging> --no-same-owner`. Na het uitpakken loopt een tweede controle (`lstat`) over de
     staging-map met dezelfde regels.
   - e. Staging is een verse map `.toolchain/.tmp-<pid>-<tijd>` (zelfde bestandssysteem). Daarin: `node/` (Node),
     `pnpm/` (pnpm) en `bin/` met `node` (relatieve symlink naar `../node/bin/node`) en `pnpm` (sh-wrapper die zijn eigen
     map uit `$0` afleidt en `exec "$d/node" "$d/../pnpm/bin/pnpm.cjs" "$@"` doet; geen absoluut pad naar de staging-map,
     zodat hij na de hernoeming blijft werken).
   - f. `bin/node --version` moet `v<pin>` geven en `bin/pnpm --version` `<pin>`; dan schrijft het `pin.json` (`node`,
     `pnpm`, `platform`, `arch`, sha256 en integriteit) als laatste bestand in de staging-map, en hernoemt het de hele
     staging-map atomisch naar de doelmap.
   - g. Geldig betekent: de doelmap voor de huidige pins, `platform` en `arch` bestaat, is geen symlink, heeft `pin.json`
     met die waarden en een `bin/node` en `bin/pnpm`. Staat er bij de hernoeming al een geldige doelmap (een gelijktijdige
     run), dan geldt dat als succes: de eigen staging-map wordt gewist.
   - h. Opruimen: doelmappen voor andere pins, en `.tmp-`-mappen ouder dan een uur (een jongere kan van een lopende run
     zijn); is `.toolchain/` daarna leeg, dan verdwijnt hij.
   - i. Subcommando `pad`: print precies één regel, het absolute pad van `bin/` in de geldige doelmap, en anders niets op
     stdout en, als `.toolchain/` bestaat, de `!`-regel op stderr. Exit altijd 0.
   - j. Subcommando `exec -- <commando> [args]`: draait het commando met `pad` vóór op PATH; zonder geldige doelmap de
     `✗`-regel en exit 1.
2. **Hooks.** `lefthook.yml` krijgt bovenaan `rc: scripts/kit/hook-toolchain.sh` (met `/`, L5). Het bestand is POSIX sh,
   minimaal, zonder `exit`, `set -e` of `return` op topniveau, en slikt elke fout in (L4). Het doet alleen iets als
   `.toolchain` een gewone map is (`[ -d ] && [ ! -L ]`): dan neemt het de uitvoer van `node scripts/kit/pin-toolchain.mjs
   pad` en zet die vóór op PATH, alleen als het één regel is die met `/` begint, geen `:` bevat en een map is. Stderr van
   `pad` blijft zichtbaar. Bestaat `.toolchain/` niet (lokaal, CI, elke sessie zonder pin-bump), dan draait er geen proces en
   verandert niets. Door L1 krijgen alle jobs van een hook (pre-commit, commit-msg, pre-push) dezelfde toolchain.
3. **Vertrouwensgrens.** De hooks voeren de gehaalde binaries uit, lokaal ook bij de eigenaar.

   | Dreiging | Maatregel |
   |---|---|
   | Pin met vreemde tekens (pad- of URL-injectie via `mise.toml` of `package.json` van de branch) | Elke pin moet `^\d+\.\d+\.\d+$` zijn vóór gebruik in een URL of pad; anders stoppen |
   | Gemanipuleerd archief onderweg of op een spiegel | HTTPS naar vaste hosts; Node: SHA256 uit `SHASUMS256.txt` van dezelfde release; pnpm: sha512 uit `dist.integrity`; tarball-URL alleen op `registry.npmjs.org` |
   | Gecompromitteerde bron zelf (nodejs.org, registry) | Niet afgedekt, gelijk aan mise en de terugval in `scripts/cloud-setup.sh` (OV-4) |
   | `.toolchain` of iets eronder is een symlink | Projectroot is de `realpath` van de scriptmap; `lstat` op `.toolchain` en alles eronder (niet op componenten boven de root); `hook-toolchain.sh` en `pad` negeren een symlinkte `.toolchain` |
   | Archief met absoluut pad, `..`, hardlink, speciaal bestand of symlink naar buiten | Na de hash: entries vooraf lezen (`tar -tvzf`) en weigeren vóór het uitpakken; uitpakken met `--no-same-owner` in een verse staging-map; daarna een tweede controle op de staging-map |
   | Verkeerde architectuur of platform | Alleen `linux` met `x64` of `arm64` (uit `process.platform`/`process.arch`, zoals `uname -m` in `cloud-setup.sh`); `--version`-controle van de gehaalde binaries |
   | Halve of gelijktijdige installatie | Alles in één staging-map, `pin.json` als laatste, één atomische hernoeming; een al bestaande geldige doelmap is succes |
   | Verouderde toolchain na een volgende pin-wijziging | `pad` vergelijkt `pin.json` met de huidige pins; geen match: PATH ongemoeid plus `!`-regel |
   | Uitvoer van `pad` die PATH vervuilt | `hook-toolchain.sh` neemt alleen één absolute regel zonder `:` die een map is |
   | Kapot rc-bestand breekt elke hook (L4) | Minimaal bestand zonder `exit`/`set -e`/`return`; AC-9 (`sh -n`, `dash`) en AC-10 (echte lefthook) in CI |
   | Per ongeluk gecommit of gescand | `/.toolchain/` in `.gitignore`; ESLint, Vitest, `tsc` (includes), knip, osv-scanner en de bestandswandelingen van `pnpm ratchet` slaan de map over (de npm-boom in Node bevat eigen lockfiles) |
   | Root-processen (startup-hook, `cloud-setup.sh`) gebruiken de map | Ze lezen en starten niets uit `.toolchain/`; de hooks draaien met dezelfde rechten als de agent (Bash-sandbox) |
4. **Eén duidelijke regel.** `scripts/kit/gate-fast.mjs` controleert als eerste stap, puur en zonder proces, `process.version`
   tegen de Node-pin (de functie `toolchainProbleem` met alleen het Node-deel); past hij niet, dan één regel en exit 1, vóór
   er een gate start. In het normale geval gebeurt er niets anders dan vandaag. `feiten.mjs` noemt in de cloud beide
   routes (punt 6).
5. **pnpm-bump en `node_modules`.** Na het halen leest het commando `"packageManager"` in `node_modules/.modules.yaml` (F9).
   Ontbreekt het bestand of is de versie niet `pnpm@<pin>`, dan noemt het de vervolgstap via het bestaande installatiepad
   (ADR 0110): `node scripts/kit/pin-toolchain.mjs exec -- node scripts/kit/pnpm-installeer.mjs --modus werkmap`. Met
   `--modus werkmap` staat de store in de werkmap, dus haalt pnpm de hele boom opnieuw via `registry.npmjs.org`; de regel en
   `docs/ENVIRONMENT.md` zeggen dat. Het commando installeert `node_modules` niet zelf: één stap, één mogelijke fout.
6. **Melding van `feiten.mjs` in de cloud** (besluit OV-3). `CLOUD_OORZAAK` in `scripts/kit/toolchain.mjs` noemt beide
   routes: op `main` een nieuwe sessie (startup-hook) of het veld "Setup script"; op een branch met een pin-bump het
   kit-commando en daarna `exec -- node scripts/kit/feiten.mjs`. Dat wijzigt de tekst van cloud-toolchain-zelfherstel/AC-11
   en de test daarvan (reden in de PR, R-TEST-02), met een `Herzien:`-regel in die spec.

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
- Al aanwezig: `✓ .toolchain/ hoort al bij de pin (Node <pin>, pnpm <pin>); niets gehaald`
- Niets nodig: `✓ Node <versie> en pnpm <versie> op PATH passen bij de pin; niets gehaald`
- Vervolgstap: `! node_modules is niet geïnstalleerd met pnpm <pin>: node scripts/kit/pin-toolchain.mjs exec -- node scripts/kit/pnpm-installeer.mjs --modus werkmap (haalt de hele boom via registry.npmjs.org)`
- Pin ongeldig: `✗ pin <tool> "<waarde>" is geen x.y.z-versie; niets gehaald`
- Niet bereikbaar: `✗ <url> niet bereikbaar (<reden>); in de cloud: draai dit commando met nodejs.org en registry.npmjs.org als toegestane hosts, zie docs/ENVIRONMENT.md, Problemen`
- Checksum: `✗ checksum van <naam> klopt niet of ontbreekt in SHASUMS256.txt; niets geïnstalleerd`
- Integriteit: `✗ integriteit van pnpm-<pin>.tgz klopt niet (dist.integrity van registry.npmjs.org); niets geïnstalleerd`
- Onveilige map: `✗ .toolchain is geen gewone map binnen <root> (symlink); niets geïnstalleerd`
- Onveilig archief: `✗ <naam> bevat <pad> (absoluut pad, .., link naar buiten, hardlink of speciaal bestand); niets geïnstalleerd`
- Platform: `✗ geen toolchain voor <platform>-<arch>; alleen linux-x64 en linux-arm64`
- Versiecontrole: `✗ de gehaalde <tool> geeft <werkelijk>, verwacht <pin>; niets geïnstalleerd`
- `pad` bij een verouderde of onvolledige map (stderr): `! .toolchain/ hoort niet bij de pin (Node <c>, pnpm <d>); de git-hooks gebruiken PATH. Opnieuw: node scripts/kit/pin-toolchain.mjs`
- `exec` zonder geldige map: `✗ geen toolchain voor deze pin in .toolchain/: draai eerst node scripts/kit/pin-toolchain.mjs`
- `gate:fast` bij een afwijkende Node: `✗ Node <versie> op PATH past niet bij de pin <pin> (mise.toml): node scripts/kit/pin-toolchain.mjs haalt de toolchain van deze branch, zie docs/ENVIRONMENT.md, Problemen`
- `feiten.mjs` in de cloud bij een afwijkende versie (vervangt `CLOUD_OORZAAK`):
  `✗ toolchain ontbreekt: <reden>; <reden> → in de cloud: op main een omgevingscache van vóór een pin-bump (start een nieuwe sessie, de startup-hook herstelt het, of de eigenaar wijzigt het veld "Setup script"); op een branch met een pin-bump: node scripts/kit/pin-toolchain.mjs, daarna node scripts/kit/pin-toolchain.mjs exec -- node scripts/kit/feiten.mjs; zie docs/ENVIRONMENT.md`

## Acceptatiecriteria

- **pin-toolchain/AC-1** — Gegeven geen `.toolchain/`, een Node die `passend` is en een `pnpm --version` gelijk aan
  `packageManager` (stubs), wanneer het commando draait, dan roept het de downloadfunctie niet aan, maakt het `.toolchain/`
  niet en geeft het precies de regel `✓ Node … en pnpm … op PATH passen bij de pin; niets gehaald`, exit 0.
  Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-2** — Gegeven een afwijkende Node-pin en een downloadstub die een in de test gebouwd archief en een
  bijpassende `SHASUMS256.txt` levert, en een versiedocument plus tgz met kloppende `dist.integrity`, wanneer het commando
  draait, dan staat er precies één map `.toolchain/pin-<nodepin>-<pnpmpin>-linux-<arch>/` met `bin/node`, `bin/pnpm` en
  `pin.json`, geven `bin/node --version` en `bin/pnpm --version` vanuit die doelmap `v<nodepin>` en `<pnpmpin>` (de
  wrapper bevat geen pad naar een `.tmp-`-map), geen `.tmp-`-map, vroeg het precies de URL's uit Ontwerp punt 1a en 1b op, en is de stdout de
  `✓ toolchain van de pin`-regel. Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-3** — Een archief waarvan de SHA256 afwijkt, een `SHASUMS256.txt` zonder regel voor de naam, een tgz
  met een andere sha512 dan `dist.integrity`, een `dist.tarball` op een andere host, of een versiedocument met
  `dependencies`, geeft elk de bijbehorende `✗`-regel, exit 1, start `tar` niet, en laat geen doelmap en geen staging-map
  achter. Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-4** — Een archief met een kloppende hash en een entry met een absoluut pad, een component `..`, een
  hardlink, een fifo, of een symlink met een absoluut doel of een doel buiten de map, geeft de regel
  `✗ … bevat …; niets geïnstalleerd` en exit 1; `tar -x` is niet gestart, en na afloop bestaat geen bestand buiten
  `.toolchain/` dat de test niet zelf schreef. Een relatieve symlink binnen de map (zoals `bin/npm`) is toegestaan.
  Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-5** — Is `.toolchain` een symlink (ook naar een map binnen de root), dan schrijft het commando niets en
  geeft het de regel `✗ .toolchain is geen gewone map binnen …`, en geeft `pad` niets op stdout. Wordt het script via een
  symlinkte bovenliggende map gestart, of met een andere `cwd`, dan is de projectroot de `realpath` van de scriptmap en
  weigert het commando niet om die bovenliggende symlink. Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-6** — Met `platform` anders dan `linux` of `arch` anders dan `x64`/`arm64` geeft het commando de
  `✗ geen toolchain voor`-regel zonder download; een gehaalde node-stub die een andere versie dan `v<pin>` meldt, geeft de
  `✗ de gehaalde node geeft`-regel en geen doelmap. Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-7** — Een Node- of pnpm-pin `26.13`, `26.13.1-rc.1`, `../26.13.1`, `26.13.1/x` of met een newline geeft
  de regel `✗ pin … is geen x.y.z-versie; niets gehaald` en exit 1, zonder download en zonder pad onder `.toolchain/`.
  Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-8** — `pad` print precies één regel, het absolute pad van `bin/` in de geldige doelmap, zonder `:`,
  alleen als die bij de huidige pins, het platform en de arch hoort en `pin.json`, `bin/node` en `bin/pnpm` er zijn; met een
  gewijzigde pin, een ontbrekende `pin.json` of een ontbrekende `bin/pnpm` print het niets op stdout en, als `.toolchain/`
  bestaat, de `!`-regel op stderr. `pad` eindigt altijd met exit 0. Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-9** — `scripts/kit/hook-toolchain.sh` slaagt voor `sh -n` en `dash -n`, en bevat op topniveau geen
  `exit`, `set -e` of `return`. Gesourcet in `dash` met een stub voor `pad` blijft de shell leven, is de status van de laatste
  opdracht 0, en verandert PATH alleen in het geval "geldige map, `pad` geeft één absolute regel zonder `:` die een map is";
  in de gevallen geen `.toolchain`, `.toolchain` als symlink, `.toolchain` als bestand, `pad` met exit 1, `pad` die faalt
  omdat `node` ontbreekt, een relatief pad, een pad met `:`, twee regels, of een pad dat geen map is, blijft PATH gelijk.
  Toets: `test/scripts/hook-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-10** — In een tijdelijke repo met de echte lefthook-binary uit `node_modules`, `lefthook install`, het
  echte `scripts/kit/hook-toolchain.sh` en jobs die `command -v node`, `command -v pnpm` en `pwd` naar een bestand schrijven,
  met een echte `git commit` en een echte `git push` naar een lokale bare remote: (a) zonder `.toolchain/` is PATH in elke job
  van pre-commit, commit-msg en pre-push gelijk aan dat van de aanroeper; (b) met een geldige `.toolchain/` voor de pin wijzen
  `node` en `pnpm` in elke job naar `.toolchain/`; (c) met een `pad` die exit 1 geeft of een symlinkte `.toolchain` slagen
  commit en push met het PATH van de aanroeper; (d) zonder het rc-bestand in de werkmap (oudere branch) slagen commit en push
  met ongewijzigde hooks. Toets: `test/scripts/pin-toolchain-lefthook.test.ts` (nieuw)
- **pin-toolchain/AC-11** — `lefthook.yml` heeft `rc: scripts/kit/hook-toolchain.sh`; de jobs zelf zijn ongewijzigd, en geen
  job bevat `--no-verify`, `LEFTHOOK=0` of `|| true` rond een check (alleen de bestaande `main-achterstand`).
  Toets: `test/scripts/pin-toolchain-lefthook.test.ts` (nieuw)
- **pin-toolchain/AC-12** — `gate:fast` met een Node-versie die niet `passend` is voor de pin in `mise.toml` (ingespoten)
  start geen enkele gate, geeft precies de `gate:fast`-regel uit Hergebruik en UX en exit 1; met een passende Node start het
  de gates zoals vóór deze spec, zonder extra proces. Toets: `test/scripts/gate-fast-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-13** — Na het halen, met een `node_modules/.modules.yaml` met `"packageManager": "pnpm@<oude versie>"`
  of zonder dat bestand, eindigt de uitvoer met de `! node_modules is niet geïnstalleerd met pnpm`-regel en installeert het
  commando niets; met `pnpm@<pin>` ontbreekt die regel. `exec -- <stub>` start de stub met `pad` vóór op PATH; zonder geldige
  doelmap geeft `exec` de `✗ geen toolchain voor deze pin`-regel en exit 1. Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-14** — Een tweede run met een geldige doelmap voor de huidige pins geeft de regel
  `✓ .toolchain/ hoort al bij de pin …; niets gehaald` zonder download, ook met een oude Node in de stub voor PATH. Twee
  gelijktijdige runs met dezelfde stubs eindigen beide met exit 0; staat bij de hernoeming al een geldige doelmap, dan wist
  de run zijn eigen staging-map. Na afloop: precies één geldige doelmap en geen `.tmp-`-map.
  Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-15** — Klopt PATH weer met de pin, dan verwijdert het commando doelmappen voor andere pins en `.tmp-`-mappen
  ouder dan een uur, laat het een jongere `.tmp-`-map staan, en verdwijnt een lege `.toolchain/`; een run die haalt, ruimt
  de doelmap van een vorige pin op. Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-16** — `.gitignore` bevat `/.toolchain/`; de configuratie van ESLint, Vitest, `tsc` (includes), knip en
  osv-scanner sluit `.toolchain/` uit of neemt hem niet op; `scripts/kit/pin-toolchain.mjs` en `scripts/kit/hook-toolchain.sh`
  importeren of starten niets onder `node_modules`, en `scripts/cloud-setup.sh` en `rails/hooks/` noemen `.toolchain` niet.
  Toets: `test/scripts/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-17** — `docs/ENVIRONMENT.md` heeft onder Problemen een kop met de `gate:fast`-melding uit Hergebruik en UX
  en een kop met `ERR_PNPM_PRIVATE_INSTALL_CREATE`; beide noemen de cloudroute voor een pin-bump: het commando, de
  toegestane hosts `nodejs.org` en `registry.npmjs.org`, de vervolgstap `node_modules` (de hele boom via
  `registry.npmjs.org`), en dat een nieuwe sessie op de branch het niet oplost (ADR 0112).
  Toets: `test/docs/pin-toolchain.test.ts` (nieuw)
- **pin-toolchain/AC-18** — `toolchainProbleem` met `cloud: true` en een afwijkende Node- of pnpm-versie geeft de
  `feiten.mjs`-regel uit Hergebruik en UX met beide routes, inclusief `node scripts/kit/pin-toolchain.mjs exec -- node
  scripts/kit/feiten.mjs`; zonder `cloud` is de tekst gelijk aan vóór deze spec. Toets: `test/scripts/toolchain-cloudoorzaak.test.ts`

## Randgevallen

| Situatie | Gedrag |
|---|---|
| Lokaal en in CI, geen `.toolchain/` | hooks ongewijzigd, geen extra proces (AC-10a) |
| Oudere branch of worktree zonder `scripts/kit/hook-toolchain.sh` | `[ -f ]` in het hooktemplate: hooks ongewijzigd (L3, AC-10d) |
| `lefthook.yml` gewijzigd, nog geen `lefthook install` | lefthook synct het hooktemplate zelf bij de volgende hook (L2) |
| Node-patchbump op de branch, nog niets gehaald | pre-commit werkt zoals nu; pre-push: één regel van `gate:fast` (AC-12); `feiten.mjs` noemt beide routes (AC-18) |
| pnpm-bump op de branch, nog niets gehaald | pnpm meldt zelf `ERR_PNPM_PRIVATE_INSTALL_CREATE` in elke pnpm-job (besluit OV-2); `docs/ENVIRONMENT.md` heeft die melding als kop (AC-17) |
| Na het halen; de sessie-Node past later ook | de hooks blijven `.toolchain/` gebruiken zolang die bij de pin hoort (besluit OV-1); hij blijft staan tot een pin-wijziging, waarna een run van het commando hem opruimt (AC-15) |
| Pin wijzigt opnieuw | `pad` geeft niets plus de `!`-regel; hooks vallen terug op PATH (AC-8) |
| Node op PATH nieuwer binnen dezelfde major | `passend`: geen melding, niets gehaald (AC-1) |
| `pnpm install` wist `node_modules` | `.toolchain/` staat buiten `node_modules` en blijft |
| Geen netwerk of host niet toegestaan | `✗ … niet bereikbaar`-regel, niets geïnstalleerd |
| macOS of andere arch | `✗ geen toolchain voor`-regel (AC-6) |
| Opruimen terwijl een hook in een andere sessie op dezelfde checkout de oude map gebruikt | alleen doelmappen van een andere pin en `.tmp-`-mappen ouder dan een uur gaan weg; een hook die toch een verwijderde map gebruikt, faalt bij de volgende `exec` met een gewone fout en slaagt bij herhalen. Restrisico, aanvaard: een werkmap hoort bij één sessie |
| Werkmap verwijderd | `.toolchain/` gaat mee; geen opruimtaak buiten de werkmap |

## Raakt ook

- Nieuw: `scripts/kit/pin-toolchain.mjs`, `scripts/kit/hook-toolchain.sh`. Gewijzigd: `lefthook.yml` (`rc`),
  `scripts/kit/gate-fast.mjs` (voorcontrole), `scripts/kit/toolchain.mjs` (pinlezers exporteren, `CLOUD_OORZAAK`),
  `.gitignore`, de configuratie van ESLint, Vitest, `tsc`, knip en osv-scanner waar die `.toolchain/` anders zou zien.
  Niveau per pad: `node scripts/kit/feiten.mjs pad <pad>`.
- Spec cloud-toolchain-zelfherstel: AC-11 en de tekst onder Hergebruik en UX krijgen een `Herzien:`-regel naar deze spec;
  `test/scripts/toolchain-cloudoorzaak.test.ts` wijzigt (reden in de PR, R-TEST-02).
- Invoer van de startup-hook: `lefthook.yml` en `scripts/kit/` vallen onder `INVOER` van cloud-toolchain-zelfherstel; de
  lijst verandert niet (`scripts/kit/hook-toolchain.sh` valt al onder `scripts/kit/`).
- Bestandswandelingen die niet via `git ls-files` lopen (`pnpm ratchet`, depcruise, `check:catalogus`): de bouwer
  controleert dat ze `.toolchain/` niet lezen.
- `docs/ENVIRONMENT.md` (Problemen, twee koppen), `docs/operations/agent-doorloop.md` als die de pushroute beschrijft,
  een fragment in `docs/template-changelog.d/` voor `docs/template-changelog.md` (een app krijgt het met een
  template-update; `CHANGELOG.md` is van de app). Geen roadmap-item: leerpunt #1087 is de aanleiding, en een item zet
  alleen de eigenaar (R-PRINC-08).
- Leerpunt #1087 sluiten met verwijzing naar het bewijs op `main`.
- `pnpm ratchet`, `pnpm test:unit`, `pnpm lint`, `pnpm format:check`, `pnpm typecheck`.

## Buiten scope

- Herstel door de startup-hook op een branch met een afwijkende pin, en elke wijziging aan
  `rails/hooks/lib/toolchain-herstel.mjs` en `scripts/cloud-setup.sh`.
- De toolchain van de Bash-tool zelf (PATH van de sessie); de agent gebruikt `exec` waar nodig.
- Andere tools uit `mise.toml` (dbmate, betterleaks, osv-scanner).
- macOS en Windows.
- Handtekeningcontrole van `SHASUMS256.txt` (besluit OV-4).
- `node_modules` automatisch installeren (Ontwerp punt 5).
- Een extra pre-commit-job met een voorcontrole (besluit OV-2).
- Een rail die schrijven in `.toolchain/` buiten het commando weigert: de hooks draaien met dezelfde rechten als de agent.

## Testplan

**Stap 1 — meten, vóór de bouw:** gedaan op 1 december 2026 door de hoofdsessie (L1–L5 hierboven). De stopgrond vervalt:
`rc` geldt voor alle jobs van een hook. AC-9 en AC-10 leggen het gemeten gedrag vast met de echte binary, dus een
lefthook-upgrade die het verandert, maakt CI rood.

**Stap 2 — bouwen:** eerst stubs met de definitieve signaturen (`haal(deps)`, `pad(deps)`, `exec`, voorcontrole in
`gate-fast.mjs`, `hook-toolchain.sh` als leeg-veilig bestand), zodat elke test op een assertie faalt. Alle downloads via een
geïnjecteerde functie; archieven, checksums, versiedocument en tgz bouwt de test zelf in `$TMPDIR` (ook de kwaadaardige
varianten van AC-3, AC-4 en AC-7). Geen netwerk. Elke negatieve test faalt op de huidige code (R-PRINC-04).

**Stap 3 — na de samenvoeging, in de cloud:** een branch die de Node-patch verhoogt: het commando met `nodejs.org` en
`registry.npmjs.org` als toegestane hosts, daarna `git push` zonder weigering en een groene pre-push. Uitslag in deze spec.

## Open vragen

Besloten door de hoofdsessie op 1 december 2026, na de spec-review, volgens de aanbevelingen; de merge door de eigenaar is
het besluit.

- **OV-1 ✅ besloten** — De hooks gebruiken `.toolchain/` zodra de doelmap bij de huidige pin hoort, ook als PATH al past:
  een `pnpm --version` per hook kost tot 20 s en kan hangen, en een exacte pin is nooit fout; het commando haalt alleen bij
  een afwijking en ruimt op zodra PATH weer past.
- **OV-2 ✅ besloten** — Geen extra pre-commit-job; bij een pnpm-bump meldt pnpm zelf `ERR_PNPM_PRIVATE_INSTALL_CREATE`, en
  `docs/ENVIRONMENT.md` heeft die melding als kop (AC-17).
- **OV-3 ✅ besloten** — De cloudmelding van `feiten.mjs` noemt beide routes, in deze PR (Ontwerp punt 6, AC-18).
- **OV-4 ✅ besloten** — Geen handtekeningcontrole van `SHASUMS256.txt` nu; zelfde niveau als mise en de terugval in
  `scripts/cloud-setup.sh`.
- **OV-5 ✅ besloten** — Geen ADR (R-WERK-06): geen contract tussen zones, geen nieuwe dependency, geen rechten verruimd of
  check afgezwakt, geen geaccepteerd ADR gewijzigd; ADR 0112 blijft ongewijzigd.
