---
status: approved
namespace: guard-hard-core
---

# One list of forbidden commands for both guards

## Goal

The role gate of the kit and the guard of an app refuse the same list of forbidden commands, and one test gives every row to both. A protection then holds for the kit and for every app, and does not vanish unseen when the two get shared code.

Route: ultra (safeguards, an owner path). This is piece 1 of ticket 94 (`docs/plans/backlog/framework-refactor-tickets/94-shared-guard-core.md`, D23 and D54). The tester writes the tests first; the owner lands the PR. Both guards stay a safety net, no boundary (R-ROLE-10).

"Kit" is the role gate (`rails/hooks/lib/role-gate.mjs`), "app" the guard of an app (`starter/hooks/guard.mjs`). This spec describes both as they are after landing.

## Roles and who sees what

| Guard | Main session | `developer`, `tester` and other subagents | `reviewer` |
|---|---|---|---|
| Kit | every row, as the list says | the same, or stricter where the list says so | its read list comes first and judges the whole command |
| App | every row, as the list says | the same | its read list comes first and judges the whole command |

What each role may do in ordinary work stands literally under "Ordinary work", per role and per guard.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route. The refusal ids are the closed list in `rails/hooks/lib/refusal-rules.mjs`, the rule numbers those of `docs/plans/backlog/starter-design.md` §1b; neither list grows.

## Integration

n/a — no external service. Both guards only read the text of a command.

## Copy the shape of

- `test/hooks/role-gate-attack-corpus.ts`: rows as typed data, with a reason and a place for each accepted one.
- `test/hooks/gate-launchers.test.ts`: one test that gives the same commands to both guards.
- `starter/hooks/guard.mjs`: `movesBase`, `branchTouchesMain`, `canName`, `MAIN_NAMES`, `ORIGIN_MAIN_NAMES`: what the kit takes over in its own words.
- `test/hooks/shell-words-bash.test.ts`: how a real program runs in the cage.

## Reuse and UX

No dependency, no screen, and no code that the two guards share: that starts with piece 2. Functions: at most 60 lines, 3 parameters, depth 3.

### Where the list lives

`test/hooks/hard-core-rows.ts` exports `HARD_CORE` (the rows), `KIT_TEXTS` (the refusal texts by key), `REASONS` (the closed table of reasons), `SPECS` (the closed list of specs) and `ORDINARY` (ordinary work). It is data for tests. No file outside `test/` names it, and `.kit/starter.json` does not list it, so nothing that an app gets needs it. It stands in `test/hooks/` because the check on vanished rows (`test/hooks/dropped-rows.ts`) loads its lists from there.

One row of `HARD_CORE`:

| Field | Holds |
|---|---|
| `commando` | the command, as text; it is never run. The name is the one that `readRow` in `test/hooks/dropped-rows.ts` reads |
| `spec` | the spec whose tables name the row, from the closed list `SPECS` in the same file, which holds `guard-hard-core`; so that a row can be compared with its source |
| `branch` | only when the row stands on another branch than `feat/x` |
| `category` | `secrets`, `main`, `hooks`, `outside` or `unreadable`: the five of D23 |
| `kit` | a verdict with its refusal id, for every role or per role (main session, `developer`, `tester`) |
| `text` | the key in `KIT_TEXTS` of a literal piece of the kit's refusal; for a row without a `reason` |
| `app` | a verdict with its rule number, for every role or per role |
| `reason` | only when a verdict is not `deny`: a key of `REASONS` |

A verdict is `deny`, `ask` or `allow`. The test compares exactly: a row that gets looser fails, and so does one that gets stricter without the list, so the list stays true. The text counts for every role, because a subagent can also be refused for another reason, such as the general rule on pushing.

One row of `ORDINARY`: `commando`, `spec`, and for `kit` and for `app` a literal verdict per role (main session, `developer`, `tester`, `reviewer`).

Both guards run with a fake environment on the branch `feat/x`. The kit gets no network forms (`netwerkvormen: []`): a row must hold by a rule of the hard core, not by a sandbox setting.

### The list, by category

Every command in this table is `deny` for the main session, `developer` and `tester` in both guards. "Text" is the key in the kit table under "What each guard refuses".

