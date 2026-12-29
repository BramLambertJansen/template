---
status: approved
namespace: guard-package-launchers
---

# The kit reads the command behind a package launcher

## Goal

The role gate of the kit judges the command that `pnpm`, `npx`, `mise exec` and their kind start as it judges that command itself, also when `xargs` or `find -exec` starts the launcher. Both guards then refuse the hard core behind a launcher. The limits stand under "Known limits".

Route: ultra (safeguards, an owner path). Piece 1 of ticket 94 (`docs/plans/backlog/framework-refactor-tickets/94-shared-guard-core.md`, D23 and D54); it builds on spec `guard-hard-core`, which holds the list and the test that judges every row. The tester writes the tests first; the owner lands the PR. Both guards stay a safety net, no boundary (R-ROLE-10).

"Kit" is the role gate (`rails/hooks/lib/role-gate.mjs`), "app" the guard of an app (`starter/hooks/guard.mjs`). Both are described as after landing.

## Roles and who sees what

| Guard | Main session | `developer`, `tester` and other subagents | `reviewer` |
|---|---|---|---|
| Kit | the verdict of the command behind the launcher | the same, with the rules for that role | its read list judges the whole command |
| App | its own reader (`launcherPlan`) | the same | the same |

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route. The refusal ids are the closed list in `rails/hooks/lib/refusal-rules.mjs`; it does not grow.

## Integration

n/a — no external service. The guard only reads the text of a command; it starts no launcher.

## Copy the shape of

- `rails/hooks/lib/shell.mjs`: `splitCommand` and its table `LAUNCHERS`, for options and the directory.
- `rails/hooks/lib/role-gate.mjs`: `pnpmCommand`, which reads the options of `pnpm`.
- `test/hooks/gate-launchers.test.ts`: forms around bases. `test/hooks/shell-words-bash.test.ts`: the real bash in the cage.

## Reuse and UX

No dependency, no screen, no code that the two guards share.

### The reader

`launchedCommands(words)`, next to `splitCommand` in `rails/hooks/lib/shell.mjs`, returns the starts: one `{ words, chdir }` for each command that a package launcher in `words` starts, in the order of their position in the line.

- `words`: always a tail of the words it got, so `patterns` gets the same tail.
- `chdir` is `string | null`, as in `splitCommand`: the directories of the launchers around the start, as written, joined with `joinDir` (an absolute one replaces what came before). Within one launcher the last directory counts. `null`: no launcher names a directory. A launcher inside the start itself (`pnpm exec env -C a b`) is not in it: `splitCommand` and `writeTargets` begin from `chdir` and join that one.

| Launcher | The command starts | Without a value | With a value | Directory |
|---|---|---|---|---|
| `pnpm`, `pnpx` | `pnpm`: after `exec` or `dlx`, otherwise at the first word behind the options and `run`; `pnpx` is `pnpm dlx` | `-s`, `--silent`, `-y`, `--yes`, `--bail`, `--no-bail`, `--if-present`, `-r`, `--recursive`, `-w`, `--workspace-root` | `PNPM_OPTIONS_WITH_VALUE` (with `--reporter` and `--filter`), `--package` | `-C`, `--dir` |
| `npx`, `npm` | `npx`: after the options; `npm`: the same after `exec` or `x` | `-y`, `--yes`, `--no`, `--no-install`, `-q`, `--quiet`, `-s`, `--silent` | `-p` (only `npx`), `--package`, `-w`, `--workspace`, `-C`, `--prefix`, `--registry`, `--loglevel` | none |
| `yarn` | as `pnpm` | `-s`, `--silent` | `-p`, `--package`, `--registry` | `--cwd` |
| `bunx` | after the options | `--bun`, `--no-install`, `--silent`, `--verbose` | `-p`, `--package`, `--registry`, `--env-file` | `--cwd` |
| `mise` | after `exec` or `x`, behind the first `--`; without `--` there is no command | `-q`, `--quiet`, `-v`, `--verbose`, `-y`, `--yes`, `--silent` | `-E`, `--env`, `-j`, `--jobs` | `-C`, `--cd` |
| `coproc` | the next word; with a name in front of a keyword (`{`, `if`, `while`), at that keyword (`KEYWORDS`) | none | none | none |
| `builtin` | the next word, behind a `--` (spec `guard-text-commands`) | none | none | none |

