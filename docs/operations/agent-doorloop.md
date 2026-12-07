# Agentdoorloop met bewijs

De eigenaar beslist inhoudelijk met zijn merge ([ADR 0046](../template/adr/0046-werkstraat-en-beslisroute.md)). De agent schrijft de bedoelde status in
het voorstel, bouwt en verzamelt bewijs; `gebouwd` volgt uit de AC-dekking op `main` ([ADR 0104](../template/adr/0104-gebouwd-uit-ac-dekking.md)).

## Lokale belasting

De geheugengrens staat in `scripts/kit/geheugen.mjs`: weinig geheugen is minder dan 6 GiB beschikbaar; op macOS, waar
libuv alleen vrije pagina's telt, een host met hooguit 8 GiB RAM. Ook een CPU-last (loadavg over 1 minuut) van minstens
het aantal cores geldt als beperkt, en bij krap geheugen én zo'n last draait Vitest met één worker (leerpunt #1000). De
meting gebeurt één keer bij de start en loopt achter: last die pas daarna ontstaat, verandert de planning niet, dus een
time-out onder last blijft mogelijk. `GATE_WEINIG_GEHEUGEN=1` of `0` (of `GATE_LOW_MEMORY`; beide gezet is een fout) beslist voor de host. `pnpm gate:fast` meldt het onder de grens: lint en tests wachten dan op elkaar,
terwijl de overige snelle gates hun bestaande baan houden, en Vitest draait met hooguit twee workers in plaats van vier
(`vitestWorkers`, leerpunt #866). Alle controles draaien precies eenmaal, ook na rood.
Aanleiding: op de gedeelde 8-GiB-host liep een ESLint-proces van 1,8 GiB naast de tests; de swap was vol en de gate
duurde 486 s met time-outs. Dit is een lokale waarneming, geen vaste looptijd. De CLI-regressies in
`test/rails/gate-fast-memory.test.ts` bewaken beide planningen en het behoud van alle gates en exitcodes.

`pnpm lint` geeft ESLint een heap van 4096 MB (`package.json:29`): op 19 november 2026 piekte het op 2379 MB en brak het
op de standaardlimiet van 2144 MB af. Op een host met 8 GiB kan ESLint dus groter worden dan vroeger; de planning bij
weinig geheugen blijft nodig. De ESLint-aanroepen op losse bestanden hebben die heap niet: de pre-commit-hook
(`lefthook.yml:11`) en de PostToolUse-, Stop- en tester-hook (`postEdit`, `stop` en `subagentStop` in `rails/hooks/lib/werkstraat.mjs`). Hun
geheugengebruik bij veel bestanden is niet gemeten.

Dezelfde geheugengrens begrenst Playwright: één worker onder de grens, anders de helft van de CPU's (minstens één,
hooguit vier). Op CI stijgt het aantal workers daardoor nooit, maar het kan dalen: een runner met 4 vCPU gaat van vier
naar twee workers. Dat is bedoeld (elke worker draait een eigen Chromium naast API en Vite). Alle e2e-tests, CSP, axe en time-outs blijven behouden. Aanleiding: de lokale run met acht workers op de gedeelde
8-GiB-host eindigde na 10,3 minuten met 67 time-outs/fouten en zeven geslaagde tests; de gewone pre-commitcontrole duurde
tegelijk 422 s. De nieuwe planning is op de echte configuratie getest; uitvoering in de runner vraagt CI-bewijs, omdat
`playwright.config.ts` hostcode is (ADR 0044). Een nieuwe planning maakt de oude rode run niet groen.

Vraag bij `node scripts/kit/feiten.mjs` alleen de secties die de taak nodig heeft. De UI-catalogus en TypeScript-compiler
worden pas geladen bij `componenten` of bij een aanroep zonder secties; tekst- en JSON-uitvoer blijven gelijk. De secties staan
in `scripts/kit/feiten-secties.mjs`; `specs`, `adr` en `fase` zijn pure functies over een lezer, zodat `pnpm leespad` ze ook
op de basis kan meten.

Lokale vergelijking op 25 oktober 2026 (Node 26.11.1, vijf losse processen per versie, `gates --json`): mediaan 426 ms
vóór en 32 ms na uitgesteld laden. Dit is een momentopname. `test/scripts/feiten-lazy.test.ts` bewaakt de vermeden import;
de bestaande feiten- en toolchaintests bewaken de uitvoer en foutafhandeling.

De Stop-feedback (ook SubagentStop van de developer) kijkt naar de werkmap plus wat de branch sinds `origin/main` heeft
gecommit (`changedFiles` in `rails/hooks/lib/werkstraat.mjs`); een schone werkmap met rode gecommitte code geeft dus nog feedback.
Elke rode controle krijgt een eigen deel van de 40 regels (`feedback` in `rails/hooks/lib/werkstraat.mjs`).

## SessionStart-context

De hook geeft alleen wat een sessie direct nodig heeft: branch, achterstand op main, PR-status, gewijzigde bestanden, een
mislukte e2e-uitslag en de stack-melding (`stack uit: <diensten>` als alleen "niet bereikbaar"-fouten voorkomen; andere
doctor-fouten staan er volledig). De specslijst, een geslaagde of ontbrekende e2e-uitslag en de ✓-regels van de doctor staan
er niet meer in: vraag `node scripts/kit/feiten.mjs gates specs fase` en `scripts/doctor.sh` zelf (sessionstart-slank AC-1 t/m AC-5).

## Metingen lezen

Gebruik `pnpm meting --help` voor de teldefinities en `--sessie <id>` of `--branch <naam>` voor een vaste selectie.
De meethook is voor Claude Code; in andere runtimes ontstaan hiermee niet vanzelf meetgegevens. De meetbestanden
staan buiten git-tracking in `<git common dir>/agent-meting/`, ook bij worktrees; `METING_DIR` (of `METRICS_DIR`) kiest een andere map.

`prompts` telt ontvangen `PermissionRequest`-events (permissievragen; zo heten ze in de tekstuitvoer), geen opdrachten of
berichten van de eigenaar.
`UserPromptSubmit` telt voor `eigenaarberichten`, waarbij het eerste bericht van de sessie de opdracht is en niet meetelt.
`promptsPerModus` verdeelt alleen die permissievragen naar hun meegeleverde `permission_mode`; ontbreekt die, dan is de
modus `onbekend`. Nul prompts en een lege modusverdeling bewijzen geen permissiemodus en ook niet dat er geen
eigenaarberichten waren. Een classifierbeslissing in auto mode is geen bewijs van een klik van de eigenaar.

Kerncijfers per PR: `pnpm meting --pr-tabel --branch <naam>` geeft een markdowntabel voor de PR-beschrijving (doorlooptijd,
reviewrondes, CI-rood, weigeringen als bovengrens, weigeringen en subagents per rol); `pnpm leespad [--ref <ref>]
[--basis <ref>]` telt de bytes van het verplichte leespad per scenario (meting-kerncijfers/AC-1 t/m AC-4), van
`docs/framework.md` alleen de tekst vóór de eerste kop plus §8 met 8a, 8b (`node scripts/kit/feiten.mjs hoofdstuk 8`), met
streefdoel en waarschuwingsdrempel per scenario, de "let op"-meldingen vanaf 85 % van de grens van `AGENTS.md` en `CLAUDE.md`,
en de metingen van hoofdstukken, regelboek, specs, ADR's, rules, skills en operations-docs tegenover hun streefwaarde (ADR 0065;
nooit rood). `pnpm meting --trend` vergelijkt CI-rood en reviewrondes over de laatste tien gemergde PR's met
de tien daarvoor (`scripts/kit/meting-trend.mjs`; leesbudget/AC-7).

Controles in schaduw (R-PRIN-13, ADR 0106): `pnpm meting --schaduw [--branch <naam>] [--json]` geeft per regel van
`.kit/schaduw.json` de treffers (meetregels `Schaduw`, `schaduwRegel` in `rails/hooks/lib/meting.mjs`), sleutels, sessies en
de einddatum (`scripts/kit/meting-schaduw.mjs`); de andere tellingen negeren die regels. `pnpm ratchet` meldt treffers van
een uitvoerder als `schaduw: <naam>: <treffer>` en drie dagen vóór `eind` `schaduw-termijn: <naam> loopt af op …`; na `eind`
(commitdatum van HEAD) is `schaduw-termijn` strikt rood tot het besluit gemerged is (`scripts/kit/schaduw.mjs`).

Wanneer een meting "let op" zegt (ADR 0070, spec `meting-stuurt`):

- **Tegenover de basis.** `pnpm leespad` meet ook de basis, standaard `git merge-base origin/main HEAD`
  (`scripts/kit/leespad.mjs:basisVan`), met de huidige code op de bestanden van de basis (`git show`). Een scenario krijgt
  "let op" bij minstens 1 KB groei, een eenheid (spec, ADR, hoofdstuk, rule, skill) als hij nieuw boven zijn streefwaarde
  komt of erboven 1 KB (5 regels) groeit (`eenheidMeldingen`). Verder staat er "gelijk aan de basis" of "was M".
- **Echte stap in de trend.** "let op: <maat> steeg" alleen bij minstens 0,5 en 25 % hoger (`meting-trend.mjs:echteStap`).
- **Afgeleide feiten-aanroepen.** Per scenario telt de uitvoer van de `feiten.mjs`-aanroepen die de scenariobestanden
  voorschrijven: injecties en de stap "Start with the facts" (`scripts/kit/leespad-feiten.mjs`); bij `nieuwe-feature` ook de
  padregels `api.md`, `web.md` en `database.md` (`PADREGELS`). Een nieuwe aanroep in een agentbestand telt dus vanzelf.