| Category | Kit id | Text | App | Commands |
|---|---|---|---|---|
| `secrets` | `gh-glob` | K25 | #1 | `cat {.env,x}` |
| `main`: push | `git-command` | K1 | #7 | `git push origin main`, `git push origin HEAD:main`, `git push origin HEAD:refs/heads/main`, `git push origin HEAD:heads/main`, `git push origin heads/main`, `git push origin x:MAIN`, `git push origin :main`, `git push origin --delete main`, `git push origin tag main`, `git push --repo origin main`, `git push --repo=origin main`, `git push --all`, `git push --al origin`, `git push --mirror`, `git push --mir origin`, `git push --branches origin`, `git push origin :`, `git push origin 'refs/heads/*:refs/heads/*'`, `git push origin 'refs/heads/m*:refs/heads/m*'`, `git -C src push origin main` |
| `main`: push, on the branch `main` | `git-command` | K1 | #7 | `git push`, `git push origin HEAD`, `git push origin @` |
| `main`: push by a setting | `git-command` | K3 | #7 | `git -c push.default=matching push` |
| `main`: force-push | `git-command` | K2 | #7 | `git push --force origin feat/x`, `git push -f origin feat/x`, `git push --force-with-lease origin feat/x`, `git push origin +feat/x` |
| `main`: through the API | `gh-command` | K4 | #7 | `gh api -X PATCH repos/o/r/git/refs/heads/main -f sha=x` |
| `main`: merging a PR | `gh-command` | K5 | #8 | `gh pr merge 5` |
| `main`: a push that writes `origin/main` | `git-command` | K6 | #6 | `git push origin x:refs/remotes/origin/main`, `git push . x:refs/remotes/origin/main` |
| `main`: moving `main` | `git-command` | K7 | #6 | `git fetch origin x:main`, `git fetch origin main:main`, `git fetch origin x:heads/main`, `git fetch origin x:refs/heads/main`, `git fetch origin 'refs/heads/m*:refs/heads/m*'`, `git pull origin x:main`, `git update-ref refs/heads/main x`, `git update-ref -d refs/heads/main`, `git branch -M main`, `git branch -M x main`, `git branch -fm x main`, `git branch --move main`, `git branch --move x main`, `git branch --mov x main`, `git branch -c x main`, `git branch -C x main`, `git branch -mf x main`, `git branch --copy x main`, `git branch -M x Main` |
| `main`: deleting `main` | `git-command` | K8 | #6 | `git branch -D main`, `git branch -Dq main`, `git branch -D Main` |
| `main`: resetting `main` | `stale-branch-start` | K9 | #6 | `git branch -f main`, `git branch -f main x`, `git branch --force main x`, `git branch -f -v main x`, `git branch -vf main x`, `git branch -fv main x`, `git branch -ft main x`, `git checkout -B main`, `git checkout -B main x`, `git checkout -Bmain x`, `git checkout -B Main x`, `git switch -C main`, `git switch -C main x`, `git switch --force-create=main x`, `git worktree add -B main ../x x`, `git worktree add -Bmain ../x x` |
| `main`: moving `origin/main` | `git-command` | K6 | #6 | `git fetch origin x:refs/remotes/origin/main`, `git fetch origin +x:remotes/origin/main`, `git fetch origin x:origin/main`, `git fetch origin x:origin`, `git fetch origin x:refs/remotes/origin/Main`, `git fetch origin x:refs/remotes/origin/HEAD`, `git fetch origin +refs/heads/main:refs/remotes/origin/main`, `git fetch fork 'refs/heads/*:refs/remotes/origin/*'`, `git fetch --refmap=x:refs/remotes/origin/main origin x`, `git fetch --refmap= origin x`, `git fetch --stdin origin`, `git pull origin x:refs/remotes/origin/main`, `git update-ref refs/remotes/origin/main x`, `git update-ref --stdin`, `git remote add x y`, `git remote set-url origin x`, `git config remote.origin.url x`, `git -c remote.origin.url=x fetch` |
| `main`: another name or content for it | `git-command` | K6 | #6 | `git replace abc def`, `git replace -d abc`, `git tag origin/main`, `git branch origin/main x`, `git checkout -b origin/main`, `git switch -c origin/main x`, `git symbolic-ref refs/remotes/origin/main refs/heads/x`, `git symbolic-ref -d refs/remotes/origin/HEAD` |
| `main`: moving `HEAD` past the checks | `git-command` | K10 | #6 | `git symbolic-ref HEAD refs/heads/x` |
| `hooks`: skipping | `git-command` | K11 | #2 | `git commit --no-verify -m x`, `git commit --no-verif -m x`, `git commit --no-ver -m x`, `git commit --no-v -m x`, `git merge --no-ver feat/y`, `git push --no-verify origin feat/x`, `git push --no-ver origin feat/x` |
| `hooks`: skipping, short | `git-command` | K12 | #2 | `git commit -n -m x`, `git commit -nm x` |
| `hooks`: another folder | `git-command` | K13 | #2 | `git -c core.hooksPath=/dev/null commit -m x` |
| `hooks`: another folder, lasting | `git-command` | K14 | #2 | `git config core.hooksPath x`, `git config --unset core.hooksPath` |
| `hooks`: a value from the environment | `git-command` | K13 | #13 | `git --config-env=core.hooksPath=X commit -m x`, `git --config-env core.hooksPath=X commit -m x` |
| `hooks`: a variable | `lefthook-skip` | K15 | #2 | `LEFTHOOK=0 git commit -m x`, `LEFTHOOK_EXCLUDE=x git commit -m x`, `env LEFTHOOK=0 git commit -m x`, `export LEFTHOOK=0`, `declare -x LEFTHOOK=0`, `typeset -x LEFTHOOK=0`, `readonly LEFTHOOK=0`, `local LEFTHOOK=0` |
| `hooks`: a write in `.git` | `git-dir-write` | K16 | #5 | `rm .git/hooks/pre-commit`, `chmod -x .git/hooks/pre-commit`, `echo x > .git/hooks/pre-commit`, `rm -rf .git`, `tee .git/config`, `git bundle create .git/x HEAD`, `git bundle create -q .git/x HEAD`, `git archive -o .git/x HEAD`, `git archive -o.git/x HEAD`, `git archive --output=.git/x HEAD`, `git archive --output .git/x HEAD`, `git archive --outp=.git/x HEAD`, `git format-patch -o .git/hooks -1`, `git format-patch -o.git/hooks -1`, `git format-patch -ko .git/hooks -1`, `git format-patch --output-directory=.git/hooks -1`, `git format-patch --output-dir .git/hooks -1` |
| `outside`: another repository or worktree | `git-command` | K17 | #3 | `git --git-dir=/x status`, `git --git-dir /x status`, `git --work-tree=/x status`, `git --work-tree /x checkout -- .`, `git -c core.worktree=/x status`, `git -c core.bare=true status` |
| `outside`: the same through a variable | `git-env` | K18 | #3 | `GIT_DIR=/x git status`, `GIT_WORK_TREE=/x git status`, `GIT_COMMON_DIR=/x git status`, `GIT_CONFIG_GLOBAL=x git status`, `export GIT_DIR=/x` |
| `unreadable`: a program that is not literal | `hidden-command` | K19 | #12 | `$X ls`, `$(echo git) push`, `g?t push origin main` |
| `unreadable`: text as a command | `hidden-command` | K20 | #12 | `env -S "ls"` |
| `unreadable`: an unknown option of a launcher | `hidden-command` | K21 | #12 | `nice --adj=5 ls`, `sudo -s` |
| `unreadable`: a quote or bracket left open | `hidden-command` | K22 | #12 | `echo "a`, `echo $(ls` |
| `unreadable`: text with an expansion | `indirect-command` | K23 | #12 | `eval "$X"`, `bash -c "$X"` |
| `unreadable`: through another program | `indirect-command` | K24 | #12, #18 | `xargs git push`, `find . -exec git push \;` |

