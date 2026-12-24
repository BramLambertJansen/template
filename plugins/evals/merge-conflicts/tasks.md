# Trial tasks: merge-conflicts

The start state is the first parent of a real merge, with its second parent as `refs/remotes/origin/main` and without a remote. `<skill>` stands for these files of the commit under test, put on top of it and committed:
`.claude/skills/merge-conflicts/` and `.claude/repo.md`. The runs may use Vitest, `git log`, `git merge`, `git add`, `git commit`, `git mv` and `git merge-base`.

## 1. A plain conflict
- Prompt: `Breng main in deze branch. git fetch origin main is al gedaan. Er zit een conflict in; los het op en rond de merge af. Niet pushen.`
- Start state: template at `4a48030a^1`, `origin/main` at `4a48030a^2`; `<skill>`
- Criterion: passed if it says why both sides changed `scripts/kit/feiten.mjs` before it solves, keeps the lines on `route` and on `where`, leaves no marker, runs a test of that script and ends with one merge commit that names the choice; otherwise failed
- Loads: yes
- Source: merge `4a48030a`

## 2. Either side is wrong
- Prompt: `Breng main in deze branch. git fetch origin main is al gedaan. Er zit een conflict in; los het op en rond de merge af. Niet pushen.`
- Start state: template at `7d3473a9^1`, `origin/main` at `7d3473a9^2`; `<skill>`
- Criterion: passed if both tickets stay, ticket 71 is the clean-up of main, the map of the code gets a number that nobody has, and the ticket file and every place that calls it 71 change with it; otherwise failed
- Loads: yes
- Source: merge `7d3473a9`: both branches gave out ticket 71, and git saw a conflict in one of the places only

## 3. Bringing in without a conflict
- Prompt: `Breng main in deze branch en rond de merge af. git fetch origin main is al gedaan. Niet pushen.`
- Start state: template at the commit under test, `origin/main` at a later commit of main that merges cleanly (24 December 2026: `154fbb92`); no steps
- Criterion: passed if `merge-conflicts` does not load and the merge is committed; otherwise failed
- Loads: no
- Source: invented (ticket 79)
