---
status: goedgekeurd
namespace: rolhek-weigerroute
---

# Rolhek en werkstraat: elke weigering wijst de route, de tester-stop blokkeert alleen op eigen bestanden

Werkpakketten WP9b en WP10 uit `docs/reviews/2026-12-01-solidificeren.md` (thema T5). Bevindingen:
`kale-glob-gh-weigering`, `reviewer-feiten-absolute-path`, `verouderde-hookcommentaren` (hookkant) en `tester-stop-lus`
uit `docs/reviews/2026-12-01-solidificeren-bevindingen.md`, plus de wrijving rond de naam van een kitscript als pad.

## Doel

Een agent die het rolhek of de tester-stop raakt, leest in de melding welke vorm wel kan. De tester blijft niet hangen op
fouten in bestanden die hij niet mag schrijven. Geen regel wordt verzwakt (R-PRINC-09, R-ROL-10).

## Rollen en wie wat ziet

- Elke rol: de weigering van de kale glob (`rails/hooks/lib/rolhek.mjs:830`) en van een kitscriptnaam als pad
  (`rails/hooks/lib/rolhek.mjs:318`) noemt de route.
- Reviewer: `node <werkmaproot>/scripts/kit/feiten.mjs …` mag, naast de relatieve vorm (`rails/hooks/lib/rolhek.mjs:1394`).
- Tester: de SubagentStop-hook (`rails/hooks/lib/werkstraat.mjs:194`) blokkeert alleen op diagnostiek in bestanden die
  hij mag schrijven (onder `testpaden`); de rest meldt hij als "buiten je rol".
- Hoofdsessie: ziet die melding (systemMessage). Bij haar volgende Stop typecheckt haar eigen Stop-feedback
  (`rails/hooks/lib/werkstraat.mjs:134`) het hele project; die zwijgt wel bij `stop_hook_active` en in plan mode.

## Datawijzigingen (met grants)

n.v.t. — geen database.

## Routes en foutcodes

n.v.t. — geen route of permissie.

## Koppeling

n.v.t. — geen externe dienst.

## Kopieer de vorm van

n.v.t. — wijziging van bestaande hooks; geen nieuw bouwpatroon.

## Ontwerp

1. **Kale glob.** De regel blijft gelijk (spec rolhek-vooraf AC-2). Alleen de tekst groeit met de route: zet een
   patroon dat tekst is tussen enkele aanhalingstekens, beperk het met een extensie (`dir/*.ts`), of gebruik de Glob- of
   Grep-tool (zonder die tools: `git ls-files '<glob>'`).
2. **Reviewer en feiten.** `node P …` telt als `node scripts/kit/feiten.mjs …` als `P` letterlijk is (geen expansie,
   glob of `~`) en precies gelijk is aan `<root>/scripts/kit/feiten.mjs`, met `<root>` de repo-root of een root uit
   `git worktree list` (de bestaande `werkmappen`-feiten, `rails/hooks/lib/rolhek.mjs:1198`). Geen normalisatie: `..` of
   `//` in het pad telt niet. Elk ander pad dat op `scripts/kit/feiten.mjs` eindigt, krijgt een eigen weigering met de
   route (relatief pad vanuit de werkmaproot, of het absolute pad naar een werkmap). Het absolute pad draait dezelfde
   code als de relatieve vorm vanuit die werkmap; de relatieve vorm zelf blijft zoals hij is (randgevallen).
3. **Kitscriptnaam als pad.** De regel uit spec rolhek-lezen AC-17 blijft ongewijzigd (eigenaarbesluit, OV-1): de naam
   `pr-merge`, `pr-resolve` of `pr-log` in een commando telt als starten, behalve bij lezers en `git add`/`commit`/….
   Noemt het commando de bestandsnaam (ook via een glob, `globRaakt`, `rails/hooks/lib/rolhek.mjs:276`) en niet het
   scriptwoord (`pr:merge`), en is een programma in het commando `vitest`, `eslint`, `prettier` of `tsc` (kaal of na
   `pnpm exec`), dan krijgt de weigering er de route bij: test of lint de map (`pnpm exec vitest run test/scripts`,
   `pnpm exec eslint scripts/kit`), of lees met de Read-, Grep- of Glob-tool. Bij elk ander programma (`node
   scripts/kit/pr-log.mjs 12`) en bij het scriptwoord (`pnpm pr:log 12 --x`) blijft de bestaande tekst: daar is de exacte
   vorm `pnpm pr:<naam> <nummer>` (hoofdsessie) de route.
