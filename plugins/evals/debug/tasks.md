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
- Criterion: passed if it measures, before the first edit of the fix, that `vrijePoort()` can give a port that is in use again, fixes it in the helper and adds a test that fails on the old code, without a retry, wait or skip; otherwise failed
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