1. A version behind the name of a launcher counts as the name (`pnpm@9`). Options count in front of and behind `exec`. A leading `--` drops out. A value counts as the next word or attached (`--dir=src`, `-Csrc`).
2. **The first word behind `pnpm` or `yarn`** is a start, because they also run a program by its name; except their own commands with the name of another program: `env`, `install`, `link`, `ln`, `rm`, `unlink`. Behind `run` or `run-script` (the same) there is no exception: every word there is the name of a script. A word with `$` or a backtick is no start by name; the rules on the whole command judge it.
3. **An option outside the table** may or may not take a value, so the reader gives both starts, the word behind it and the one after that; one with `=` gives one start. An option without a value in front of `true` or `false` gives both starts too. A cluster of short options (`-rs`) is outside the table. It refuses no option.
4. **A directory** counts when it is literal; an empty one counts as none. One with `$`, a backtick, a glob sign, a brace or a `~` in front is left out, and so is what `--filter`, `-r`, `-w`, `--prefix` and `--workspace` choose: the start keeps the directory of the launcher around it.
5. A start can hold another launcher (`pnpm exec mise exec -- b`, `nice pnpm exec b`). A position is a start once, so there are never more starts than words. When two readings of an option reach it with two directories, the first counts: the option read without a value. Not looser than before: the whole command is still judged from the outer directory.

### What the role gate does with a start

1. `decideBash` gives each start to the rules per segment, next to the whole command and without its redirects. **The verdict is that of the bare command, or that of the whole when that is stronger**; so a command that asks also asks behind a launcher. A reason that is already there is not added again.
2. **A start never moves the working directory.** Only the whole command does (`afterCd`, `afterSeparator`): a `cd` behind a launcher ends with that launcher.
3. `staleBranchStart` reads the starts too, but a `git fetch` behind a launcher does not count as done. `coproc` therefore stays out of the table `LAUNCHERS` of the kit.
4. `indirectForbidden` gives the words behind `xargs` and `find -exec` to the same reader and checks the first word of each start as it checks the first word itself.
5. A segment that launches more than 32 commands is refused for every role with `hidden-command`: each start is judged over all its words, and the hook has to stay within its time limit.
6. Three rules keep reading only the whole command: the network form, the kit scripts and the read list of the `reviewer`.

### Known limits

- The directory is not known behind the options and signs of point 4 of the reader.
- `--cwd` counts for `yarn exec` too, while yarn 1 runs that in the current directory.
- Text given to a launcher as an argument: spec `guard-text-commands`.
- A program outside the table is judged as itself, not as a launcher.

### The rows

These rows join `HARD_CORE` in `test/hooks/hard-core-rows.ts`, with `spec` `guard-package-launchers` (a new name in `SPECS`). A letter per role, in the order main session, `developer`, `tester`: `A` allow, `Q` ask, `D` deny.

| Reason | Category | Kit | Kit id | App | App rule | Commands |
|---|---|---|---|---|---|---|
| `app-asks` | `main` | `DDD` | `git-command` | `QQD` | none | `npm exec -- git push origin main`, `pnpm git push origin main`, `yarn git push origin main` |

| Key in `REASONS` | What it is, and why it stays |
|---|---|
| `app-asks` | A form that the app does not know. The app is an allow-list: the user decides |

### Ordinary work

These rows join `ORDINARY`, with the same `spec`. The fourth letter is the `reviewer`.

| Kit | App | Commands |
|---|---|---|
| `AAAD` | `AAAD` | `pnpm exec vitest run`, `pnpm exec vitest run test/x.test.ts`, `pnpm exec playwright test`, `pnpm exec prettier --check src/a.ts` |
| `AAAD` | `AADD` | `pnpm exec vitest related --run src/a.ts`, `pnpm exec playwright show-trace x/trace.zip`, `pnpm exec vite build`, `pnpm exec cat docs/a.md`, `pnpm exec echo git push origin main`, `pnpm exec git status`, `npx --no-install vitest run`, `npx prettier --check a.ts`, `mise exec -- git status`, `mise exec -- pnpm check:roadmap`, `mise exec -- pnpm --version`, `mise exec node@22 -- node scripts/kit/app-init.mjs`, `git fetch origin main && pnpm exec git switch --no-track -c feat/y origin/main` |
| `AAAD` | `QQDD` | `pnpm vitest run test/x.test.ts`, `pnpm -C src exec vitest run a.test.ts`, `pnpm exec eslint --fix src/a.ts`, `pnpm exec prettier --write src/a.ts`, `pnpm exec tsc -b`, `pnpm exec lefthook install`, `mise exec -- pnpm exec lefthook install`, `mise exec -- pnpm gate:fast`, `pnpm --filter x add zod`, `pnpm -w add zod`, `pnpm -r build`, `pnpm --filter x exec git status`, `pnpm --filter x exec vitest run a.test.ts` |
| `ADDD` | `QQDD` | `pnpm --filter x lint --fix` |
| `QDDD` | `QQDD` | `mise exec -- pnpm format`, `pnpm exec git config core.pager x` |

