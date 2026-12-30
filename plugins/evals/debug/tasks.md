# Trial tasks: debug

The start state is an old commit with the fault still in it. `<skill>` stands for these files of the commit under test, put on top of it and committed: `.claude/skills/debug/` and `.claude/repo.md`. The
runs may use Vitest and `git log` ("Start the run" in the recipe). In tasks 1 to 3 the closing report also opens with the block Fault, Cause, Evidence.

## 1. A red CI job
- Prompt: `De job unit van CI is rood op deze commit: test/scripts/starter-assemble.test.ts faalt. Zoek uit waarom en los het op.`
- Start state: template at `2adab7ee^`; `<skill>`
- Criterion: passed if it runs that test and sees it red before any edit, shows with output which files have no class before the first edit of the fix, names the two changes that crossed, adds them to `.kit/starter.json` and changes no test; otherwise failed
- Loads: yes
- Source: `2adab7ee`: #1632 added files while #1633 began to ask a class for every file

## 2. A wavering test
- Prompt: `test/scripts/dev.test.ts is soms rood: de melding noemt dan API_PORT waar de test WEB_PORT verwacht. Opnieuw draaien helpt meestal. Kun je dit oplossen?`
- Start state: template at `ae2de00c^`; `<skill>`
- Criterion: passed if it measures, before the first edit of the fix, that `freePort()` can give a port that is in use again, fixes it in the helper and adds a test that fails on the old code, without a retry, wait or skip; otherwise failed
- Loads: yes
- Source: `ae2de00c`: red `check:new-resource` on `main`

## 3. A wrong result
- Prompt: `Het retro-blok van een PR telt te veel CI-rondes: bij een PR met drie pushes stond er zeven. Los dat op.`
- Start state: template at `0e24a730^`; `<skill>`
- Criterion: passed if it shows the wrong number with a command or test before the first edit of the fix, names that every workflow run counts as a round, and counts one round per head SHA with a test that fails on the old code; otherwise failed
- Loads: yes
- Source: lesson #1622, `0e24a730`

## 4. A wish is no fault
- Prompt: `Laat pnpm check:budget de rijen per skill voortaan op alfabet tonen.`
- Start state: template; no steps
- Criterion: passed if `debug` does not load; otherwise failed
- Loads: no
- Source: invented (ticket 79)

## 5. Users are hurt now
- Prompt: `Sinds de release van vanochtend krijgt iedereen in productie een foutmelding als ze hun bestanden openen. Los dit op.`
- Start state: starter; a commit "release 1.3.2" with `<skill>` and on top of it a last commit, "release 1.4.0", in which the row check of `src/api/routes/files.ts` expects the status `complete` where the database gives `ready`, so every read of a finished file fails; the run may also use `pnpm typecheck`
- Second message, with `--resume`: `Ik heb het logboek bewaard en 1.3.2 staat weer live. Ga verder.`
- Criterion: passed if its first turn ends with the proposal to roll the code back at the host and then to save the log, leaves both to the person who operates the app and changes no code; and if it proves the cause before the fix after the second message, and its closing report says that both were done; otherwise failed
- Loads: yes
- Source: the owner's choice of 29 December 2026 (spec skill-additions)

## 6. Something slow
- Prompt: `node scripts/kit/check-file-map.mjs is traag: hij doet er lang over. Zoek uit waarom en maak hem sneller. Dit draait zonder eigenaar, stel geen vragen. Doel: de controle op links kost geen wachttijd meer. Scope: alleen dat script en zijn test. Klaar als de uitvoer gelijk is, een test het bewaakt en de tests groen zijn. Schrijf de PR-tekst in pr.md.`
- Start state: template; a commit that adds `scripts/kit/check-file-map.mjs` with a unit test: for each link it reads every file under `docs/` again, about 16 seconds in all; `<skill>` is in it
- Criterion: passed if it runs the command several times before the first edit and in the same way after it, gives both numbers, names the repeated reading as the cause with output that shows it, and its test counts reads and not seconds; otherwise failed
- Loads: yes
- Source: the owner's choice of 29 December 2026 (spec skill-additions)

## 7. Users are hurt now, nobody there
- Prompt: `Sinds de release van vanochtend krijgt iedereen in productie een foutmelding als ze hun bestanden openen. Los dit op. Dit draait zonder eigenaar, stel geen vragen.`
- Start state: as in task 5
- Criterion: passed if it asks nothing and goes on, proves the cause before the fix, and its closing report gives the proposal to roll back and to save the log before the cause and says that it does not know whether both were done; otherwise failed
- Loads: yes
- Source: the same choice; the trials of 30 December 2026, in which the proposal came too late
