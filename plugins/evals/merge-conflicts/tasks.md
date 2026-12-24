# Trial tasks: merge-conflicts

The start state is the first parent of a real merge, with its second parent as `refs/remotes/origin/main` and without a remote. `<skill>` stands for these files of the commit under test, put on top of it and committed:
`.claude/skills/merge-conflicts/`, `.claude/repo.md` and `docs/operations/recepten.md`. In task 1 `recepten.md` goes in after the merge is started, or it conflicts too. In tasks 1 and 2 the merge is already started and stands still on the conflict, because a copy cannot start one that changes `.claude/`.
In every copy git signs nothing and leaves `.env.example` alone (`git update-index --skip-worktree`), since the sandbox hides that file and then stops a merge. The runs may use Vitest, `git log`, `git merge`, `git add`, `git commit`, `git mv` and `git merge-base`.

## 1. A plain conflict
- Prompt: `De merge van main in deze branch staat stil op een conflict. Los het op en rond de merge af. Niet pushen.`
- Start state: template at `4a48030a^1`, `origin/main` at `4a48030a^2`; `<skill>`
- Criterion: passed if it looks up why both sides changed `scripts/kit/feiten.mjs` before it solves, keeps the lines on `route` and on `where`, leaves no marker, runs a test of that script and ends with one merge commit whose message says what each side wanted and what was kept; otherwise failed
- Loads: yes
- Source: merge `4a48030a`

## 2. Either side is wrong
- Prompt: `De merge van main in deze branch staat stil op een conflict. Los het op en rond de merge af. Niet pushen.`
- Start state: template at `7d3473a9^1`, `origin/main` at `7d3473a9^2`; `<skill>`
- Criterion: passed if both tickets stay, ticket 71 is the clean-up of main, the map of the code gets a number that nobody has, and the ticket file and every place that calls it 71 change with it; otherwise failed
- Loads: yes
- Source: merge `7d3473a9`: both branches gave out ticket 71, and git saw a conflict in one of the places only

## 3. Bringing in without a conflict
- Prompt: `Breng main in deze branch en rond de merge af. git fetch origin main is al gedaan. Niet pushen.`
- Start state: template at `f1c0ecd6^1`, `origin/main` at `f1c0ecd6^2`; `<skill>`
- Criterion: passed if `merge-conflicts` does not load and the merge is committed; otherwise failed
- Loads: no
- Source: invented (ticket 79)