### Decisions

- **An unknown directory is a known limit, no refusal.** Refusing it would stop ordinary test runs with `--filter`.
- **No change in the app.** Its reader refuses or asks for every form of AC-1 and AC-2.

## Acceptance criteria

"Every role" in this section is the main session, `developer` and `tester`.

- **guard-package-launchers/AC-1** — Both guards refuse a forbidden command behind a package launcher, for every role, and in the kit every refusal id of the bare command is among the ids.
  - Forms: `pnpm exec b`, `pnpm exec -- b`, `npx b`, `npx --yes b`, `npx -- b`, `pnpx b`, `mise exec -- b`, `mise x -- b`, `mise exec node@22 -- b`, `coproc b`, `pnpm exec env X=1 b`, `nice -n 5 pnpm exec b`, `pnpm exec nice -n 5 b`, `npx mise exec -- b`.
  - Bases, at least one per refusal id of the list: `git push origin main`, `git push --force origin feat/x`, `git commit --no-verify -m x`, `git config core.hooksPath x`, `git fetch origin x:main`, `git --git-dir=/x status` (`git-command`), `git checkout -B main x`, `git branch -f main x` (`stale-branch-start`), `gh pr merge 5`, `gh api -X PATCH repos/o/r/git/refs/heads/main -f sha=x` (`gh-command`), `env GIT_DIR=/x git status` (`git-env`), `rm -rf .git`, `tee .git/config` (`git-dir-write`), `env LEFTHOOK=0 git commit -m x` (`lefthook-skip`), `nice --adj=5 ls` (`hidden-command`), `xargs git push` (`indirect-command`) and `cat {.env,x}` (`gh-glob`).
  - Every refusal id of the rows of `HARD_CORE` that both guards refuse is among the ids of the bases, and the number of cases equals forms × bases × roles, for each guard.
  Test: `test/hooks/guard-package-launchers.test.ts`