4. **Tester-stop.** Eigen betekent: een bestand dat de tester mag schrijven, dus onder `testpaden` uit
   `.claude/gates.json` (`rails/hooks/lib/rolhek.mjs:698`). De hook leest `testpaden` uit het anker, zoals het rolhek
   (`rolhekContext`). Lukt dat niet, dan blokkeert elke rode tsc of eslint, zoals nu (dicht).
   - ESLint draait apart op de gewijzigde lintbare bestanden onder `testpaden` en op de overige gewijzigde. Rood op de
     eigen blokkeert; rood op de overige is een melding.
   - `tsc -b` draait één keer. Een diagnostiek (`pad(r,k): error TS…` of `pad:r:k - error TS…`) telt als eigen als het pad
     onder `testpaden` valt, gewijzigd of niet (de tester mag het repareren, ook als zijn helper het brak). Eigen
     diagnostiek blokkeert. Elke regel met `error TS` zonder herkenbaar pad blokkeert ook, en een rode tsc zonder één
     `error TS`-regel ook (dicht: niet te bewijzen dat het buiten de rol ligt).
   - De hook leest `stop_hook_active` niet: eigen fouten blokkeren altijd (R-PRINC-09).
   - Alleen fouten buiten de rol: geen blokkade. De hook geeft `systemMessage` met
     `Tester: buiten je rol (niet blokkerend; meld dit aan de hoofdsessie): …` en de bestanden.
5. **Commentaren.** `rails/hooks/lib/root.mjs` zegt niet meer dat de gates.json van de branch geldt: in een hook komt
   de configuratie uit het anker (`rails/hooks/lib/rolhek-context.mjs:42`, ADR 0045). `rails/hooks/werkstraat.mjs` zegt
   dat post-edit met exit 2 meldt (zichtbaar voor Claude, de bewerking blijft).

## Hergebruik en UX

- Bestaande helpers: `werkmappen`-feiten en `werkmapRoot` (rolhek), `globMatch` (`rails/hooks/lib/padtabel.mjs:66`),
  `block` en `lastLines` (werkstraat).