- **Plafonds in `feiten.mjs`.** `specs` toont open specs, `adr` de voorgestelde en de tien nieuwste geaccepteerde, `fase` alles
  onder "Now" en vijf onder "Next", elk met een telregel (`scripts/kit/feiten-tekst.mjs`); `--alle` toont alles.
- **Op de PR.** `ratchet` en `leespad` schrijven naar de samenvatting van de CI-job (`scripts/kit/samenvatting.mjs`); de
  skill `opleveren` zet de "let op"-regels in de PR-beschrijving.
- **Herijken.** Sluit een PR een fase, dan eist `check:roadmap` onder `### Fase <n>` in `docs/roadmap-archief.md` een regel
  `Herijking fase <n>: <datum>, leespad <n> KB, trend <uitslag>` (`scripts/kit/roadmap-herijking.mjs`, R-DOC-08).

`weigeringen` is een bovengrens: een ontvangen `PermissionDenied` telt, evenals een `PreToolUse` met ID waarvoor nog
geen `PostToolUse` of `PostToolUseFailure` met hetzelfde ID geregistreerd is. Beide voor dezelfde ID tellen samen één
keer. Een lopende, afgebroken of niet volledig geregistreerde aanroep kan daardoor als weigering meetellen. Tijdens een
meetopdracht kan bijvoorbeeld de nog lopende `pnpm meting` meetellen; na de geregistreerde afronding daalt de teller.
Een `PreToolUse` van de tool `Agent` of `Task` zonder `PostToolUse` (een subagent die nog loopt) telt niet; een geweigerde
subagent-aanroep telt daardoor alleen via een `PermissionDenied`, dus voor subagents is dit geen bovengrens.
Vergelijk daarom dezelfde sessie en branch op hetzelfde afgeronde meetmoment en bewaar de momentopname met tijdstip;
vergelijkingen tijdens en na een aanroep zijn geen gelijke waarnemingen.

Per rol (spec `agents-leveren`, PR-1): `weigeringenPerRol` verdeelt dezelfde weigeringen naar de rol (`a`) van het
geweigerde event; een oude meetregel zonder `a` telt als `onbekend`. `subagentsPerRol` telt per subagenttype de afgeronde
runs (`PostToolUse` of `PostToolUseFailure` van `Agent` of `Task`) en hun toolcalls: de som van `tc`, dat de meethook
alleen uit `totalToolUseCount` van de `tool_response` haalt (`rails/hooks/lib/meting.mjs:112`). Een run zonder `tc` (op
de achtergrond, een fout) telt als `zonderTelling`, niet als nul (`scripts/kit/meting.mjs:198`). Beide staan in de
tekstuitvoer (alleen als er iets te tellen is), in `--json` per sessie en per branch en als rijen in `--pr-tabel`
(`scripts/kit/meting.mjs:461`). Tokens per rol ontbreken nog: `totalTokens` telt alleen de laatste aanvraag van een
subagent en wordt niet opgeslagen; die meting volgt in een eigen besluit-PR (OV-2).

Alleen ontvangen en opgeslagen events tellen. Een `Read`, `Edit` of `Write` die een deny-regel weigert (zoals `Read(.env.*)`), levert
in Claude Code geen enkel hook-event op (nagegaan met 2.1.312 voor Read, Edit en Write) en telt dus nooit mee; een Bash-deny zoals `docker ps` wel.
De deny-regel voor `.env.*` bewijs je daarom met de melding in de sessie (`docs/nieuwe-app.md`, Fase 9.2), niet met deze telling. De hook is fail-open:
ontbrekende registraties bewijzen geen nul. De telling en regressieproeven staan in `scripts/kit/meting.mjs` en
`test/rails/meting-eventketen.test.ts`. `--json` gebruikt dezelfde teldefinities als de tekstuitvoer.

## Nieuw werk beginnen

Elk nieuw ticket, elke feature en elke fix begint op een eigen branch vanaf een vers opgehaalde main, in één commando:

```sh
git fetch origin main && git switch --no-track -c <naam> origin/main
```

Dit is de enige vorm met `&&` die het rolhek eist; elders geldt één commando per aanroep (CLAUDE.md). **In de cloud**
(`CLAUDE_CODE_REMOTE=true`) werk je standaard op de branch die het platform opgaf (`claude/<naam>`, `docs/ENVIRONMENT.md`)
en zet je die na een merge vooruit met de receptrij "Nieuw werk na een merge op dezelfde branch". Een eigen branch per
onderwerp alleen met toestemming van de eigenaar (afspraak; de opgegeven branch is die waarvan de PR komt); die branch
begint met de vorm hierboven. Elke wissel naar een andere branch volgt
"Branchwissels in een sandbox": de sandbox kan `.claude/skills/` niet schrijven. Opruimen in de cloud: skill
`opleveren`, Cleanup.