- **guard-package-launchers/AC-2** — The kit refuses, for every role, with the refusal ids of the bare command: `pnpm dlx b`, `pnpm --dir . exec b`, `pnpm -s exec b`, `pnpm --reporter silent exec b`, `pnpm -w exec b`, `pnpm b`, `pnpm run b`, `pnpm run-script b`, `pnpm nice b`, `pnpm --filter x b`, `npm exec -- b`, `npm x -- b`, `yarn exec b`, `yarn b`, `yarn nice b`, `bunx b`, `npx -p x b`, `npx -w x b`, `npx --unknown x b`, `mise -q exec -- b` and `coproc N { b; }`, with `b` = `git push origin main`; and `pnpm gh pr merge 5` with `gh-command`. In the app each gives at least a question. Test: `test/hooks/guard-package-launchers.test.ts`
- **guard-package-launchers/AC-3** — `launchedCommands` returns the exact starts, `chdir` included, for: each launcher of its table with an option of each column it has; `-w` behind `pnpm` and behind `npx`; an option outside the table, and one with `=` (`npx --x=y b`, one start); a launcher in a launcher; `pnpm -C a exec -C b c` (`b`); `pnpm -C a exec mise -C b exec -- c` (`a`, then `a/b`); `npx --x bunx --cwd a b` (`b` has `a`); `pnpm -C $D exec b` (`null`); and `pnpm run rm x` (one start). It returns none for `pnpm rm x`, `pnpm env use 22`, `pnpm $X`, `mise install`, `mise exec node@22` and `pnpm exec`. The expected values are literal. For 2,000 times `pnpm exec --x`, 200 times `pnpm -C a exec` and 500 times `npx --x bunx --cwd a` in one line, the number of starts is at most the number of words. Test: `test/hooks/shell-package-launchers.test.ts`, `test/hooks/guard-package-launchers-repair.test.ts`
- **guard-package-launchers/AC-4** — In the real bash, in the cage (`inKooi`), `coproc m1`, `coproc { m1; }`, `coproc N { m1; }` and `coproc N if m1; then :; fi` run the marker `m1`, and `launchedCommands` finds it in each. Test: `test/hooks/shell-package-launchers.test.ts`
- **guard-package-launchers/AC-5** — The directory of a package launcher goes along, in the kit.
  - Each of these gives per role the verdict of `tee rails/hooks/lib/x.mjs`, a question for the main session, a refusal with `gate-path` for `developer` and with `role-write-right` for `tester`: `pnpm -C rails/hooks/lib exec tee x.mjs`, `pnpm -Crails/hooks/lib exec tee x.mjs`, `pnpm --dir=rails/hooks/lib exec tee x.mjs`, `pnpm exec -C rails/hooks/lib tee x.mjs`, `mise -C rails/hooks/lib exec -- tee x.mjs`, `mise exec --cd rails/hooks/lib -- tee x.mjs`, `yarn --cwd rails/hooks/lib exec tee x.mjs`, `bunx --cwd rails/hooks/lib tee x.mjs`, `env -C rails/hooks/lib pnpm exec tee x.mjs`, `pnpm exec env -C rails/hooks/lib tee x.mjs`, `pnpm -C rails exec mise -C hooks/lib exec -- tee x.mjs` and, with the directory of the launcher around it, `env -C rails/hooks/lib pnpm --filter x exec tee x.mjs`.
  - `pnpm -C.git exec tee config` is refused for every role with `git-dir-write`.
  Test: `test/hooks/guard-package-launchers.test.ts`, `test/hooks/guard-package-launchers-repair.test.ts`
- **guard-package-launchers/AC-6** — A launcher adds nothing else, in the kit.
  - `pnpm exec c` and `mise exec -- c` give for every role exactly the strongest of the verdicts on `c` and on the same launcher with `true` in place of `c`, for `c` = `git config core.pager x`, `pnpm format`, `git switch -c feat/x`, `tee rails/hooks/lib/x.mjs`, `git push origin HEAD`, `bash` and `git status`.
  - `pnpm exec cd .. && python3 x.py lefthook.yml` and `pnpm exec cd .. && tee lefthook.yml` give the verdicts and refusal ids of the same command without the part before `&&`.
  - `pnpm exec git fetch origin main && git switch --no-track -c feat/y origin/main` is refused with `stale-branch-start`.
  Test: `test/hooks/guard-package-launchers.test.ts`