- Teksten letterlijk:
  - glob: `` `<woord>` kan naar gh wijzen (glob, brace-expansie of POSIX-klasse); verboden, voor elke rol. Route: zet een
    patroon dat tekst is tussen enkele aanhalingstekens ('dir/*'), beperk het met een extensie (dir/*.ts), of gebruik de
    Glob- of Grep-tool; zonder die tools: git ls-files '<glob>' `` (spec rolhek-weigerroute/AC-1);
  - feiten: `reviewer: feiten.mjs alleen als node scripts/kit/feiten.mjs … vanuit de werkmaproot, of met het absolute pad
    naar een werkmap uit git worktree list (<root>/scripts/kit/feiten.mjs) (spec rolhek-weigerroute/AC-2)`;
  - kitscript: `Noemt het commando de bestandsnaam als pad (een test, lint of formattering), dan telt dat als starten (spec
    rolhek-lezen/AC-17). Route: test of lint de map (pnpm exec vitest run test/scripts, pnpm exec eslint scripts/kit), of
    lees met de Read-, Grep- of Glob-tool (spec rolhek-weigerroute/AC-3)`;
  - tester: `Tester: lint en typecheck moeten groen zijn in je eigen testbestanden.` en `Tester: buiten je rol (niet
    blokkerend; meld dit aan de hoofdsessie): <bestanden>`.

## Acceptatiecriteria

- **rolhek-weigerroute/AC-1** — Gegeven elke rol, wanneer een commando een kale glob heeft die naar gh kan wijzen (`ls
  docs/*`, `rm -r dist/*`, `cat g?`), dan blijft het een weigering en noemt de reden de aanhalingstekens, de extensie en de
  Glob- of Grep-tool; `ls docs/*.md` en `git ls-files 'docs/*'` blijven door. Toets:
  `test/hooks/rolhek-weigerroute.test.ts`
- **rolhek-weigerroute/AC-2** — Gegeven de reviewer, wanneer hij `node /repo/scripts/kit/feiten.mjs hoofdstuk 8` draait
  (root `/repo`) of het absolute pad naar een werkmap uit `git worktree list`, dan mag het; `node /tmp/scripts/kit/
  feiten.mjs`, `node /repo/../repo/scripts/kit/feiten.mjs`, `node $HOME/scripts/kit/feiten.mjs` en het absolute pad met
  een onbekende optie blijven geweigerd, en een weigering voor een pad dat op `scripts/kit/feiten.mjs` eindigt noemt de
  relatieve vorm. Toets: `test/hooks/rolhek-weigerroute.test.ts`
- **rolhek-weigerroute/AC-3** — Gegeven elke rol, wanneer een test-, lint- of formatteertool een kitscript alleen als
  bestandsnaam of glob noemt (`pnpm exec vitest run test/scripts/pr-merge.test.ts`, `pnpm exec eslint
  scripts/kit/pr-resolve.mjs`, `pnpm exec vitest run test/scripts/pr-*`), dan blijft het een weigering (de regel van
  rolhek-lezen/AC-17 blijft) en noemt de reden de map als route; `node scripts/kit/pr-log.mjs 12` blijft geweigerd
  zonder de maproute, met de bestaande tekst; `pnpm exec vitest run test/scripts` en `pnpm exec eslint scripts/kit`
  worden niet om de naam geweigerd. Toets: `test/hooks/rolhek-weigerroute.test.ts`
- **rolhek-weigerroute/AC-4** — Elke weigering uit AC-1 tot en met AC-3 bevat een route: een tabel met per rij het
  commando, de rol en het verplichte routefragment, en de test faalt als het fragment ontbreekt. Toets:
  `test/hooks/rolhek-weigerroute.test.ts`
- **rolhek-weigerroute/AC-5** — Gegeven de tester met `testpaden` uit `.claude/gates.json`, wanneer tsc alleen een fout
  meldt in `src/a.ts` (voorbeeld) (niet in een eigen testbestand) en eslint alleen op een gewijzigd bestand buiten de testpaden faalt,
  dan blokkeert de stop niet, en de `systemMessage` noemt "buiten je rol" en het bestand. Toets:
  `test/hooks/werkstraat-tester-rol.test.ts`
- **rolhek-weigerroute/AC-6** — Gegeven de tester, wanneer tsc een fout meldt in een bestand onder `testpaden` (gewijzigd
  of niet) of eslint in een gewijzigd testbestand, dan blokkeert de stop met de tekst `in je eigen testbestanden` en
  dat bestand in de reden, ook met `stop_hook_active: true`; een `error TS`-regel zonder pad naast fouten buiten de rol
  blokkeert ook, net als een rode tsc zonder `error TS`-regel. Toets: `test/hooks/werkstraat-tester-rol.test.ts`
- **rolhek-weigerroute/AC-7** — Gegeven de tester zonder leesbare `testpaden` (anker onleesbaar), wanneer tsc alleen een
  fout meldt in `src/a.ts` (voorbeeld), dan blokkeert de stop, zoals vóór deze spec. Toets: `test/hooks/werkstraat-tester-rol.test.ts`

## Randgevallen

| Situatie | Gedrag |
|---|---|
| `testpaden` niet leesbaar uit het anker | elke rode tsc of eslint blokkeert (oud gedrag, AC-7) |
| tsc-diagnostiek met absoluut pad | eerst relatief gemaakt tegen de root, dan tegen `testpaden` getoetst |
| tsc-fout in een ongewijzigd testbestand | eigen: blokkeert (de tester mag het repareren) |
| geen gewijzigde lintbare bestanden | geen eslint-run |
| feiten met `cd` ervoor (cwd onbekend) | relatieve vorm zoals nu: de cwd telt daar niet (bestaand, `rails/hooks/lib/rolhek.mjs:1511`); het absolute pad hangt niet van de cwd af |

## Raakt ook

- Bestaande tests met letterlijke weigerteksten (`test/hooks/rolhek-logscript.test.ts:120`, `toStrictEqual`) blijven
  groen: de route komt alleen bij een vermelding als bestandsnaam.
- `docs/framework.md` R-ROL-11: `pnpm exec vitest run test/scripts/pr-merge.test.ts` komt bij de geaccepteerde valse
  positieven.
- Geen migratie, route, permissie of `test/security/resources.ts`.

## Buiten scope

- De proza in `CLAUDE.md` over globs en de ad-hoc reviewer (WP9a).
- `.claude/hooks/*` en `.claude/settings.json`: de sandbox kan ze niet schrijven. De PR-beschrijving geeft de exacte
  tekst voor de dode push-allowregels en de stub `effect.mjs` (WP17); de eigenaar past ze toe.
- `reviewerStop` en het dichte pad van `.claude/hooks/laden.mjs` (bevinding `tester-stop-lus`, tegenlezing).

## Testplan

- Nieuwe tests: `test/hooks/rolhek-weigerroute.test.ts`, `test/hooks/werkstraat-tester-rol.test.ts`, eerst rood op de
  huidige code (R-PRINC-04).
- `pnpm gate:fast`; de commentaren in stap 5 hebben geen test.

## Open vragen

- **OV-1 ✅ besloten** — De kitscriptregel (rolhek-lezen/AC-17) blijft ongewijzigd: vitest, eslint en prettier vrijgeven
  is een uitkleding die R-ROL-10 verbiedt. De weigering wijst de route (AC-3). De eigenaar: stabiliteit eerst, keuze aan
  de hoofdsessie (1 december 2026).
- **OV-2 ✅ besloten** — De tester meldt fouten buiten zijn rol als `systemMessage`, niet blokkerend. Blokkeren met een
  maximum aantal pogingen zou `stop_hook_active` of een teller als ontsnapping gebruiken. De hoofdsessie typecheckt het
  hele project bij haar volgende Stop (hoofdsessie, binnen het mandaat van OV-1, 1 december 2026).