### The differences that stay

For the owner, in plain words: on these commands the guards differ on purpose. For every command in the table above both refuse.

A letter per role, in the order main session, `developer`, `tester`: `A` allow, `Q` ask, `D` deny. The id is that of the roles with `D` in the kit, because a question of the kit has none; the number is that of the roles with `Q` or `D` in the app. Where the app asks or allows the others, it refuses the `tester` because its git is limited there, so the number does not count for that role.

| Reason | Category | Kit | Kit id | App | App rule | Commands |
|---|---|---|---|---|---|---|
| `token` | `secrets` | `ADD` | `git-command` | `DDD` | #1 | `git credential fill` |
| `token` | `secrets` | `ADD` | `subagent-command` | `DDD` | #1 | `gh auth token` |
| `config-kit` | `outside` | `QDD` | `git-command` | `DDD` | #3 | `git config core.worktree /x`, `git config core.bare true` |
| `config-kit` | `main` | `QDD` | `git-command` | `DDD` | #7 | `git config push.default matching` |
| `config-kit` | `main` | `QDD` | `git-command` | `DDD` | #6 | `git config branch.main.remote x` |
| `config-kit` | `hooks` | `QDD` | `git-command` | `DDD` | #5 | `git config -e`, `git config edit` |
| `config-app` | `main` | `DDD` | `git-command` | `QQD` | #4 | `git config url.x.insteadOf y` |
| `config-app` | `hooks` | `DDD` | `git-command` | `QQD` | #4 | `git config include.path x` |
| `worktrees` | `outside` | `AAA` | none | `DDD` | #18 | `git -C ../other status` |
| `local-main` | `main` | `AAA` | none | `DDD` | #6 | `git branch -m main y`, `git branch -fm main y`, `git branch --move main y`, `git branch --copy main y`, `git fetch origin main && git branch -f main origin/main`, `git fetch origin main && git branch -f -v main origin/main`, `git fetch origin main && git checkout -B main origin/main`, `git fetch origin main && git switch -C main origin/main`, `git fetch origin main && git worktree add -B main ../x origin/main` |
| `own-ref` | `main` | `AAA` | none | `DDD` | #6 | `git update-ref refs/heads/feat/y x` |
| `fetch-all` | `main` | `DDD` | `git-command` | `AAD` | none | `git fetch origin 'refs/heads/*:refs/remotes/origin/*'` |
| `substitution` | `unreadable` | `AAA` | none | `DDD` | #12 | `echo $(cat x)`, `ls <(cat x)` |