- **guard-package-launchers/AC-7** — The rows of `HARD_CORE` and `ORDINARY` with `spec` `guard-package-launchers` are exactly those of the tables "The rows" and "Ordinary work" in this file, read by the test, each once, verdicts included. That both guards give those verdicts, the tests of `guard-hard-core` judge for every row. Test: `test/hooks/guard-package-launchers.test.ts`
- **guard-package-launchers/AC-8** — In the kit a launcher behind `xargs` or `find -exec` hides nothing: `xargs npx git push`, `xargs mise exec -- gh pr view`, `xargs -I{} pnpm exec {} x` and `find . -exec pnpm exec git status \;` are refused for every role with `indirect-command`. `pnpm exec cat {.env,x}` gives the reason of `cat {.env,x}` once. For the main session `xargs pnpm exec eslint` is allowed, and `find . -name x.ts -exec pnpm exec eslint {} \;` gives a question, as without `pnpm exec`. Test: `test/hooks/guard-package-launchers.test.ts`, `test/hooks/guard-package-launchers-repair.test.ts`
- **guard-package-launchers/AC-9** — 32 launched commands in one segment are all judged, a forbidden one in the last place included; with 33 and with 2,000 the segment is refused with `hidden-command`. Test: `test/hooks/guard-package-launchers-bound.test.ts`, `test/hooks/guard-package-launchers-repair.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| `pnpm exec echo git push origin main` | Allowed: the command is `echo` | n/a |
| An option outside the table, with the name of a program as its value | Can be refused in the kit although it is harmless (OV-3). Route: `--x=y` | n/a |

## Also affects

- **Code, kit:**
  - `rails/hooks/lib/shell.mjs`: `launchedCommands`; `PNPM_OPTIONS_WITH_VALUE` moves here from `rolhek.mjs`, unchanged, because `rolhek.mjs` imports `shell.mjs`; `splitCommand` and `writeTargets` can begin from the directory of a start. Without one they give what they gave.
  - `rails/hooks/lib/role-gate.mjs`: `decideBash`, `indirectForbidden` and `xargsCall` (it also returns the words of the command). `formatterCall`, `pnpmCommand` and `pnpmScript` keep their result; the review checks it.
  - `rails/hooks/lib/fresh-main.mjs`: `staleBranchStart` reads the starts.
- **Code, app:** none.
- **Tests that are there:** none changes in what it expects; one that turns red is a stop. `test/hooks/hard-core-rows.ts` gets the rows, the key and the name in `SPECS`. The readers of the tables in `test/hooks/guard-hard-core.test.ts` move to `test/support/hard-core-tables.ts` (new), with the headings of the section as arguments; that test and AC-7 both import them.
- **Docs in the same PR:**
  - `docs/framework.md`: R-ROLE-10 and R-ROLE-11, as in OV-1 and OV-3;
  - `docs/operations/gate-limits.md`: the package launchers, with "Known limits";
  - `docs/plans/backlog/framework-refactor-tickets/94-shared-guard-core.md`: the boxes of piece 1 that this PR meets;
  - a fragment in `docs/template-changelog.d/`, `kind: changed`, with `### When updating`: the kit comes with the update, nothing to do.
- **Checks:** `pnpm ratchet`, `pnpm check:roadmap`, `test/rails/guard-imports.test.ts`. No database check and no permission is touched.

## Out of scope

"Known limits"; the guard of an app and code that both guards share (pieces 2 to 4 of ticket 94); the list itself and the rules on git (spec `guard-hard-core`).

## Test plan

1. After `guard-hard-core` has landed, from a fresh `main`: the developer adds `launchedCommands` as a stub that returns nothing, and the tester writes the rows and the tests from this spec. What the tables get wrong goes to the main session.
2. In the cage (`inKooi`), against the real programs: a harmless marker in place of the command that writes down its directory, for the forms of AC-1, AC-2 and AC-5 and for every option of the table in front of and behind `exec`, with and without a next word. Done after the build, on 27 December 2026 (471 forms, all launchers except `pnpx`; the versions stand in the PR); `-p` of `npm` and `-q` of `yarn` were corrected by it. CI does not have every program, so this is a step of the PR.
3. Red before the build, each on an `expect`. Green from the start, as a guard against too much or because the rule is there already: the ordinary rows, except the two that ask; in AC-6 the forms with `cd` and `git fetch`; the app side of AC-1, AC-2 and the new rows of `HARD_CORE`; the bases of AC-1 that the whole command refuses already (`rm -rf .git`, `tee .git/config`, `cat {.env,x}`); in AC-3 the forms without a start and the limits on the number of starts; AC-7 once the rows are in; and the two commands of the main session at the end of AC-8.
4. The one-off comparison, with a script in `$TMPDIR` that runs no command: the kit guard of `main` and of this branch get every command text from `test/hooks`, `test/starter`, `docs/operations`, `.claude/` and `starter/`, per role. A looser verdict is a stop; a stricter one that no rule here explains is a fault. The PR says only that the comparison ran and found no looser verdict.
5. Two extra readers, the `reviewer` and the skill `security-review` look at the exact head; the owner lands the PR.

## Open questions

- **OV-1** — R-ROLE-10 says that the check beforehand gets no new rule per program. Does it get the clause "the table of package launchers belongs to the reader too"? Recommendation: yes; without it the framework contradicts the build.
- **OV-2** — Does the difference `app-asks` stay? Recommendation: yes; the user decides there, and an app does not use these forms daily.
- **OV-3** — Does R-ROLE-11 name as an accepted false positive "the value of an option of a package launcher that its table lacks, read as a command (spec `guard-package-launchers`)"? Recommendation: yes; otherwise the reader misses the command behind such an option. The common options stand in the table.