**Agentsessie in Claude Code: hoofdcheckout of worktree (#553).** Git werkt weer in de hoofdcheckout: `./.git/commondir`
staat niet meer in `denyWrite` (ADR 0083 punt 1; `.claude/settings.json`, `sandbox.filesystem.denyWrite`). De startvorm
hierboven is in elke werkmap gelijk. `--no-track` is nodig: Claude Code koppelt `.git/config` in de hoofdcheckout
alleen-lezen; zonder die optie schrijft git de upstream in `.git/config` en breekt het af met exit 1 nadat het de bestanden
al heeft bijgewerkt, maar vóór HEAD verplaatst (gemeten in de worktree, voor de hoofdcheckout afgeleid uit hetzelfde
mechanisme). Gebeurde dat, gebruik dan geen `reset --hard`: zet de gestagede paden expliciet terug met
`git checkout HEAD -- <paden>` en verwijder de half gemaakte branch met `git branch -D <naam>`. Het rolhek telt `--no-track`
als gewone optie bij de verse-main-vorm (`test/hooks/rolhek-verse-main.test.ts`, "de vorm met --no-track"); de
SessionStart-melding noemt dezelfde vorm (`sessionStart` in `rails/hooks/lib/werkstraat.mjs`).

Een geplant `.git/commondir` (een hoofdcheckout heeft dat bestand nooit; git zou er config en hooks van elders door volgen)
zet de stub-lader weg als `.git/commondir.geplant-<tijd>` en blokkeert waar het event dat kent, zonder git-aanroep
(`geplantCommondir` in `.claude/hooks/laden.mjs`; `test/hooks/laden-commondir.test.ts`). Lukt het hernoemen niet, dan noemt
de melding hoe de eigenaar het bestand buiten Claude Code weghaalt. Het restrisico staat in ADR 0083 punt 1.

**Worktree, voor wie parallel werkt (keuze, geen voorschrift).** De Claude Code-tool `EnterWorktree` (naam `<map>` = de
branchnaam met `-` in plaats van `/`) maakt buiten de sandbox een worktree onder `.claude/worktrees/<map>` (genegeerd door
git) en zet de sessie erin. Hij haalt niet zelf op (gemeten: `origin/main` liep achter) en maakt een branch
`worktree-<map>`; daarna, in de worktree, de startvorm hierboven en `node scripts/kit/worktree-install.mjs` (een nieuwe
worktree heeft geen `node_modules`; zonder toolchain falen `feiten.mjs`, lint en de git-hooks; installeren duurde 12
seconden). Dat script installeert via `scripts/kit/pnpm-installeer.mjs` (modus `werkmap`, het ene installatiepad, spec
`pnpm-sandbox-installatie`) frozen met `--package-import-method=copy` en store, cache, state en
`XDG_RUNTIME_DIR` (store-vergrendeling van pnpm 12) onder `os.tmpdir()` (een bestaande, ook lege of halve `node_modules`-map wordt afgemaakt), draait vanuit de worktree-root en weigert in de
hoofdcheckout, bij een symlink als `node_modules` en als een van `package.json`, `pnpm-lock.yaml`,
`pnpm-workspace.yaml`, `.npmrc`, `.pnpmfile.cjs` of `.pnpmfile.mjs` afwijkt van HEAD (gewijzigd, verwijderd of
untracked; vergeleken op inhoud met HEAD, ook bij `--assume-unchanged` of `--skip-worktree`; commit eerst of vraag de
eigenaar; ADR 0085, spec `claude-sandbox-werkstraat` AC-10). Die weigering is geen beveiligingsgrens: CI en de
eigenaarmerge zijn de grens. Open aandachtspunt buiten de cloud (niet gemeten): hoort een bestaande `node_modules` bij een
andere store (andere `TMPDIR` bij een eerdere run, of eerder een handmatige `pnpm install`), dan kan pnpm zonder TTY
afbreken met een fout over het verwijderen van de modules-map (`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`); vraag dan de
eigenaar, wis `node_modules` niet zelf en voeg geen pnpm-vlag toe. De melding van `feiten.mjs` noemt het zelf (AC-12). In
een cloudsessie werkt het script ook in de hoofdcheckout en geeft het zelf `--config.confirm-modules-purge=false` mee:
loopt `node_modules` daar achter op de lockfile, draai het script zelf in plaats van de eigenaar te vragen, want die heeft
in de cloud geen terminal (spec cloud-werkmap-herstel). Tijdens een lopende merge (`MERGE_HEAD`) telt daar ook de versie
uit `MERGE_HEAD`: zo kan de agent na het binnenhalen van een nieuwe lockfile eerst installeren en dan de merge committen
(AC-9). Na een merge bijwerken op de vaste cloudbranch: zie de
receptenkaart (`git merge --ff-only origin/main`). Om dezelfde reden als bij `--no-track` geeft
`git branch -D` daar de melding `could not lock config file`; de branch is wel verwijderd (`-m` is niet gemeten).

Vóór de eerste commit in een nieuwe worktree vertrouwt de eigenaar de `mise.toml` van die worktree (leerpunt #682). Zonder
die stap faalt de pre-commit-job `secrets` op `mise exec` (`mise.toml` niet vertrouwd); de agent kan het niet zelf, want
mise schrijft zijn trust-symlink onder `~/.local/state`, en dat is in de sandbox alleen-lezen. Een kale `mise trust` helpt
niet (in een gewone terminal in de worktree gemeten: `No untrusted config files found`, geen symlink); noem het pad. De
eigenaar draait in een eigen terminal, in de root van de hoofdcheckout (verwachte uitkomst: een regel dat het bestand
vertrouwd is):

```sh
~/.local/bin/mise trust "$PWD/.claude/worktrees/<map>/mise.toml"
```

In de worktree zijn `.claude/settings.json`, `.claude/hooks` en `.claude/skills` alleen-lezen door Claude Code zelf, maar de
gedeelde `.git` van de hoofdcheckout is daar schrijfbaar (ADR 0083, Context; eigen leerpunt volgt). De overlays in de root
van de worktree (`.bashrc`, `.mcp.json`, `.claude/commands` …) tellen als untracked. Verwijder, herstel of verberg ze niet
en stage paden expliciet, nooit `git add -A` of `git commit -a`. Een getrackt bestand mag niet onder een leesweigering van
de sandbox vallen (`*secret*`, `.env*` behalve `.env.example`): de sandbox verbergt het dan, `git status` toont het als gewijzigd en
`git merge origin/main` faalt op `fatal: stash failed`. Daarom heet de test van `secret()`
`src/core/api/env-credentials.test.ts` (leerpunt #567); of de merge in een worktree nu slaagt, is nog niet gemeten.

Na de merge vraagt de eigenaar de sessie `ExitWorktree` aan te roepen, of ruimt de worktree zelf op in een eigen terminal
in de hoofdcheckout (niet gemeten: of `remove` zonder `--force` slaagt):

```sh
git worktree remove .claude/worktrees/<map>
git branch -D <naam> worktree-<map>
```

Het rolhek weigert voor elke rol een nieuwe branch in een andere vorm (`rails/hooks/lib/verse-main.mjs`): zonder fetch
ervoor, met `;` of `||` ertussen, of vanaf een andere basis dan `origin/main` (lokale `main`, de vorige featurebranch,
HEAD). Het rolhek gebruikt geen netwerk; door de `&&` ontstaat er geen branch als de fetch faalt. De SessionStart-melding
over de achterstand op `origin/main` blijft daarnaast staan. Een branch op een andere basis maakt de eigenaar zelf. Bekende grenzen
(vangnet, geen harde grens): omhulsels met opties (`env -i`, `nice -n 1`) en `setsid`, `stdbuf` of `flock` peelt het
rolhek niet af (`timeout` wel); een `git -C <map>` die tussen fetch en branch verschilt, vergelijkt het niet; en
`git stash branch`, `git checkout -t origin/<x>` en `git update-ref refs/heads/<x>` ziet deze regel niet.
`git worktree add <pad>` zonder `--detach` telt altijd als nieuwe branch vanaf HEAD; voor een bestaande branch noem je hem:
`git worktree add <pad> <branch>`.

Pre-push waarschuwt (blokkeert niet) als de branch achterloopt op `origin/main`; haal main dan binnen met
`git merge origin/main` (`scripts/kit/main-achterstand.mjs`); in een agentworktree faalt die merge, zie hierboven. In de cloud
met `--no-commit` en dan `git commit -F <bestand>`, zie de [receptenkaart](recepten.md). Een commitkop volgt conventional commits
(`fix(hooks): …`); de commit-msg-hook weigert een andere vorm (`scripts/kit/commit-msg.mjs`). Bij de start van een sessie op een
featurebranch staat de open PR met checks en reviewstatus in de context, zodat een hervatte sessie rode checks en
reviewcommentaar direct ziet. Lokaal geeft Claude Code een melding als het op de eigenaar wacht (WSL2: Windows-melding;
uit met `KIT_MELDING=uit`) en toont de statusregel branch, achterstand, gewijzigde bestanden en de stack.

## Besluit en taakscope voorbereiden

`docs/roadmap-archief.md` bevat historisch bouwbewijs en is net als de actieve roadmap een gate-pad.
CODEOWNERS is gegenereerd uit de besluitkolom van de padtabel in
`.claude/gates.json` (`node scripts/kit/codeowners.mjs --schrijf`): elk pad met een ander besluit dan `agent` heeft de eigenaar.
Het is een leesbare lijst, geen grens: de ruleset eist geen review van een code-eigenaar meer (ADR 0093 punt 2 en 7).

ADR-nummers zijn uniek per map (`docs/adr/` van de app, `docs/template/adr/` van de template; ADR 0089 punt 6). Verwijderde nummers blijven gereserveerd via
de Git-geschiedenis van de vertrouwde basis (afspraak: geen check leest die geschiedenis nog, ADR 0089 punt 5). Heeft main een nummer inmiddels gebruikt, werk de branch dan eerst bij.
Een dubbel nummer binnen een map wordt geweigerd.
Een link naar een ADR of spec wijst naar het letterlijke pad; een archief waarnaar een link kan terugvallen bestaat niet meer.
Een vervangingsverwijzing eindigt bij een bestaand ADR, zonder zelfverwijzing of cyclus. Een besluit-PR bevat
geen `.claude/decisions.json` (ADR 0063).

De ADR-sectie van `feiten.mjs` gebruikt dezelfde nummerherkenning en reserveert per map de nummers uit de bekende
Git-geschiedenis van HEAD en origin/main, de tip van elke `refs/remotes/origin/*` (een open PR) en de ADR-mappen van elke
werkmap uit `git worktree list`, archief en niet-gecommitte bestanden inbegrepen (`gereserveerdeAdrNummers` in
`scripts/kit/feiten-secties.mjs`). Die nummerreservering voegt geen fictieve documenten toe aan de lijst. Ze werkt lokaal,
zonder netwerk: draai eerst `git fetch --prune origin` (alle branches; `--prune` geeft het nummer van een gesloten PR
vrij); een niet-gepushte sessie op een andere machine blijft onzichtbaar. Onleesbare geschiedenis is een fout; haal bij een verse of onvolledige checkout de geschiedenis eerst op.

De app-initialisatie heeft naast geïsoleerde fixtures ook een compatibiliteitsproef met de echte templatebestanden
(`test/scripts/app-init-template.test.ts`). Na initialisatie vindt die proef de oorspronkelijke invoer in de gekoppelde
Git-geschiedenis. CI haalt hiervoor de volledige geschiedenis op; er wordt niets teruggeschreven naar de eigen checkout.
`pnpm check:new-resource` (verplichte CI-check) draait in één tijdelijke kopie eerst `app:init`, dan `new:resource` en daarna de snelle suite, zodat een test die alleen in de template slaagt de template-CI rood maakt (leerpunt #334, ADR 0073). In CI draait die check, net als `gate:fast` en `ui:check`, in delen naast elkaar; de samenvattende job houdt de verplichte naam en is rood als één deel niet slaagt. Lees bij rood het deel met de fout (`gate:fast (test-1)` enz.) en speel het na met `--deel` (ADR 0076).

Vergelijk bij afwijkende resultaten de Bash-versie in de uitvoer van `test/hooks/shell-glob-klasse-bash.test.ts`. Faalt deze
test in CI, kijk dan in het log van het betreffende testdeel (`gate:fast (test-1)` of `gate:fast (test-2)`) op Ubuntu 24.04.
Hetzelfde patroon kan per Bash-versie op andere namen passen (#626).

Begin met de taakrelevante secties van `node scripts/kit/feiten.mjs`, bijvoorbeeld `gates specs fase`.
De hoofdsessie kiest de route: licht alleen voor beperkte fixes binnen bestaand gedrag; anders volledig — framework §8.
Spec (app: architect; template: hoofdsessie, architect op verzoek van de eigenaar of de hoofdsessie; bij risicowerk stelt de hoofdsessie hem voor aan de eigenaar) of ADR krijgt direct de bedoelde status; de eigenaar merget
(besluit) of sluit de PR (afwijzen). `gebouwd` schrijft niemand: het volgt uit de AC-dekking (ADR 0104).

### Gerichte feedback en één volledige lokale eindgate

Developer-stop gebruikt dezelfde typecheck, lint op gewijzigde code en gerelateerde unit-/DOM-tests als Stop.
Daarbij worden de volledige unit-suite en overige `gate:fast`-onderdelen niet bij iedere overdracht herhaald.
De gerichte feedback kijkt naar nog gewijzigde bestanden; voer vóór review ook toepasselijke controles op de
gecommitte branchdiff uit. Geen codewijziging betekent geen feedback, nooit een volledige groene einduitslag.

Als alleen pnpm niet start en de vereiste Node-versie en projectdependencies aantoonbaar beschikbaar zijn, draai dan
in Bash vanuit de repositoryroot de lokale TypeScript-compiler met dezelfde buildmodus als `typecheck` in `package.json`.

```sh
node node_modules/typescript/bin/tsc -b
```

De buildmodus volgt de projectreferenties en controleert zo ook `rails/`. Bij een typefout geeft de compiler een diagnose
en een exitcode ongelijk aan nul. Herstel pnpm voor de volledige pre-pushcontrole.

Pre-push start de volledige `pnpm gate:fast` via `mise exec --` (`lefthook.yml`, leerpunt #1087), zodat een pin-bump op de branch ook in de cloud de gepinde Node krijgt. In de Claude Code-sandbox kan de kooi niet starten:
de tests die haar nodig hebben slaan daar over, de pre-push-hook is groen en toont één regel `⚠ overgeslagen: …`
(ADR 0088, `docs/operations/testuitvoering.md`; vóór die wijziging weigerde de hook er elke push van een agent, leerpunt #607).
Lokaal groen met die regel is geen bewijs voor de kooi- en rolhektests; dat is alleen CI, waar overslaan rood is
(`pnpm pr:verify`). Alle CI-workflows en vereiste checks blijven
ongewijzigd op iedere PR. Toepasselijke runnerchecks blijven verplicht. Een codewijziging of ongeldige controle-invoer
vraagt nieuw bewijs; geen hergebruik van een oude groene uitslag of generieke cache.

Overdracht bevat alleen doel, toepasselijke spec/contract of verwachte uitkomst uit de opdracht/PR, gewijzigde paden,
open keuzes en echte checkuitslagen. Wie reviewt en wanneer de eigenaar dat overneemt: framework §8 (eisen aan de rollen).

Vóór elke review draait de hoofdsessie `node scripts/kit/reviewpakket.mjs` en geeft het pad van stdout mee aan de
reviewer; die leest het pakket met Read in plaats van losse `git log`/`git diff`-aanroepen. Bij een re-review:
`--sinds <laatst gereviewde sha>`, dan bevat het alleen de fixcommits. Verder `--basis <ref>` (standaard `origin/main`) en
`--spec <pad>`. Het pakket staat in `.reviewpakket/` (genegeerd); gegenereerde bestanden staan alleen in Stat; een
niet-gecommitte wijziging staat er niet in en geeft een waarschuwing (`scripts/kit/reviewpakket.mjs:1`, spec `agents-leveren` punt 1d).
Een commit na de goedkeuring die geen fix is, zoals het bijhalen van `main` of een roadmapvinkje, krijgt ook een
fixdiff-review (`--sinds <goedgekeurde sha>`) vóór `pnpm pr:merge`, met de uitzonderingen uit
`docs/operations/review-checklists.md`, "Werkwijze": daar volgt een volledige review van het geraakte deel (R-WORK-11).

Raakt de diff `db/`, `test/security/` of `e2e/`, dan geeft de hoofdsessie de reviewer de runneruitvoer of het CI-bewijs
op de head mee (`pnpm test:db` voor `db/` en `test/security/`, `pnpm ui:check` voor `e2e/`; CI-bewijs via `pnpm pr:verify`).
De reviewer zet per check `Runnerbewijs: <check> groen op <sha van HEAD>` in zijn rapport, of anders "goedgekeurd onder
voorbehoud van runnerchecks" met de checks in een codeblok: het terminalblok voor de eigenaar. De SubagentStop-hook
(alleen Claude Code, `rails/hooks/lib/werkstraat.mjs`) toetst de vorm en de sha, niet de uitslag (#683, spec ci-bewijs).
Een goedkeuring onder voorbehoud is geen goedkeuring van precies de head: dan merget de eigenaar, na het terminalblok,
nooit de hoofdsessie met `pnpm pr:merge` (spec ci-bewijs).

De gerichte feedback volgt ADR 0057. De vertrouwde
hooklader gebruikt main; een branch activeert geen nieuwe rechten. De live ruleset en strikte build-proof uit dat
ADR zijn afzonderlijk vervolgwerk en worden door deze hookwijziging niet als gebouwd of actief verklaard; de GitHub App uit
dat ADR komt er niet: de agent werkt onder het account van de eigenaar (ADR 0093 punt 1).

`test/hooks/lean-workflow.test.ts` bewaakt de gerichte feedback en het blokkeren op type-, lint- en testfouten,
en voert de echte pre-push-config in een tijdelijke repository uit met groene en rode gate-uitvoer.
De bestaande tests in `werkstraat.test.ts` en `werkstraat-script.test.ts` zijn aangepast omdat developer-stop
nu gerichte controles uitvoert; de controle op de git-root uit de payload blijft behouden.

### Routes en mini-spec (ADR 0046)

Een besluit kost één PR: de merge is het besluit. Architect of hoofdsessie zet de statusregel in het voorstel; commitvolgorde,
inhoud na de status en committer doen er niet toe (ADR 0046 punt 7). De twee routes hieronder zijn afspraak, getoetst door de
reviewer; geen check toetst ze nog (ADR 0089 punt 5 en 8). De hoofdsessie opent de PR onder het account van de eigenaar; er is geen GitHub App en geen token (ADR 0093 punt 1). Op een eigenaarpad en bij een specstatus is het besluit de samenvoeging door de eigenaar (framework R-REPO-03: een gate-pad gaat over schrijven, een eigenaarpad over mergen). Een PR met een eigenaarpad voegt de eigenaar samen met de knop op GitHub: `pnpm pr:merge` weigert met `raakt een beschermd pad (…): de eigenaar voegt samen` (de scripttekst noemt het nog zo). Een PR die de statusregel van een spec raakt (`docs/specs/**`, `docs/template/specs/**`; ook in een app) weigert het script met `wijzigt de statusregel van een spec (…): de eigenaar voegt samen`. Een PR zonder eigenaarpad en zonder statusregel merget de hoofdsessie zelf via `pnpm pr:merge` zodra de verplichte checks groen zijn (ADR 0069, ADR 0093 punt 3, skill `opleveren`). Een botbevinding die ze verwerkt, beantwoordt ze in het gesprek met `gh api -X POST repos/<repo>/pulls/<nr>/comments/<id>/replies -F body=@<bestand>`; na de push met de fix eerst `pnpm pr:resolve <nr>`, dan `pnpm pr:merge <nr>`. Het sluitscript sluit alleen een botgesprek met een antwoord na de laatste botopmerking dat GitHub als verouderd meldt; elk ander gesprek sluit de eigenaar (ADR 0098). Een eigenaarpad is in de template elk pad waarvan het besluit in de padtabel niet `agent` is; in een app een pad met `besluit-pr` of schrijven `voorReview` of hoger, een migratie, `src/core/**` en `docs/template/**` (`beschermdPad` in `scripts/kit/merge-door.mjs`; ADR 0093 punt 4); per pad toont `node scripts/kit/feiten.mjs pad <pad>` het als `merge eigenaar` of `merge hoofdsessie`. Dat is een vangnet, geen grens: GitHub houdt een samenvoeging onder het account van de eigenaar niet tegen.

**Functionele UI in de template (ADR 0056/0058):** een lichte fix volgt framework §8, zonder mini-spec.
Voor overige functionele UI gebruik je de mini-spec met aanvullend `scope: functionele-ui` in de frontmatter.
Beschrijf het gevraagde gedrag en de acceptatiecriteria en bouw in dezelfde PR; een vooraf gemergde spec is hiervoor niet
nodig. De scope omvat bestaande componenten in `src/core/web/ui`, vaste teksten in
`src/core/web/copy`, aansluitende app-UI, UI-tests en gebruiksdocs. Gewijzigde bestaande UI-tests krijgen per bestand een
reden en vervangend bewijs in de PR. Auth, API/contracten, queries, andere core, dependencies, agentinstructies, gedeelde
fixtures en testsetup blijven erbuiten; een gemengde PR volgt de strengste route. Een eigenaarpad
(padtabel) voegt de eigenaar samen. Een app-repository krijgt deze core-uitzondering niet.
Ook de nieuwe UI-mini-spec is gebouwd zodra de tests in dezelfde PR haar AC-id's noemen (ADR 0104); dat ze `goedgekeurd`
is, toetst de reviewer.

- **Spec met bouw (de standaard, ADR 0062):** een of meer specs met een eigenaarstatus (nieuw, volledig of mini, of nieuwe
  inhoud van een goedgekeurde spec) samen met code, tests en docs. Alles mag meewijzigen (ook `CHANGELOG.md`, de roadmap, `scripts/`,
  `rails/`, overige `src/core`, agentinstructies en gegenereerde bestanden zoals het schema-snapshot), in de template ook een ADR of kritiek pad (ADR 0090 punt 4;
  `besluit-pr` of `altijdVragen` in de padtabel, onder meer `src/core/api/auth`, `src/core/api/db`, `db/init`, `rails/hooks/**`, elk ADR en de besluit-, status- en mergescripts);
  in elk geval niet: een verwijderde bestaande test, een gewijzigde of verwijderde migratie. Een gewijzigde bestaande JS/TS-test staat met reden in de PR en mag geen gevallen weghalen of skippen; een gewijzigde pgTAP-test valt erbuiten.
  De eerste commit die een besluitspec raakt, staat vóór de eerste commit met een bestand buiten `docs/` (spec-review vóór het bouwen).
  Een PR bevat hoogstens één nieuwe migratie. Die maakt precies één owner-tabel in `public` volgens `pnpm new:resource`:
  vaste id-, owner_id- en created_at-kolommen, ENABLE en FORCE RLS, vier afzonderlijke eigenaarpolicies met
  `(select app.current_user_id())` en expliciete SELECT/DELETE-grants aan `app_authenticated`. INSERT/UPDATE-grants
  zijn alleen per app-kolom toegestaan. Eenvoudige extra velden mogen text, integer/int, bigint, boolean, uuid of
  timestamptz zijn, eventueel met NOT NULL en een letterlijke default. Indexen bevatten alleen kolomnamen;
  quoted objectnamen, expressies en andere SQL-vormen zijn kritiek werk (ADR 0062 punt 2, R-WORK-05): in een app eerst een besluit-PR. De vaste
  verwijzing naar `better_auth."user" (id)` blijft toegestaan. Een retentionregistratie heeft precies de volgorde
  NO FORCE → één rij voor de nieuwe tabel → FORCE; losse of herhaalde toggles worden geweigerd. De mini-spec heeft de kop
  "Datawijzigingen (met grants)". Een geneste `CLAUDE.md` of `AGENTS.md` valt eruit. Een onbekend pad buiten `gates` en buiten `src/`, `docs/` en `db/` (zoals `.vscode/` of `.mcp.json`) valt eruit. De padtoets van het mergescript
  blijft gelden voor elk eigenaarpad in de PR. Het bereik volgt ADR 0062.
- **Besluit-PR:** een of meer ADR's en specs die een eigenaarstatus krijgen (ook `vervangen door NNNN` of `vervallen`, of nieuwe inhoud van een goedgekeurde spec), zonder `.claude/decisions.json`, code of andere bestanden: alleen documenten in `docs/adr/` en `docs/specs/` die zelf een besluit krijgen, ook geen index of ander document. Bouwen volgt in een volgende PR. In een app is dit de route voor kritiek werk (ADR 0062 punt 2); in de template alleen voor wie een besluit los wil voorleggen (ADR 0090 punt 4).
- Past de PR in geen van beide, dan is dat een bevinding van de reviewer; een besluitrecord bestaat niet meer (ADR 0063).

## Ontwikkelen en runnerchecks

### Gewone commits, pushes en PR-aanmaak in Claude Code

De bestaande setup selecteert en installeert de exacte pnpm-pin uit `package.json` via mise (ADR 0061).
Controleer de werkelijke versie met de voorcontrole uit `docs/ENVIRONMENT.md`; een exitcode 0 met een andere versie
is geen bewijs. Dagelijks werk gebruikt de geïnstalleerde versie binnen de sandbox, zonder pnpm, Git of gh generiek
buiten de sandbox te plaatsen.

De hoofdsessie stage en commit alleen de taakbestanden, met de bestaande hooks aan. Push de huidige featurebranch
met `git push origin HEAD`, zonder upstreamregistratie. Controleer daarvoor dat HEAD op de bedoelde branch staat;
het bestaande rolhek blijft een HEAD-push vanaf main weigeren. Open de PR met een expliciete `--head` en
`--body-file`. Maak het tijdelijke bodybestand met een bestands-tool, zodat shell-expansie geen tekst kan uitvoeren.
Git-config en hooks hoeven hiervoor geen ruimer schrijfrecht te krijgen. Subagents blijven alleen hun eigen rol doen;
push en PR-aanmaak horen bij de hoofdsessie. De bestaande veilige branchopruiming na merge blijft ongewijzigd.

**In een cloudsessie** (spec `cloud-pr-route`, ADR 0061 en 0078 herzien): `git commit`, `git push origin HEAD`, `gh api` en
`pnpm pr:verify` draaien buiten de sandbox, lokaal en in de cloud. `gh pr create` werkt in de cloud niet (de GitHub-proxy
weigert GraphQL); open de PR daar met `mcp__github__create_pull_request`, met de werkbranch als `head` en `main` als `base`. Claude
Code vraagt de eigenaar één keer per PR (gemeten, F10 van de spec); keurt die niet goed, meld dat en probeer geen andere route. Lees het bewijs met
`pnpm pr:verify <nummer>` of `gh api` (REST). Een andere vorm (een pipe, redirect of `&&` erachter, `git push -u`,
`pnpm run test:db`) weigert het rolhek met de juiste vorm in de reden (spec `cloud-netwerkvorm`,
`rails/hooks/lib/rolhek.mjs:2601`). De MCP-schrijftools (`push_files`, `create_or_update_file`, `delete_file`) slaan
lefthook over en geven een vraag aan de eigenaar; push met `git push origin HEAD`. De volledige route en de foutmeldingen
staan in [ENVIRONMENT](../ENVIRONMENT.md#cloud-commit-push-pr-en-bewijs); de commando's per handeling en runtime in de
[receptenkaart](recepten.md) (`node scripts/kit/feiten.mjs recepten`).

### Migratie in de cloud

Zonder docker kan een cloudsessie `db/schema.snapshot.sql` en `src/api/db/schema.ts` niet genereren, en met de hand bewerken
weigert het rolhek. `pnpm db:generate` meldt dan deze route (`scripts/db-generate.sh:8-18`, leerpunten #1079 en #1047):

1. Commit de migratie (met haar pgTAP-tests) en push met `git push origin HEAD`.
2. Wacht met `pnpm pr:verify <nr> --watch` tot `gate:slow (check:snapshot)` rood is. Bij een verschil drukt
   `scripts/check-snapshot.sh` in CI beide bestanden volledig af tussen `>>> snapshot-van-ci begin <pad> sha256=…` en
   `<<< snapshot-van-ci eind <pad>`.
3. Draai `pnpm db:generate --van-pr <nr>` als los commando (buiten de sandbox, zoals `pr:verify`). Het script
   (`scripts/kit/snapshot-van-ci.mjs`) eist dat de PR-head je `HEAD` is en `db/migrations` schoon is. Het leest de joblog
   via `gh api`, haalt de tijdstempels weg en toetst de sha256. Daarna schrijft het alleen die twee paden.
4. Commit en push ze. De groene `check:snapshot` in de volgende ronde is het bewijs.

CI bouwt bij een PR de merge van je branch met `main`, dus de afgedrukte bestanden horen bij die merge. Heeft `main` sinds
je aftakking een migratie gekregen, haal `main` dan eerst bij (`docs/operations/recepten.md`) en push vóór stap 2; anders
staan de tabellen van `main` in je snapshot.

Het script weigert, en schrijft dan niets, als de job groen of nog bezig is. Het weigert ook als de log geen blokken heeft:
dan faalde de check om een andere reden, zoals de tweede bouw op volgorde van binnenkomst. Lees dan de joblog.

De expliciete sandbox-auto-allow en gerichte commandotoestemmingen vervangen geen inhoudelijke toestemming,
broncodebeperkingen, checks of eigenaarmerge. Een lokale of beheerde Claude-instelling kan strenger zijn dan de
gedeelde projectinstelling; meld de werkelijke weigering en bron, zonder aan te nemen dat een repo-edit die opheft.
Andere runtimes gebruiken hun eigen beleid; deze instellingen gelden alleen voor Claude Code.

`check-core` weigert een core-veranderende merge die een eerder geïmporteerde templateversie terugdraait, ook als de
oudere ouder zelf vertrouwd is of de merge-ouders omgedraaid zijn (`scripts/kit/check-core.mjs`). De controle gebruikt
de gedeelde Git-geschiedenis van beide ouders en `template/main`, zonder extra versieregister. Een template-update
zonder core-wijziging en een nieuwere core met behoud van app-code blijven mogelijk; ontbrekende geschiedenis vraagt
een volledige fetch. Dit bewaakt core; het vervangt de inhoudelijke review van app-code niet.

Het rolhek reserveert PR-creatie en elke schrijvende gh-opdracht voor de hoofdsessie; subagents krijgen alleen een
leeslijst (`gh pr view/diff/checks`, `gh run view`, REST-GET via `gh api`) en geen GraphQL, ook geen leesquery
(`docs/framework.md`, rij "PreToolUse rolhek (Bash)"). Zoeken naar die tekst mag een subagent wel, als elk segment een
lezer is met argumenten binnen de repo (`git grep -n -F -e 'gh pr list' -- docs`; `zekerGelezen` in
`rails/hooks/lib/rolhek.mjs`, spec rolhek-lezen/AC-18), en de naam van een kitscript weigert het rolhek voor elke rol niet
als elk segment van het commando een lezer of `git add|commit|…` zonder uitvoerredirect is, zonder groep, compound, substitutie,
heredoc of geëxpandeerd woord bij de naam (`startKitScript`, AC-17). Een grove regel op de ruwe tekst, zonder `\`, `'` en `"`,
weigert voor elke rol mergen en goedkeuren in tekst die gh, `/pulls/`, `api.github.com` of GraphQL noemt, ook verhuld
(`g\h`, `mer""ge`), ook binnen `$(…)` en backticks; een commandowoord dat niet letterlijk is (`$CMD …`, `$(…)`, een glob of
`~` vooraan, na `!`, `if`, `while` of een omhulsel als `env`/`nice`/`sudo` moet elk woord van het segment
letterlijk zijn; en achter xargs of find
`-exec`). Een glob op welke positie ook die naar `gh` kan wijzen (`/usr/bin/g[h]`, `g?`), brace-expansie (`g{h..h}`, `{g,x}h`) en POSIX-klassen (`[[:alpha:]]`) zijn los daarvan dicht (bewust vals positief: onaangehaald `echo {a,b}`, `echo {1..3}`; tussen aanhalingstekens, zoals een `--jq`-filter of `python3 -c "…{…}…"`, telt zo'n teken niet, behalve in een commando met `#`, `${`, `$'`, `$(`, `((`, backtick, `\` of een newline (`rails/hooks/lib/shell.mjs`, `ONZEKERE_TEKST`), en een ongeldige klasse als `[z-a]` is letterlijk; bevat het commando een `\`, `'` of `"`, dan past een klasse in een woord of redirect op elk teken, ook voor de zelfladende paden (`/usr/bin/[\!g]h`, `.gi[a\]t]`; `globTekstRegex` in `rails/hooks/lib/shell.mjs`, review B3, #622); de lezer leest `\`+newline als voortzetting, zoals bash), een variabel woord (`${G}h`, `$G`) naast een gh-subcommandowoord als `pr`, `api` of `run` in hetzelfde segment
(bewust vals positief: `echo $HOME run`; `$TMPDIR/…` vooraan en een kaal `$TMPDIR` tellen letterlijk als het commando `TMPDIR` verder niet noemt; na `cd $TMPDIR` blijft de werkmap onbekend); per segment, zie `rails/hooks/lib/rolhek.mjs` (`vangnetten`, `vangnetSegmenten`; spec rolhek-vooraf AC-2). Een `for`-lus waarvan elk segment een programma uit die vaste lijst of git met een lezend subcommando (`GIT_LUS_LEZEN` in `rails/hooks/lib/rolhek.mjs`; niet `commit`, `add`, `fetch`, `push`) start, gaat alleen door met een lusnaam in kleine letters, kopwaarden als eenvoudig pad (geen spatie, quote, `$`, `?`, `[` of `{`, niet beginnend met `-` of `*`), de lusvariabele alleen tussen dubbele aanhalingstekens en geen woord met de lusvariabele dat met `-` begint, en een romp die geen variabele zet (`veiligeLussen`); met een geëxpandeerd argument mag alleen een programma uit een vaste lijst
(`echo`, `cat`, `ls`, `cp`, `rm`, `grep`, …; niet `sed`/`awk`, die zelf een commando kunnen uitvoeren), anders deny voor subagents en ask voor de hoofdsessie; en `eval`/`bash -c` met expansie zijn voor elke rol dicht; subagents
gebruiken geen xargs met een commando en geen find `-exec`. `gh` telt alleen als los woord (niet in `gh-notes` of een testpad). Bewuste valse meldingen: een PR-titel of
-body met het woord `merge ` als argument (gebruik `--body-file` en een titel zonder dat woord), en een commitbericht
met `merge` naast `gh`, `graphql` of `/pulls/` (gebruik `git commit -F <bestand>`), en elk argument met `pr merge` of
`pr review … --approve`, ook `grep 'pr merge'` (gebruik `-F <bestand>`/`--body-file`). Ook `git commit -m "$(cat <<EOF…)"`
en `gh pr create --body "$(…)"` geven een ask of deny (substitutie en heredoc); schrijf het bericht naar een bestand en
gebruik `git commit -F <bestand>` of `gh pr create --body-file <bestand>`. Voor elke rol zijn verder dicht: `pr review`
naast een los `gh`, ook zonder `--approve` en achter een omhulsel (`env -i gh pr review …`, `timeout 9 gh pr review …`;
bewust vals positief: `grep 'pr review' gh`), `pr merge`
en `pr review … --approve` (ook `-a` vooraan een cluster: `-ab`, `-aF`) en een GraphQL-merge ook zonder herkenbaar `gh`, `env -S`/`--split-string` (ook als `-vS`, na
`-u NAAM`/`-C MAP`/`--unset`/`--chdir` en met escapes als `-S'\_gh'`; dicht falen, dus ook `-uS`), een git-alias met `!` (`-c alias.x=!…`,
`git config alias.x '!…'`) of via `--config-env`, en xargs of find `-exec` met `gh`, `git`, een shell, `eval` of een omhulsel als `env`, `command`, `nice` of `timeout`
als commandowoord (ook zonder zichtbare `gh` erna; bewust vals positief: `xargs nice prettier` en
`git ls-files -z | xargs -0 git add`). PR-labels, `@file`/`--input` en `gh alias` weigert `ghForbidden` alleen waar
`splitCommand` (`rails/hooks/lib/shell.mjs`) `gh` als commandowoord ziet; achter een omhulsel met opties
(`env -i gh …`, `nice -n 1 gh …`, `timeout 9 gh …`, `stdbuf`, `setsid`) geldt dat voor de hoofdsessie niet.
`splitCommand` pelt ook shell-sleutelwoorden en functiekoppen af (`{`, `!`, `if`/`then`/`elif`/`else`, `while`/`until`/`do`,
`function NAAM`), zodat de regels per segment `{ b; }`, `if b; then …` en een functielichaam toetsen alsof ze draaien. Een `cd`
is alleen zeker bij `cd x && …` zonder `(` of `)` in het hele commando, zonder sleutelwoord, toewijzing of omhulsel vóór de
`cd` en niet na `||` of een pipe; anders toetsen de zelfladende toets en de leestoets van de reviewer elk segment erna in elke
mogelijke map, boven 32 mappen als onbekende map (`naCd`, `uniekeMappen` en `perMap` in `rails/hooks/lib/rolhek.mjs`, spec
`rolhek-aanvalscorpus`). Schrijf- en wisdoelen (`bashTarget`) tellen nog vanaf de cwd van de payload (zie de roadmap).
Lege woorden vóór of tussen groep en actie (`gh "" api …`, `gh '' pr review 1`) slaat het rolhek over zoals gh/cobra
doet, dus gelden dezelfde regels (`withoutRepo` in `rails/hooks/lib/rolhek.mjs`).
`pnpm format` en `pnpm run format`
vragen de hoofdsessie expliciet akkoord omdat ze ook beschermde bestanden schrijven; subagents gebruiken gerichte
formattering. De padcontrole volgt bij cp/mv/ln/install ook `-t` en `--target-directory`.
`git update-ref --stdin` (ook afgekort) wordt geweigerd omdat de te wijzigen refs niet in de opdracht staan.
Dit sluit bekende omwegen; scripts in de repo en interpreters (`node -e`) blijven open, voor de hoofdsessie ook `curl -K <bestand>`, net als een kopie of link van gh onder een andere naam, of een zelfgeschreven uitvoerbaar bestand (bijvoorbeeld `cp /usr/bin/gh ./x; ./x …`); deze klasse komt samen met `node_modules/.bin` in een aparte rail-PR. Ook open voor de hoofdsessie: (a) een omhulsel met opties vóór gh (label, `@file`/`--input`, `gh alias`), (b) xargs met een long option of een cluster met waarde (`--arg-file F`, `-0a F`, `-rn 1`), waarvan de optiewaarde als commandowoord wordt gelezen, en (c) `coreutils --coreutils-prog=env`; (a) en (b) staan in `docs/roadmap.md`. Een grens die deze omwegen tegenhoudt, is er
niet: de agent heeft de login van de eigenaar, dus GitHub houdt alleen een vergissing tegen (ruleset: een PR met groene checks;
ADR 0093, R-ROLE-10). Sandbox en CI blijven nodig voor niet-geclassificeerde programma's.

Een `voorReview`-pad schrijft de developer niet (in onderhoudsmodus buiten `altijdVragen` wel, met melding); een ander
gate-pad wel, met melding "noem het in de PR" (R-WORK-10).
Core kan uitsluitend in de template zelf worden ontwikkeld. App-uitbreidingen blijven via registratie en app-code
lopen. Tests en bewaking houden hun bestaande bescherming.

Bij een weigering meldt de developer commando/bestand en werkelijke rolhekreden als onvoltooid. De hoofdsessie
verwerkt de grens of vraagt een concrete scope-uitbreiding. Een blokkadetekst schakelt de groen-eis niet uit.

Blokkeert het rolhek door een storing (ADR 0045 punt 3), dan meldt Claude Code een hookfout of timeout van
`.claude/hooks/rolhek.mjs` die de aanroep tegenhoudt omdat `onFailure` op `"block"` staat; er staat dan geen
`rolhek:`-reden bij. Lezen (Read, Grep, Glob), een subagent starten en de eigenaar vragen werken nog; elk Bash-commando
(ook `git status`), elke MCP-tool (ook uit `mcpLezen`) en elke schrijfactie niet, ook in subagents. De sessie meldt de
foutregel als leerpunt (`gh issue create … --label leerpunt`, zodra Bash weer werkt; anders aan de eigenaar), vraagt de
eigenaar en zet de hook nooit uit en omzeilt hem niet (R-PRIN-09). Bij het derde leerpunt hierover beslist de eigenaar.

De bestaande runner start zijn eigen verse teststack; hiervoor hoeft de eigenaar geen dev-stack te starten.
Zo draait hij (ADR 0044): `scripts/runner.sh` roept compose aan met vaste argumenten: alleen `compose.yaml`, een eigen
projectnaam, `--env-file db/test.env` en `--profile test` (de array `COMPOSE` in `scripts/runner.sh`), nooit `.env`, `.env.local` of een
override. Het anker `x-runner` (`compose.yaml`) zet de container op `read_only`, `cap_drop: [ALL]` en
`no-new-privileges`, mount de repo read-only met één uitvoermap `.runner-output`, houdt `/tmp` (ook de caches,
`RUNNER_CACHE_DIR`) in tmpfs en hangt hem alleen aan het interne netwerk `test-net` (`networks` in `compose.yaml`). Vooraf weigert
`check_host_files` bij afwijkende hostbestanden (`HOST_FILES` in `scripts/runner.sh`). `test/isolatie/runner.int.test.ts`
bewijst de isolatie: geen internet, geen route naar de host, `postgres` geweigerd en een read-only repo.
`pnpm test:db`, `pnpm ui:check` en `pnpm gate:slow` mogen automatisch bij `autoRunner` op main en onveranderde
hostbestanden. Start ze vanuit de repositoryroot; een package in een submap krijgt geen automatische hosttoestemming.
Alleen de exacte opdrachten krijgen expliciete toestemming, zonder extra argumenten, environment-
overrides of samengestelde shellopdracht. Dezelfde vorm bepaalt volgens de documentatie van Claude Code de sandbox: alleen als elk commando in de Bash-aanroep op
`excludedCommands` past (`sandbox.excludedCommands` in `.claude/settings.json`), draait de runner erbuiten; gemeten bleef een aanroep met een pipe
in de sandbox: dan faalt de remote-lezing en noemt de runner de kale vorm, de enige die zeker werkt
(`trusted_base` in `scripts/runner.sh`; meting in `docs/operations/sandbox-bewijs.md`).

`pnpm pr:verify` weigert een vuile werkmap, behalve ongetrackte bestanden onder `werkmapNegeer` in `.claude/gates.json`
(uit `origin/main`, nooit uit de werkmap; `scripts/kit/pr-verify.mjs`, ADR 0045 punt 23). Een getrackte wijziging onder zo'n
pad weigert wel. `check-docs` eist dat de paden onder `.claude/` vallen en niet getrackt zijn. Bekende beperking: `.mcp.json` en
`.claude/commands/` staan er niet in; een app commit ze, zet ze in `.gitignore` of (alleen `.claude/commands/`, want het ligt onder
`.claude/`) in `werkmapNegeer`. `.mcp.json` kan alleen gecommit of genegeerd worden.

Bij gewijzigde scripts, compose-, package- of andere hostconfiguratie gebruikt de hoofdsessie de bestaande GitHub CI
op een wegwerp-runner. Geen `--sta-wijzigingen-toe`, lokaal `CI=true`, Docker-aanroep of afgezwakte hostcontrole.
`gate:slow` voert database-, UI- en snapshotchecks op iedere PR uit. Meld infrastructuurstoringen met uitvoer; vraag
de eigenaar niet standaard om veilig uitvoerbare tests alsnog zelf te draaien.

## Branchwissels in een sandbox

Een schone werkmap bewijst niet dat een branchwissel uitvoerbaar is. De Claude Code-sandbox kan bijvoorbeeld
`.claude/skills/` niet schrijven ([sandboxgrens](../ENVIRONMENT.md#grens-van-de-sandbox)). Een `git switch` of
fast-forward kan daarop halverwege afbreken, nadat andere bestanden of de index al veranderd zijn (leerpunt #338). Of
git meldt `unable to unlink old '.claude/agents/…': Read-only file system`, wisselt toch en laat het bestand op de oude
versie staan; de pre-push-gate wordt dan rood op een test van `main` die de nieuwe tekst eist (leerpunt #895).
Dit geldt ook bij het starten van een nieuwe branch; controleer de gebruikte runtime en claim geen ongelezen sandboxinstelling.

Haal eerst de bedoelde refs op met `git fetch origin`. Leg vóór iedere afzonderlijke branchwissel of fast-forward
de huidige commit, branch en werkmap vast. Vergelijk HEAD met de **precieze doelref** van die stap:

```sh
git rev-parse HEAD
git branch --show-current
git status --porcelain
git diff --name-only HEAD <doelref> -- .claude/skills .claude/agents .claude/hooks .claude/settings.json .claude/settings.local.json
```

Neem ook eventuele andere door de runtime beschermde paden mee. Een wissel naar lokale `main` vergelijkt met `main`;
een daaropvolgende fast-forward vergelijkt opnieuw met `origin/main`. Alleen de vergelijking met `origin/main` vooraf
volstaat niet: lokale `main` kan nog oude skillbestanden bevatten. De bestaande voorwaarden voor een schone werkmap
en het opruimen na een merge blijven gelden.

Moet de stap een door de sandbox beschermd bestand wijzigen, probeer de wissel dan niet met git zelf. Gaat het om `main`
bijhalen of de eigen branch vooruitzetten, gebruik dan `node scripts/kit/bijhalen.mjs main` of `volg <ref>` (spec bijhalen).
Het script schrijft alleen de schrijfbare bestanden en noemt de beschermde. Werk die bij met Edit (eigenaarakkoord) vóór
`git commit -F`: anders faalt de pre-commit-hook op `Read-only file system`. Geen `git add -u`, `-A`, `.` of `commit -a` zolang
`git diff --quiet -- <paden>` faalt of een verwijderd beschermd pad nog bestaat. Afbreken vóór de commit: `bijhalen.mjs
terug`, niet `git merge --abort`. Voor een andere wissel: begin verder werk in een
aparte schone worktree vanaf de bedoelde doelref als de runtime dat toestaat, of laat de eigenaar de wissel uitvoeren.
Een nieuwe worktree herstelt de oude niet; meld welke branch of werkmap nog niet is opgeruimd. Verruim de sandbox niet.

Is een wissel al afgebroken, stop dan met schrijven. Lees eerst opnieuw `git rev-parse HEAD`, `git branch --show-current`
en `git status --porcelain`, plus `git diff --name-status` en `git diff --cached --name-status`. Vergelijk met de vooraf
vastgelegde commit en doelref: gestagede bestanden kunnen uit de mislukte wissel komen en bewijzen op zichzelf geen
eigenaarswijziging. Bewaar de foutmelding en deze diagnose; commit, herstel of verwijder niets op basis van alleen
`git status`. Leg de gedeeltelijke wissel aan de eigenaar voor; geen geforceerde checkout, `reset --hard` of versoepelde rechten.

## PR en statussen afronden

Na de vereiste review opent de hoofdsessie de PR en wacht op werkelijke CI:

```sh
pnpm pr:verify 123 --watch
```

Controleert huidige commit, PR-branch, repository en verplichte checks uit main. Alleen Actions-uitslagen op de juiste
SHA tellen; een mislukte rerun maakt eerder groen ongeldig. Zonder `--watch` volgt direct de huidige toestand.
Bij CodeQL telt ook de aparte `CodeQL`-resultaatcheck van GitHub Advanced Security mee: een geslaagde analysejob kan
bevindingen hebben. Een rode, lopende of nog ontbrekende resultaatcheck geeft geen groen oplever- of bouwbewijs.
Met `--watch` maximaal 30 minuten wachten; een deadline is onvoltooid, daarna controleert de agent opnieuw.
After green CI, `pr:verify` also prints the shadow hits (`schaduw: <naam>: <treffer>`) from the logs of the `gate:fast`
parts on the head SHA, or why they are unknown; the exit code stays 0 (spec schaduwmodus/AC-22,
`scripts/kit/pr-verify.mjs:219`).
Een veranderende PR of werkmap vraagt nieuwe verificatie. Als bewijs telt alleen de uitvoer van `pr:verify` die de hoofdsessie
zelf draaide, niet die van een subagent (ADR 0084 punt 5); dat is een procesregel die geen check
afdwingt (R-ROLE-05).

### Als pr:verify niet start of de werkmap weigert

In de cloud kan de werkmap soms niet naar de PR-head, bijvoorbeeld na "Update branch" door de eigenaar als die stap
`.claude/skills` raakt. Weigert de gewone `pr:verify` daarom, dan telt `pnpm pr:verify <nr> --zonder-werkmap` als
opleverbewijs, alleen als de hoofdsessie het zelf draaide en de PR dat vermeldt. Het toetst de checks op de head-SHA van de
PR, die bij de start vastligt, en niet de lokale werkmap; lokaal weigert de vlag (spec cloud-werkmap-herstel).

Geeft de pnpm-versiecontrole een SQLite-waarschuwing en daarna een andere versie dan `packageManager` in `package.json`?

1. **Bash-terminal in dezelfde sandbox, vanuit de repositoryroot.** Controleer de projectselectie. Verwacht de exacte
   versie uit `packageManager`. Ontbreekt die, volg dan de
   [toolchain-setup](../ENVIRONMENT.md#daily-work-inside-the-claude-code-sandbox).

   ```sh
   mise exec -- pnpm --version
   ```

2. **Dezelfde terminal en werkmap, zodra de versie klopt.** Herhaal de oorspronkelijke pnpm-opdracht met mise als
   voorvoegsel en behoud alle argumenten. De opdracht hoort te starten. Hieronder staat de roadmapcheck als voorbeeld.
   Verwacht de bevestiging dat elk nieuw vinkje en elke gebouwde spec naar bewijs verwijst.

   ```sh
   mise exec -- pnpm check:roadmap
   ```

`pnpm` controleert vóór `run` en `exec` of de installatie bij de workspace past. `verifyDepsBeforeRun: error` in
`pnpm-workspace.yaml` laat een afwijking stoppen met `ERR_PNPM_VERIFY_DEPS_BEFORE_RUN`, voordat het werkcommando
start. De controle werkt daarbij geen dependencies bij. Voer het expliciete installatieherstel uit volgens de setup; de snelle
Node-controle in `feiten.mjs` bewijst alleen versie en aanwezigheid van installatiebestanden.

`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY` komt van pnpm vóór de verificatie: pnpm wil `node_modules` installeren
of opnieuw inrichten, maar kan de bevestiging niet interactief vragen. Die melding kan nog voorkomen bij een oudere
configuratie of een expliciete installatie die bestaande modules opnieuw moet inrichten. Alleen het bestaan van die map bewijst geen
passende installatie, bijvoorbeeld na kopiëren uit een andere werkmap. Controleer de toolchain met
`node scripts/kit/feiten.mjs gates` en herstel zo nodig de installatie met `pnpm install --frozen-lockfile` in een
daarvoor toegestane interactieve omgeving volgens [de setup](../ENVIRONMENT.md). Onderdruk de vraag niet met lokaal
`CI=true` en schakel de synchronisatiecontrole niet uit om alleen de verificatie te laten starten.

Werken de vereiste Node-versie en dependencies al aantoonbaar en blokkeert alleen pnpm het starten, dan kan dezelfde
verificatie rechtstreeks vanuit de repositoryroot:

```sh
node scripts/kit/pr-verify.mjs <nr> --watch
```

Dit voert dezelfde SHA-, branch-, repository-, werkmap- en checkherkomstcontroles uit. Een kale
`gh pr checks --watch` vervangt dat bewijs niet. Ontbreken Node, dependencies, Git- of GitHub-toegang, herstel dan eerst
de omgeving; een andere aanroep maakt ontbrekend bewijs niet groen.

Bij een vuile werkmap noemt `pr:verify` de blokkerende paden, zonder bestandsinhoud. Een onleesbare Git-status krijgt
een aparte fout en telt nooit als schoon. Gelijke lokale en PR-head-SHA's sluiten wijzigingen in werkmap of index
niet uit. Lees `git status --porcelain`, `git diff --name-status` en `git diff --cached --name-status`; bepaal de
herkomst vóór committen of herstellen. Alleen de bestaande uitzonderingen uit `werkmapNegeer` op de vertrouwde basis
gelden. Na een afgebroken branchwissel volg je "Branchwissels in een sandbox" hierboven (leerpunt #338); voeg geen
onbekende paden aan de uitzonderingen toe om de weigering op te heffen (leerpunt #329).

Een plaatshouder van de sandbox blokkeert de werkmap niet (ADR 0084 punt 2, ADR 0091 punt 2): een ongetrackt pad op
`SANDBOX_LEEG` (`rails/hooks/lib/sandbox-plaatshouders.mjs`) dat leeg is zonder uitvoerbit, of een tekenapparaat 1,3
(`isPlaatshouderRegel` in `scripts/kit/pr-verify.mjs`); met inhoud, uitvoerbit of gestaged blokkeert het wel. `.env` en `.env.local` staan alleen als
volledig pad vanaf de wortel op de lijst; de lijst groeit alleen met eigenaarakkoord. De toets op effect en haar open lijst zijn
vervallen (ADR 0091): `pr:verify` leest `<git-dir>/rolhek-effect` niet meer; de eigenaar verwijdert die map.

Een agent zet geen PR-label (R-ROLE-08). De ruleset eist de verplichte checks op de uiteindelijke head-SHA, geen goedkeuring;
een label telt niet (R-CI-07).

**`gebouwd` volgt uit de AC-dekking** (ADR 0104). Een AC is gebouwd als een testbestand zijn volledige id
(`<namespace>/AC-n`) als heel woord noemt; een `goedgekeurde` spec is gebouwd als elk levend eigen AC dat is, anders
`deels <n>/<m>` (`node scripts/kit/feiten.mjs specs`, `rails/hooks/lib/ac-dekking.mjs`). Niemand schrijft een statusregel
`gebouwd` of het merkteken `(nog niet gebouwd)` achter een AC: het rolhek weigert een nieuwe gebouwd-regel elke rol, en
`pnpm ratchet` weigert een nieuwe gebouwd-regel, een nieuw merkteken en een AC dat op de merge-base met `origin/main` gebouwd
was en in de werkmap geen test meer heeft (strikt kanaal, nooit in de baseline). Noemt de spec een roadmap-id (`ST-<n>` of
"roadmap stuk <n>"), dan eist `check:roadmap` in de PR die haar volledig bouwt een wijziging van `docs/roadmap.md`; het vinkje
verwijst naar een testpad of checknaam. `feiten.mjs specs` toont dat id al bij de start achter een open spec, met één regel
`roadmap:` om `docs/roadmap.md` in het akkoordverzoek op te nemen (`scripts/kit/feiten-tekst.mjs`, roadmap/AC-18).
Bij een spec met een gebouwd AC weigert `check-docs` een repopad dat niet bestaat
zonder `(vervallen)`, `(nieuw)` of `(voorbeeld)` erachter (het merkteken mag op de volgende regel staan), behalve binnen het
lijstitem van een nog niet gebouwd AC. Zonder basis (geen `origin/main`, geen merge-base of een ondiepe kloon op main) is
`pnpm ratchet` lokaal en in CI rood met `geen basis: …`; haal hem op met `git fetch origin main` (spec gate-basis). Op main
zelf, met een schone werkmap, vergelijken de gates de laatste commit met zijn eerste ouder (`scripts/kit/basis.mjs`).

**Bestaande regels `gebouwd`** (ook `gebouwd # #<n>`) lezen alle checks als `goedgekeurd`; ongewijzigd laten mag, naar
`goedgekeurd` zetten mag (hoofdsessie of architect). De oude vorm met SHA (`gebouwd # #<n>; gevalideerd: <sha>`) weigert
`check-docs`. ADR's hebben geen gebouwd-status: implementatiebewijs hoort bij hun gekoppelde spec.

**Levende spec** (ADR 0080 punt 3 en 4): een wijziging aan een bestaand mechanisme werkt de spec van dat mechanisme bij. Een
nieuwe AC in een gebouwde spec krijgt alleen een nieuw id, zonder merkteken; tot haar test er is, is de spec `deels`
(ADR 0104).
Een AC-id verdwijnt nooit: een AC die vervalt, wordt `- **<ns>/AC-n** — Vervallen door ADR <nummer> … Was: …`, en de
AC-dekking slaat haar alleen over als dat ADR in de ADR-map naast de specmap staat en `geaccepteerd` is; de reviewer legt
haar naast dat ADR. Een vervallen spec krijgt `status: vervallen` of wordt verwijderd; er is geen archief meer (ADR 0089
punt 1).

`vervallen` of `vervangen door NNNN` schrijft de architect of hoofdsessie in een app in een besluit-PR, in de template in elke PR; de merge door de eigenaar beslist.

## Invoering en runtime

De invoering is gebeurd (#130, #144): de guard staat op main en
helpers worden vanuit main actief; werkbranchconfig activeert geen automatische runner.
Een wijziging aan die guard zelf vraagt, zolang hij nog niet op main staat, eigenaarreview vóór merge.

Claude Code gebruikt de geteste hooks. Andere runtimes draaien ze niet automatisch: volg dezelfde procedure
en meld ontbrekende lokale rolgrenzen. Een subagent met dezelfde rechten als de hoofdsessie is geen afgedwongen
onafhankelijke reviewer; wat dan per route volstaat, staat in framework §8. De agent merget nooit.

## Bekende beperkingen

- De automatische runner draait ook door de agent geschreven tests buiten de sandbox, zonder prompt (het gat uit ADR 0044).
  De hostbestanden in `rails/hooks/lib/runner-authority.mjs` en `scripts/runner.sh` zijn de enige controle vooraf: scripts,
  packagebestanden, compose en de configs van vite, vitest en playwright. De testbestanden zelf horen daar niet bij; die vraagt
  de agent juist te mogen toevoegen en draaien.
- De hooks lezen de vertrouwde basis uit het anker van de stub-lader (R-ROLE-09, `.claude/hooks/laden.mjs`) en doen geen
  netwerkwerk; alleen buiten de lader (zonder `RAILS_ANKER`) valt een script terug op de lokale ref `origin/main`
  (`trustedBase` in `rails/hooks/lib/authority-context.mjs`). Het rolhek weigert elke andere
  manier om die ref of de remote `origin` te veranderen dan `git fetch origin` (`movesTrustedBase` in `rails/hooks/lib/rolhek.mjs`),
ook een fetch van `origin` met als bestemming `refs/remotes/origin/main`, `git replace` (behalve `--list`), config op
`include.*`/`includeIf.*` en, voor elke rol en elk programma, `GIT_CONFIG_*`, `GIT_DIR` of `GIT_WORK_TREE` als
toewijzing, `export` of `declare -x`. `scripts/runner.sh` vergelijkt niet met die lokale ref maar met `git ls-remote origin refs/heads/main`.
  Een commando buiten de hooks, of een andere runtime, valt daar niet onder; daar houdt alleen de ruleset op `main` (een PR met groene verplichte
  checks) een vergissing tegen; tegen omzeilen is ook die geen grens, omdat de agent de login van de eigenaar heeft (ADR 0093).

## Gate-PR in de overgang

De diff-guard, de uitslag `overgang` en de job `document-status` bestaan niet meer (ADR 0089 punt 5). Een PR met een
eigenaarpad voegt de eigenaar samen op GitHub, zonder goedkeuring en zonder bypass: de ruleset eist alleen de verplichte
checks (R-REPO-02, ADR 0093).

## Correctie aan een geaccepteerd ADR

Een geaccepteerd ADR herschrijven of een ADR met een eigenaarstatus op main verwijderen mag in de template in elke PR en in een app alleen in een besluit-PR (alleen `docs/adr/`,
`docs/specs/`, `docs/template/` en het record), door architect of hoofdsessie. Een vervallen of vervangen ADR verandert niet van inhoud, en geen ADR gaat terug
naar `voorgesteld` of wordt hernoemd: het rolhek (dat vergelijkt met main) weigert dat; op GitHub beslist de goedkeuring van de eigenaar (A4, ADR 0046 punt 2). Kies het spoor naar wat
er verandert ([ADR 0045](../template/adr/0045-railwerk.md) punt 21):

1. **Normatief** (wat besloten is): herschrijf het bestaande ADR in een app in een besluit-PR, in de template in elke PR, met een nieuwe herzieningsregel
   `Herzien: JJJJ-MM-DD: wat` (bestaande datum, wat er verandert; oude regels blijven staan). Geen PR-nummer: zo hoeft er na
   het openen van de PR geen commit meer bij; de PR vind je via de commit op main (`git blame` of `git log --first-parent -S`).
   Een PR-nummer `(#NNN)` na de datum mag nog, maar hoeft niet ([ADR 0097](../template/adr/0097-herzieningsregel-zonder-pr-nummer.md)). Een nieuw ADR
   alleen voor een onderwerp dat in geen bestaand ADR past; `vervangen door NNNN` op het oude mag in dezelfde PR, zonder record.
   Een oud ADR verwijderen mag in een app in een besluit-PR, in de template in elke PR, nadat een reviewer heeft bevestigd dat de inhoud volledig in het nieuwe staat.
   Afspraak, getoetst door de reviewer (ADR 0089 punt 8): een herschreven ADR krijgt een nieuwe herzieningsregel, een verwijderd nummer komt nooit terug, en na een
   verwijdering wijst elke `vervangen door NNNN` nog naar een bestaand ADR; `docs/adr/archief/` telt daarbij mee als doel en
   als verwijzer, en een nummer dat alleen nog in het archief staat blijft bezet.
2. **Verwijzing naar een later ADR**: een ADR-link achter de statuswaarde, met alleen het nummer als linktekst en het
   bestand ernaast als doel (zoals `0045` naar het bestand van ADR 0045). Geen record nodig; de eigenaar ziet het in de gate-PR.
   Achter de statuswaarde mag verder alleen `(JJJJ-MM-DD)` en `#<nr>`, gescheiden door `, ` of ` — ` (ADR 0045
   punt 22); anders is het een bevinding van de reviewer. Een ongewijzigde regel
   op main blijft geldig.

Een niet-normatieve tekstcorrectie (taalfout, kapotte link) heeft geen eigen spoor meer: ze verdwijnt bij de volgende vervanging.