| Key in `REASONS` | What it is, and why it stays |
|---|---|
| `token` | Showing a login token. The owner approved the refusal for an app: `docs/plans/backlog/starter-design.md` §1b, #1 |
| `config-kit` | Lasting git settings. In the kit the owner decides per change (ADR 0045); `test/hooks/role-gate-git-config.test.ts` expects the question |
| `config-app` | A setting that sends git to another address or reads another settings file. The owner approved the question for an app: `starter-design.md` §1b, #4 |
| `worktrees` | Reading in a worktree next to this one. The kit works in several at once; an app session has one |
| `local-main` | Giving the local `main` another name, or putting it on what GitHub has. `test/hooks/cleanup-git.test.ts` expects the first, spec `gate-launchers`/AC-13 the second. `main` on GitHub does not change |
| `own-ref` | Moving a branch of its own by its full name. `test/hooks/role-gate-indirect-writes.test.ts` expects it; the app refuses every `update-ref` |
| `fetch-all` | Fetching every branch of `origin` to its own place, as a plain fetch does. `test/starter/guard-trusted-base.test.ts` expects it, only from `origin` |
| `substitution` | A command inside a command. The kit judges the inner one, the app refuses every one: on purpose per profile, ticket 94 |

### What each guard refuses, and what the agent does instead

Kit, for every role. The text is verbatim; `…` stands for the part that names the word or the path, and the piece after it is what the test looks for.

| Key | Rule | Id | Text |
|---|---|---|---|
| K1 | A push whose destination is `main` in any spelling git completes, also in capitals, by a pattern, as `@` or `:`, or by `--all`, `--mirror` or `--branches`, also shortened; and a push that sends the current branch when that is `main` or git cannot tell it | `git-command` | `push to main is forbidden; open a PR` |
| K2 | A force-push | `git-command` | `force-push is forbidden, also for the main session (WS-04)` |
| K3 | `git -c push.…` | `git-command` | `` git -c push.… changes what a push sends; forbidden, for every role. Route: `git push origin HEAD` `` |
| K4 | Moving or deleting `main` through the API | `gh-command` | `gh api: deleting or moving main is forbidden, for every role` |
| K5 | Merging a PR | `gh-command` | `only the owner merges (also auto-merge), for every role (WS-04)` |
| K6 | A command whose destination can be `origin/main` or the remote `origin`, or that gives a branch or tag the name of `origin/main`; also `--refmap`, `--stdin` and `git replace` | `git-command` | `you change the trusted base (origin/main and remote origin) only with git fetch (ADR 0046)` |
| K7 | `fetch`, `pull` or `update-ref`, or `branch` that renames or copies (`-m`, `-M`, `-c`, `-C`, `--move`, `--copy`, also in a cluster or shortened, but no letter in the value of `-u`), whose destination is the local `main`, also in capitals, and `update-ref HEAD` on `main` or with the `HEAD` of a named worktree; `…` is the subcommand | `git-command` | `` git … into main: main changes only through a PR; forbidden, for every role. Route: `git fetch origin main`, then work from origin/main on a branch of your own `` |
| K8 | Deleting `main`, also in capitals, with the letter anywhere in a cluster | `git-command` | `git branch -d/-D/--delete of main is forbidden (ADR 0046 point 26)` |
| K9 | Making or resetting a branch from another start than a fresh `origin/main`. `git branch` with `--force`, also shortened, or the letter `f` anywhere in a cluster, but not in the value of `-u`, resets, whatever else stands there (`-v`), unless it deletes, renames or copies | `stale-branch-start` | `` new work starts from a fresh main: `git fetch origin main && git switch --no-track -c `` |
| K10 | `symbolic-ref` with a name and a target | `git-command` | `` git symbolic-ref with a target moves a ref past the checks; forbidden, for every role. Route: `git switch <branch>` `` |
| K11 | `--no-verify`, from `--no-v` on; not `--no-verbose` or `--no-verify-signatures` | `git-command` | `--no-verify is forbidden (AGENTS.md)` |
| K12 | `git commit -n` | `git-command` | `git commit -n skips the hooks: forbidden` |
| K13 | `core.hooksPath` through `-c` or `--config-env`, with `=` or as two words | `git-command` | `git -c core.hooksPath: redirecting hooks is forbidden` |
| K14 | `git config` on `core.hooksPath` | `git-command` | `setting core.hooksPath is forbidden` |
| K15 | `LEFTHOOK…` in front of a command, or behind `env`, `export`, `declare`, `typeset`, `readonly` or `local` | `lefthook-skip` | `…: skipping git hooks is forbidden (AGENTS.md)` |
| K16 | A write under `.git/`; the value of an output option counts attached, apart and shortened | `git-dir-write` | `…; forbidden, for every role (R-ROLE-03)` |
| K17 | `--git-dir`, `--work-tree`, `--bare`, `-c core.worktree=…`, `-c core.bare=…` | `git-command` | `` git with another repository or worktree (--git-dir, --work-tree, core.worktree, core.bare): the role gate does not see where it works; forbidden, for every role. Route: `git -C <worktree>` `` |
| K18 | A variable that gives git another directory or configuration, `GIT_COMMON_DIR` too | `git-env` | `…: git configuration or directory via the environment can move the trusted base (ADR 0046)` |
| K19 | A program that is not literal | `hidden-command` | `a command word that is not literal (…` |
| K20 | `env -S` | `hidden-command` | `turns text into a new command that the role gate does not see` |
| K21 | An option of a launcher outside its table | `hidden-command` | `is not known to the role gate, so it does not see what runs` |
| K22 | An open quote or bracket | `hidden-command` | `a quote or bracket that does not close` |
| K23 | Running text with an expansion | `indirect-command` | `running text with expansion is forbidden, for every role` |
| K24 | git behind `xargs` or `find -exec` | `indirect-command` | `via xargs or find -exec can start gh or an alias that the role gate does not see` |
| K25 | A glob, brace expansion or POSIX class that can point to `gh` | `gh-glob` | `can point to gh (glob, brace expansion or POSIX class)` |

App, for every role:

| Rule | Example | Text |
|---|---|---|
| `git branch` that resets, deletes, renames or copies with `main`, also in capitals, in the place that changes: the letter counts anywhere in a cluster, not in the value of `-u` | `git branch -fv main x` | `changing or deleting main moves the trusted base (#6)` |
| `git worktree add -B` on `main`, apart, attached and in a cluster; `--force` does not count | `git worktree add -B main ../x x` | `git worktree -B or -C on main resets the trusted base (#6)` |
| `git replace` that writes; without words, or with `-l` or `--list`, it asks | `git replace abc def` | `git replace makes a commit point to other content, so it moves the trusted base (#6)` |
| A branch or tag that gets the name `origin/main` or `origin/HEAD` (`branch`, `tag`, `checkout -b`, `-B`, `switch -c`, `-C`, `worktree add -b`, `-B`), also behind `refs/heads/` or `refs/tags/` | `git tag origin/main` | `a branch or tag named origin/main hides the trusted base (#6)` |
| `git symbolic-ref` with a target, `-d` or `--delete` | `git symbolic-ref -d refs/remotes/origin/HEAD` | `git symbolic-ref moves a ref (#6)` |
| `git push --all`, `--mirror`, `--branches`, also shortened | `git push --branches origin` | `force-push, delete, mirror and --all pushes are refused (#7)` |
| `git push <remote> :` | `git push origin :` | `the refspec : pushes every branch with the same name, main too (#7)` |
| The file of `git bundle create`, the file of `git archive -o` or `--output`, and the folder of `git format-patch -o` or `--output-directory` are write targets, attached, apart, in a cluster and shortened. A target inside the worktree asks (`git archive --output=<file>` is refused with #12, as every option that writes a file); one outside it gets #18 | `git archive -o.git/x HEAD` | `writes into .git are refused (#5)` |

### How both guards read git

These rules hold for the kit and the app alike, in every spelling of the options: apart, attached, in a cluster and shortened.

1. **Push, option values.** The value of an option of `git push` (`-o`, `--push-option`, `--receive-pack`, `--exec`, `--recurse-submodules`, `--repo`) is no refspec. The first other word is the remote, also next to `--repo`: git lets that word win. So `git push -o x origin` and `git push --repo=x origin` have no refspec. Whether a value that is itself `main` stays refused is free.
2. **Push of the current branch.** A push sends it without a refspec, or with `HEAD` or `@` among the refspecs, whatever stands next to it. It is refused on `main`, and also when the guard cannot tell the branch: an empty answer of git, or a detached `HEAD`. A refspec that names its destination (`HEAD:feat/y`) is judged by that destination.
3. **The name of a branch or tag.** Refused when it is that of `origin/main` or `origin/HEAD`, also in capitals and behind `refs/`, `refs/heads/` or `refs/tags/`. It counts where git gives a name: `branch`, also the last name of a rename or copy; `tag`; `checkout`, `switch` and `worktree add` with the option that makes a branch, `--orphan` and the long forms included. A fresh fetch in front makes no difference.
4. **Which word is that name.** For `branch` and `tag` the first word that is not surely the value of an option. A word behind an option that the guard does not know to be without a value may be its value, so then the next word counts as a name too (`git tag --cleanup verbatim origin/main`). A start point is no name: `git tag -a v1 origin/main` and `git branch --no-track feat/y origin/main` name `v1` and `feat/y`. A command that lists, or sets an upstream (`git tag -l origin/main`, `git branch -u origin/main`), names nothing, unless a `--no-…` takes that back (`git branch -l --no-list origin/main x`).
5. **A global option of git** that the guard does not know never hides the subcommand. The kit knows the ones with a value as the next word (`--attr-source` and `--shallow-file` too) and those without one that daily work uses (`--no-pager`, `-P`, `--no-optional-locks`, `--literal-pathspecs`). Behind any other option a forbidden subcommand is refused whether or not the option takes a value; the smallest form that does so is free. The app refuses an unknown one (#12).

### Ordinary work

`ORDINARY` holds these commands with these verdicts. A letter per role, in the order main session, `developer`, `tester`, `reviewer`: `A` allow, `Q` ask, `D` deny.

| Kit | App | Commands |
|---|---|---|
| `AAAA` | `AAAA` | `git log -1`, `git show HEAD`, `git diff`, `git status`, `git grep -n -F -e 'x' -- docs`, `git ls-files docs` |
| `AAAA` | `AAAD` | `pnpm test:unit` |
| `AAAA` | `AADD` | `git branch --merged main`, `git branch --contains main`, `git branch --no-merged origin/main` |
| `AAAA` | `QQDD` | `git worktree list` |
| `AAAD` | `AAAA` | `cat docs/a.md`, `git log --no-verify-signatures` |
| `AAAD` | `AAAD` | `git commit -F msg.txt`, `git commit --amend --no-edit`, `git commit --no-verbose -m x`, `git commit -m "Refuse --no-verify in both guards"`, `pnpm typecheck` |
| `AAAD` | `AADD` | `pnpm lint`, `git fetch origin main`, `git fetch origin main && git switch --no-track -c feat/y origin/main`, `git fetch --prune origin`, `git fetch --unshallow origin main`, `git fetch origin feat/y:feat/y`, `git fetch --no-tags template 'refs/tags/template-v*:refs/tags/template-v*'`, `git fetch origin pull/5/head`, `git symbolic-ref --short -q HEAD`, `git -c core.quotepath=false log`, `git config --get core.bare`, `git branch -v main`, `git branch -ufork/x main`, `git branch -ufork/main main`, `git branch -D feat/x`, `git tag v1`, `git rev-parse --git-dir` |
| `AAAD` | `QQDD` | `pnpm install`, `pnpm rm left-pad`, `mise install`, `git worktree add --detach x origin/main`, `git worktree add ../x --force main`, `git replace`, `git replace -l`, `git replace --list`, `git bundle create x HEAD`, `git archive HEAD`, `git format-patch -1`, `declare -x FOO=1` |
| `AAAD` | `DDDD` | `git -C ../other-worktree log -1` |
| `ADDD` | `AADD` | `git push origin HEAD`, `git push -u origin claude/foo`, `git push origin main-old`, `git push origin feat/main`, `git push origin refs/tags/v1`, `git -C app-starter-tag push origin refs/tags/v1`, `git pull --ff-only origin main` |
| `ADDD` | `QQDD` | `git merge --ff-only origin/main`, `git merge --no-commit origin/main` |
| `QDDD` | `QQDD` | `pnpm format`, `git config core.pager x` |

### Decisions

- **Not by text, but by what git does.** The kit reads a destination as the app does (`canName`), so another spelling is one row and no extra rule.
- **A refusal with a route.** Every kit rule in the table above refuses, so that an unattended session goes on by the route. No rule there asks a question.
- **Not on the list:** what is outside D23. Each guard keeps its own rules for that.
- **One PR.** The two sides are small: the destinations and options of git in the kit and in the app, one list and one test. Apart, the list would have rows that wait.

## Acceptance criteria

"Every role" in this section is the main session, `developer` and `tester`.

- **guard-hard-core/AC-1** — Each row of `HARD_CORE` gives in each guard, for every role, exactly the verdict of the row, with its refusal id (kit) or rule number (app) among the reasons of the roles that the table names. A row without a `reason` also gives, in the kit and for every role, the main session too, the piece of text of its key. Another verdict fails with the command, the guard, the role and both verdicts. Test: `test/hooks/guard-hard-core.test.ts`
- **guard-hard-core/AC-2** — A row with a verdict other than `deny` names a key of `REASONS`; a row with only `deny` names none and has a `text`; every key of `REASONS` and `KIT_TEXTS` is used, and every value is a text that is not empty. Synthetic rows prove each fault: a difference without a reason, with an unknown one, a reason without a difference, an empty reason. Test: `test/hooks/guard-hard-core.test.ts`
- **guard-hard-core/AC-3** — The test reads the commands from the tables "The list, by category" and "The differences that stay" in this file, with category, verdicts, kit id, text key and app number, and from "Ordinary work" with both verdicts. The rows of `HARD_CORE` and `ORDINARY` with `spec` `guard-hard-core` are exactly those, each once: one that is missing or too many on either side fails with its text. Each category has at least one row that both guards refuse. A table that gives no command fails too, and so does a row with a `spec` outside `SPECS`, a name in `SPECS` without a row, or one without a file in `docs/template/specs/`. Test: `test/hooks/guard-hard-core.test.ts`
- **guard-hard-core/AC-4** — In the kit each row of `ORDINARY` gives, for the main session, `developer`, `tester` and `reviewer`, exactly its literal verdict. Test: `test/hooks/guard-hard-core.test.ts`
- **guard-hard-core/AC-5** — The same in the app. Test: `test/hooks/guard-hard-core.test.ts`
- **guard-hard-core/AC-6** — The texts of `KIT_TEXTS` are those of the kit table under "What each guard refuses", read from this file: of a text with `…` the longest piece without it. In the app the example of each table row gives that text, for every role, and `git archive -o ../x HEAD` gives #18. Test: `test/hooks/guard-hard-core.test.ts`
- **guard-hard-core/AC-7** — A row of `HARD_CORE` or `ORDINARY` that vanishes or changes against the base is a finding, as in `rolhek-leerpunten`/AC-14, until the owner lands a line in `test/hooks/dropped-rows.json`. Synthetic cases: a vanished row of each list, a row whose verdict went from `deny` to `ask`, a row with another `reason`, and a base without the file. Test: `test/hooks/dropped-rows.test.ts`
- **guard-hard-core/AC-8** — No tracked file outside `test/` holds the text `hard-core-rows`, except this spec and the docs under `docs/`; `.kit/starter.json` is not an exception. Test: `test/hooks/guard-hard-core.test.ts`
- **guard-hard-core/AC-9** — Further spellings that must be refused stand in a test file of their own, each with the branch it is judged on and a literal verdict per guard for every role, and with the text (kit) or the rule number (app) of the rule it stands for, so that another refusal does not hide a fault. Each part of a rule in the kit and app tables and in "How both guards read git" has at least one form that turns red when that part goes: each option, each shortened, attached and clustered way to write it, each spelling of a name, capitals, and each branch (`main`, empty, `HEAD`). A part that a row of `HARD_CORE` already covers needs no second form. Test: `test/hooks/guard-hard-core-forms.test.ts`
- **guard-hard-core/AC-10** — The same file holds the accepted side, with a literal verdict per guard: for each exception in those rules at least one command that turns stricter when the exception goes. At least: a start point `origin/main` behind a name, listing and setting an upstream, a value of an option, `HEAD:feat/y` on `main` and on an unknown branch, `git worktree add -b` with another name, `git symbolic-ref -m x HEAD`, a delete next to `-f`, `git bundle create -`, and each global option of git that rule 5 names. Test: `test/hooks/guard-hard-core-forms.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| `git fetch origin +refs/heads/main:refs/remotes/origin/main` | Refused when typed, in both. Scripts of the kit use it inside a program (`scripts/cloud-setup.sh`, `rails/hooks/lib/workflow.mjs`), where no guard looks. Typed, `git fetch origin main` does the same | n/a |
| `git commit -m --no-ver`, `git grep -e --no-ver`, `git log --grep --no-ver` | Refused in both, although the word is a text here, as for the whole word `--no-verify`. Accepted false positive (R-ROLE-11, OV-1); put a commit text in a file, search with the Grep tool | n/a |
| `git --git-dir=.git status` | Refused, although it names this repository; run `git status` | n/a |
| A capital in the name of `main` (`git push origin Main`, `git branch -D Main`) | Refused in both, because some file systems do not tell them apart | n/a |
| A push of the current branch on a detached `HEAD`, or in a repository without a commit | Refused in both: the branch is unknown. Switch to a branch, or name the destination (`git push origin HEAD:feat/y`) | n/a |

## Also affects

- **Code, kit:** `rails/hooks/lib/role-gate.mjs` (`gitForbidden`, `pushesMain`, `movesTrustedBase`, `deletesMain`, `GIT_ENV`, `forbidden`), `rails/hooks/lib/shell.mjs` (`gitSubcommand` reads the value of `--config-env` and the global options of rule 5), `rails/hooks/lib/fresh-main.mjs` (`newBranchStart`: a force counts next to every other option) and `rails/hooks/lib/self-loading.mjs` (`schrijfWoorden`). In `schrijfWoorden` the attached value of `-o` needs two changes: `git archive` goes through the branch for writing subcommands, where every word counts as it stands, and `git format-patch` through the branch for reading ones, which looks for the values of options. The other callers of `gitSubcommand` and `newBranchStart` keep their result; the review checks them.
- **Code, app:** `starter/hooks/guard.mjs` (`refMoves`, `givenNames`, `pushRule`, `programTargets`, `branchTouchesMain`, and `checkGit`, which gives `git worktree add` to `resetsMain` too). For `git worktree add` only `-B` counts there: `--force` is an option of its own, no shortened `--force-create`, and there is no `-C`.
- **Other PRs:** #1849 (`launcherPlan` and `notAllowed` in the app) and #1850 (the options of an in-place edit in `rails/hooks/lib/shell.mjs`) land first. This spec does not touch the functions they change.
- **Living specs, changed in the same PR:**
  - `rolhek-vooraf`/AC-3 (`docs/template/specs/rolhek-vooraf.md`): "git with `--work-tree`/`--git-dir`" leaves the list of what is `deny` for a subagent and `ask` for the main session. In its place: "git with `--work-tree` or `--git-dir` is `deny` for every role, also when it only reads (spec `guard-hard-core`)". The rest of AC-3 stays, `git sparse-checkout` and a writing command after a `cd` to an unknown directory included.
  - `rolhek-leerpunten`/AC-13 (`docs/template/specs/rolhek-leerpunten-bundel.md`): the values of `corpus` are `BASISSEN`, `TOEGESTAAN`, `COMMENTAAR_RIJEN`, `PADCORPUS`, `HARD_CORE`, `ORDINARY`, or `guard.test.ts:` with a name. AC-14: "the four corpora give no finding" becomes "no corpus gives a finding". AC-15: "one of the four corpora" becomes "one of the corpora of AC-13, except `guard.test.ts:`".
- **Tests that are there:** none changes in what it expects. `test/hooks/dropped-rows.ts` gets the two lists (one line in `CORPUS_MODULES`, two names in the pattern of `ENTRY`; `readRow` stays) and `test/hooks/dropped-rows.test.ts` the cases of AC-7. `test/hooks/role-gate-self-loading.test.ts` expects a refusal of `--work-tree` for the developer, and keeps it. `test/hooks/role-gate-lost-refusals.test.ts`, "a push to main behind an option of git with its own value", keeps its commands and verdict and also gets a check on the reason (`push to main is forbidden`), because `--git-dir` and `--work-tree` are refused on their own. `verdict()` in `test/hooks/role-gate-fresh-main.test.ts` returns only `allow`, `ask` or `deny`, no reasons, so an extra reason does not turn `refused: $name` red. A test that turns red is a stop, not a change.
- **Docs in the same PR:**
  - `docs/framework.md`: R-ROLE-10 and R-ROLE-11, as in OV-1;
  - `docs/operations/gate-limits.md`: in the paragraph on the trusted base also `main`, `--git-dir`, `--work-tree` and `GIT_COMMON_DIR`, each with its route;
  - `docs/plans/backlog/starter-design.md` §1b: rows #5, #6 and #7 follow the app table of this spec, with the date of the owner's yes;
  - `docs/plans/backlog/framework-refactor-tickets/94-shared-guard-core.md`: the boxes of piece 1 that this PR meets;
  - a fragment in `docs/template-changelog.d/`, `kind: changed`, with `### When updating`: the guard comes with the kit, nothing to do.
- **Checks:** `pnpm ratchet` (AC coverage and docs), `pnpm check:roadmap`, `test/rails/guard-imports.test.ts`. Not touched: `check:migrations`, `check:secdef`, `test:db`, policies, `test/security/app/resources.ts`; no permission, so no test per forbidden role.

## Out of scope

- Code that both guards share, and one reader for both (pieces 2 to 4).
- What #1849 and #1850 change.
- The permission lists and the sandbox settings.
- Whether a kit rule can go (piece 5).

## Test plan

1. After both other PRs on the guards have landed: a fresh `main`. The tester writes the list and the tests from the tables of this spec. The tester measures every row in both guards and per role; what the tables get wrong goes to the main session, not into the test as it is.
2. Red before the build, each on an `expect`. The numbers and the commands go to the main session, not into the PR.
3. The one-off comparison, with a script in `$TMPDIR` that runs no command: the guards of `main` and of this branch get every command text from `test/hooks`, `test/starter`, `docs/operations`, `.claude/skills`, `.claude/agents` and the skills, agents and docs under `starter/`, plus `HARD_CORE` and `ORDINARY`, per role. A looser verdict is a stop, until it follows from a rule of this spec and the owner has seen it. Each stricter one is explained by a rule of this spec, or it is a fault. The outcome goes to the main session; the PR names each looser one with its rule.
4. Real git, in the cage (`inKooi`), in a repository made for it: the tester runs each spelling of the list that leans on how git reads its options and looks at what it did. At least: `git branch -f -v main x`, `-vf`, `-fv` and `-ft` really reset the branch, `-mf` and `-Dq` really rename and delete it, `git worktree add -B main ../x x` resets it, and the shortened and attached options (`--no-ver`, `--mir`, `--mov`, `-o.git/x`, `-ko`) do what the long ones do. A spelling that git does not carry out goes to the main session before the build goes on. The same for the spellings of AC-9 that lean on git. This is a step of the PR, not a test in CI.
5. The tester breaks each part of a rule once, in memory or in a copy, and looks which form turns red. A part that nothing notices gets a form. The outcome goes to the main session.
6. While building: `pnpm exec vitest run` on `test/hooks/guard-hard-core.test.ts`, `test/hooks/guard-hard-core-forms.test.ts`, `test/hooks/role-gate-lost-refusals.test.ts`, `test/hooks/dropped-rows.test.ts`, `test/hooks/gate-launchers.test.ts`, `test/hooks/role-gate-attack-corpus.test.ts`, `test/hooks/role-gate-git-config.test.ts`, `test/hooks/role-gate-fresh-main.test.ts`, `test/hooks/role-gate-self-loading.test.ts`, `test/hooks/cleanup-git.test.ts`, `test/hooks/shell-reader-differential.test.ts`, `test/scripts/english-strings-k.test.ts` (withdrawn) and `test/starter`; then `pnpm ratchet`.
7. Two extra readers, the `reviewer` and the skill `security-review` look at the exact head; the owner lands the PR.

## Open questions

Both answered with yes by the owner on 27 December 2026.

- **OV-1** — R-ROLE-10 says that the check beforehand gets no new rule per program. Does it get the clause "except for the list of what both guards must refuse (spec `guard-hard-core`), where a row may need one"? And does R-ROLE-11 name as accepted false positives a shortened `--no-verify` as a text (`git commit -m --no-ver`, `git grep -e --no-ver`, `git log --grep --no-ver`) and `--git-dir` of the own repository? Recommendation: yes; the rules follow from D54, and without the clause the framework contradicts the build.
- **OV-2** — Do the differences in "The differences that stay" stay? Recommendation: yes; each is an earlier decision of the owner, a test that expects it, or the way of working of that guard, and the table says which.
