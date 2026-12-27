---
status: approved
namespace: starter-guard-commands
---

# The guard of an app: what a command starts and works on

## Goal

The guard of an app (`starter/hooks/guard.mjs`) judges commands by what they start or work on: a commit or push by the files that decide what the git hooks start, `xargs` by where its names and values come from, a repo script by the name it has in `package.json`, and `sed` and the programs that copy, move and link by their options in every form.

Route: ultra (safeguards, an owner path). The tester writes the tests first; the owner lands the PR. What the guard is: `docs/plans/backlog/starter-design.md` §1.

## Roles and who sees what

| Part | Rule | Main session, `developer`, `architect`, other agents | `tester` | `reviewer` |
|---|---|---|---|---|
| A | commit or push while a file behind the git hooks differs (#35) | ask | ask on a commit it may make; the rest stays refused (#17) | stays refused (#20) |
| A | commit or push behind, or at the same time as, a command on the same line that is not on the free list (#35) | deny | deny | deny |
| A | `fetch`, `pull` or `push` whose destination can be `main` or `origin/main` (#6) | deny | deny | deny |
| B | `xargs` with a program, without a known list in front of it (#1, #18) | deny | stays refused (#17) | stays refused (#20) |
| C | a repo script whose `pnpm` name asks | ask | stays refused (#17) | stays refused (#20) |

A refusal wins over a question. An unattended session gets no yes on an ask, so it stops there and reports it.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route.

## Integration

n/a — no external service. The guard reads the text of a command, files of the worktree and the local git repository; it uses no network.

## Copy the shape of

n/a for `docs/gouden-pad.md` — no app code. Shapes in this repository:

- `starter/hooks/guard.mjs` — section 6c: `START_FILES`, `startFilesOf`, `isStartFile`, `plainBytes`, `asOnMain`, and `lesson` as an optional function of `Env` that `realEnv` fills
- `test/starter/guard-lesson.test.ts` — a fake environment for the text of commands, and a real git repository through the entry point for the comparison
- `test/starter/guard.test.ts` — tables of commands per verdict

## Reuse and UX

The only code file is `starter/hooks/guard.mjs`. No new dependency. `decide(payload, base)` keeps its signature. Functions: at most 60 lines, 3 parameters, depth 3.

New optional parts; without them a caller gets the verdicts it had:

| Type | Field | Holds |
|---|---|---|
| `Env` | `hooks?: (cwd: string) => { root: string, files: () => string[], differs: () => string[] \| null }` | part A, for the worktree of that folder: its root, the paths of the list that exist, and the names of what differs; empty when nothing does, `null` when it cannot be compared. `realEnv` always sets it; it computes once per worktree, and only when a commit or push asks for it |
| `Env` | `scripts?: () => Record<string, string> \| null` | part C: `scripts` of `package.json` in the root, empty when the file has none, `null` when the file cannot be read as a JSON object. `realEnv` always sets it |
| `Segment`, `Cmd` | the redirects as written, also a here-document, `<&3` and `2>&1`; and the option words that stood behind `xargs` | part B |

### Part A: what a commit or push starts (new row #35, ask and deny)

`git commit` and `git push` start the git hooks of `starter/lefthook.yml`. The guard asks before these two commands when a file of the list below differs from the trusted state. For simplicity every form counts, also `--dry-run`, behind a wrapper or launcher, and after `cd` and `-C`. No other git command counts.

**The list.** Paths are relative to the root of the worktree in which the git command works.

| Files | Place | Compared |
|---|---|---|
| `lefthook.*`, `.lefthook.*`, `lefthook-local.*`, `.lefthook-local.*`, `.config/lefthook.*`, `.config/lefthook-local.*` | fixed | bytes |
| `START_FILES` of section 6c (`pnpm` and `mise`), the same constant | fixed | bytes |
| `scripts/kit/commit-msg.mjs`, `scripts/kit/main-achterstand.mjs`, `scripts/kit/betterleaks.toml`, `rails/eslint/klassen-kit.mjs` | fixed | bytes |
| `node_modules/.bin/` with `gh`, `git`, `node`, `sh` or `bash` | fixed | differs as soon as one is there |
| `package.json` in the root | fixed | the top-level key `prettier`, and the scripts `lint`, `typecheck` and `test:unit`, each with its `pre` and `post` form: the value of each, or that there is none |
| `eslint.config.` with `js`, `mjs`, `cjs`, `ts`, `mts` or `cts` | every folder | bytes |
| `.prettierrc`, `.prettierrc.` with `json`, `yml`, `yaml`, `json5`, `toml`, `js`, `mjs`, `cjs`, `ts`, `mts` or `cts`, and `prettier.config.` with `js`, `mjs`, `cjs`, `ts`, `mts` or `cts` | every folder | bytes |
| `package.yaml` | every folder | bytes |
| `package.json` below the root | every folder | the top-level key `prettier`, or that there is none |

- ESLint and Prettier look from the checked file upwards, so their files count in every folder; in a folder `node_modules` only when git tracks them.
- A file with a fixed place is looked up in the file system, and links are followed, as `startFilesOf` does. So a file that appears behind a folder that is a link counts too. The files of every folder come from git: tracked, untracked and ignored.
- The list holds what exists in the worktree, in the index or in the trusted state. A file that exists on one side only differs.
- **Two versions count: that in the worktree and that in the index**, because lefthook runs the hooks of a commit on the staged version. Both have to equal the trusted state. An entry in the index that is not merged, or is no regular file, differs.
- Equal bytes means: a regular file on both sides, in the worktree reached through no link, with the same bytes.
- A `package.json` that is not there counts as one without the key and without the scripts. One that is no regular file or no JSON object is compared by bytes.

**Two trusted states.** `refs/remotes/origin/main`, and the merge-base of `HEAD` with it, so that a branch does not ask because `main` moved on. The guard does not ask when the whole list, in the worktree and in the index, equals the one, or all of it equals the other. Otherwise it names what differs from the merge-base, or from `origin/main` when there is no merge-base.

**No comparison.** When git cannot list the files, or a file or folder with a fixed place cannot be read for another reason than that it is not there (a link that points to itself, no right to read), there is no comparison and the guard asks.

| Situation | Verdict on the commands below |
|---|---|
| Changes only in `src/`, `test/`, `e2e/`, `db/`, `docs/` and files that are not on the list; in `package.json` the dependencies, the version or a script that is not on the list | as without this rule |
| A new `package.json` in a subfolder, without the key `prettier` | as without this rule |
| The branch is behind `main`, and `main` changed a file of the list since then | as without this rule |
| `main` was merged into the branch, committed or not yet, and the files are those of `main` | as without this rule |
| One file of the list is changed, new, removed or a link, in the worktree or in the index | ask |
| One file equals only `origin/main` and another only the merge-base | ask |
| There is no `origin/main`, git cannot list the files, or a fixed place cannot be read | ask |

| Verdict | Commands |
|---|---|
| Ask, when a file differs | `git commit -m x`, `git commit -F msg.txt`, `git commit --amend --no-edit`, `git commit --dry-run`, `git push origin HEAD`, `git push`, `git push -u origin feat/x`, `git push --dry-run origin HEAD`, `git -C src commit -m x`, `cd src && git commit -m x`, `git --no-pager commit -m x`, `git add -A && git commit -m x`, `timeout 60 git commit -m x`, `nice git push origin HEAD`, `pnpm exec git commit -m x`, `mise exec node@22 -- git push origin HEAD`, and as `tester` `git commit -m "test: x" test/a.test.ts` |
| Refused, when a file differs | `git commit --no-verify -m x`, `git push origin main`, `git push --force origin feat/x`, `git -C ../other commit -m x`, as `tester` `git commit -m x src/x.ts` and `git push origin HEAD`, as `reviewer` `git commit -m x` |
| Stays allowed, when a file differs | `git status`, `git add -A`, `git diff`, `git stash`, `git pull`, `git rebase origin/main`, `git fetch origin main`, `git log --grep "git commit"` |
| Stays allowed, when nothing differs | every command of the first row |

**One line, one comparison.** The guard compares before the line runs. So on a line with a commit or push, every other command that runs before it, or possibly at the same time, has to be on the **free list** below. If one is not, the commit or push is refused.

- A later command is free when it starts after the commit or push has ended: `&&`, `||`, `;` or a line break stands between them, and no `&`, `(` or `)`. One in the same pipeline (only `|` or `|&` between them) is judged as an earlier one, and so is one behind a `&`, `(` or `)`. Behind `setsid` every later command is judged too, because it need not wait.
- A wrapper or launcher is judged by what it starts. The redirects of every command count, also those of the commit or push itself and of a wrapper or launcher in front of it.
- A command that is free keeps the verdict that every other rule gives it.

| Free | Which |
|---|---|
| Folder | `cd` |
| `git`, reading | `status`, `diff`, `log`, `show`, `rev-parse`, `ls-files`, `grep`, `blame`, `ls-tree`, `show-ref`, `rev-list`, `describe`, `merge-base`, `ls-remote`; `remote -v`; `branch` alone or with `--show-current`, `-a`, `-r`, `-v` or `-vv` |
| `git`, other | `add`, `commit`, `push`; `fetch` without `-u` and `--update-head-ok`, also in a bundle or by a unique start of the long name; `switch -c <name>` and `checkout -b <name>` with nothing behind the name |
| Readers | `PLAIN` and `SMALL` of section 6b and `sleep`; `find` only without an action that deletes, writes or starts a program (`-delete`, `-exec`, `-execdir`, `-ok`, `-okdir`, `-fprint`, `-fprint0`, `-fprintf`, `-fls`) |
| Checks | a script that `scriptPlan` lets pass (`SAFE_SCRIPT`, no other words), and a tool of `DEV_TOOLS` with only options that its table lets pass; `tsc` only with `--noEmit` |
| Writers | the table below, and the redirects of a free command or of a line part without a program; an assignment alone is free, and the rule on its name stays |

A writer is free when all of this holds:

1. Its sources and targets are literal: no glob, for `git` also no quoted one and no backslash, and no `$` but a leading `$TMPDIR`.
2. It has only the options of its row. Short ones may be bundled, `--` passes, and a long name that the row does not name does not.
3. No target (`writeReaches`, which holds the redirects) is a path of the list, or a folder above a fixed place or above a file of the list that exists. The path counts as typed and by its real path (part D, "Paths"). For `cp`, `mv` and `git mv`, `<target>/<last part of the source>` counts too, whether or not the target is a folder now.

| Writer | Options that pass |
|---|---|
| `cp` | `-f`, `-i`, `-n`, `-p`, `-u`, `-v`, and `-t` or `--target-directory` with its folder; no source is a folder or a link |
| `mv` | `-f`, `-i`, `-n`, `-u`, `-v`, and `-t` or `--target-directory` with its folder; no source is a folder or a link |
| `git mv` | `-f`, `-k`, `-n`, `-v`; no source is a folder or a link |
| `rm`, `git rm`, `mkdir`, `touch`, `tee` | all; `rm -r` of a folder that holds nothing of the list is free |
| `sed` | all but in-place with a suffix (`-i.bak`, `--in-place=.bak`, and `-i .bak` with a word that starts with a `.` and holds no `/`) and `-I`; only when the guard reads its script to the end |

All else is refused there, among it `gh`, `node`, a shell, `ln`, `pnpm install`, an archive, a program the guard does not know and every other `git` command. This holds whether a file differs or not, and only when `env.hooks` is there. The way on is two calls.

| Verdict | Commands |
|---|---|
| Refused: a call of its own | `cp x lefthook.yml && git commit -m x`, `cp x lefthook.yml && git add lefthook.yml && git commit -m x`, `echo x > lefthook.yml && git commit -m x`, `mv x eslint.config.js && git commit -m x`, `cp x src/eslint.config.js && git push origin HEAD`, `rm lefthook.yml; git commit -m x`, `sed -i s/a/b/ package.json && git commit -m x`, `tee mise.toml < x && git commit -m x`, `git rm lefthook.yml && git commit -m x`, `git mv a lefthook.yml && git commit -m x`, `mv src src2 && git commit -m x` and `git mv src src2 && git commit -m x` (`src` is a folder), `cp x link/commit-msg.mjs && git commit -m x` (`link` points to `scripts/kit`), as `tester` `cp x test/eslint.config.js && git commit -m x test/a.test.ts`, `ln -s a node_modules/.bin/git && git commit -m x`, `ln -s a .config && git commit -m x`, `cd scripts && cp ../x kit/commit-msg.mjs && git commit -m x`, `timeout 5 cp x lefthook.yml && git commit -m x`, `pnpm exec cp x lefthook.yml && git commit -m x`, `cp -r x scripts && git commit -m x`, `cp -r x src && git commit -m x`, `tar -xf x.tar && git commit -m x`, `git switch main && git commit -m x`, `git switch -c feat/y origin/main && git commit -m x`, `git checkout -b feat/y main && git commit -m x`, `git checkout -- a.ts && git commit -m x`, `git restore --staged a.ts && git commit -m x`, `git stash && git commit -m x`, `git reset HEAD~1 && git commit -m x`, `git pull && git push origin HEAD`, `git rebase origin/main && git push origin HEAD`, `git merge --no-commit origin/main && git commit -F m`, `git cherry-pick a && git push`, `git revert a && git push`, `git apply p && git commit -m x` |
| Refused too: not on the free list | `gh pr checkout 12 && git commit -m x`, `gh run download 1 && git commit -m x`, `gh pr view 12 && git push origin HEAD` (one rule for all of `gh`), `node scripts/x.mjs && git commit -m x`, `bash scripts/check-snapshot.sh && git commit -m x`, `pnpm install && git commit -m x`, `pnpm add zod && git commit -m x`, `pnpm lint --fix && git commit -m x`, `npx prettier --write . && git commit -m x`, `python x && git commit -m x`, `mv /tmp/cla* test/ && git commit -m x`, `mv src/*.ts test/ && git commit -m x`, `cp $X src/b.ts && git commit -m x`, `ln -s a b && git commit -m x`, `chmod +x a && git commit -m x`, `rsync a b && git commit -m x`, `git branch -f feat/y && git commit -m x`, `git config user.name x && git commit -m x`, `git fetch -u origin feat/x:feat/x && git commit -m x`, `find src -name x -exec cat {} \; && git commit -m x`, `find $X && git commit -m x`, `pnpm exec eslint $X && git commit -m x`, `tsc -p x.json && git commit -m x`, `tsc --noEmit --noEmit false -p x.json && git commit -m x`, `tsc --noEmit @args && git commit -m x` |
| Refused too: a writer | `mv link l2 && git commit -m x`, `cp -P link l2 && git commit -m x`, `cd src && cp --parents scripts/kit/commit-msg.mjs .. && git commit -m x`, `cp -b x src/a.ts && git commit -m x`, `cp --t=scripts/kit x/commit-msg.mjs && git commit -m x`, `sed -i.yml s/a/b/ lefthook && git commit -m x`, `sed -f s.sed src/a.ts && git commit -m x`, `cp x link/../kit/commit-msg.mjs && git commit -m x`, `git -C link/.. rm kit/commit-msg.mjs && git commit -m x`, `mkdir -p src/n && cp src/m/.prettierrc src/n && git commit -m x`, `mkdir -p src/n && mv $TMPDIR/.prettierrc src/n && git commit -m x`, `git rm --cached '*.yml' && git commit -m x`, `sed -i .yml -e s/a/b/ lefthook && git commit -m x`, `sed -I s/a/b/ src/a.ts && git commit -m x`, `sed -nfx.sed src/a.ts && git commit -m x`, `git rm 'lefthoo\k.yml' && git commit -m x`, `mkdir -p newsub/a && cp x lefthook.yml && git -C newsub commit -m x`, `git -C src status > lefthook.yml && git commit -m x`, `echo x > gone && git commit -m x` (`gone` is a link to `lefthook-local.yml`, which is not there), and `rm -rf src && git commit -m x` when `src/eslint.config.js` (example) is there |
| Refused too: at the same time, or a redirect of the command itself | `git commit -m x \| cp x lefthook.yml`, `git commit -m x \|& tee lefthook.yml`, `git commit -m x & cp x lefthook.yml`, `(git commit -m x) & cp x lefthook.yml`, `(git commit -m x); cp x lefthook.yml`, `git commit -m x && true & cp x lefthook.yml`, `git push origin HEAD \| node scripts/x.mjs`, `git commit -m x && cp x lefthook.yml && git push origin HEAD` (for the push), `setsid -f git commit -m x; cp x lefthook.yml`, `setsid git commit -m x && cp x lefthook.yml`, `git commit -m x > lefthook.yml`, `timeout 5 git commit -m x > lefthook.yml`, `pnpm exec git commit -m x > lefthook.yml` |
| Stays allowed, when nothing differs: one line | `git status && git commit -m x`, `git diff && git commit -m x`, `git fetch origin main && git push origin HEAD`, `git commit -m x && git push origin HEAD`, `git switch -c feat/y && git commit -m x`, `git checkout -b feat/y && git commit -m x`, `git commit -m x && git switch main`, `git push origin HEAD && cp x lefthook.yml`, `mkdir -p src/a && git commit -m x`, `rm -rf dist && git commit -m x`, `cp a.ts src/b.ts && git add src/b.ts && git commit -m x`, `mv src/a.ts src/b.ts && git commit -m x`, `git mv src/a.ts src/b.ts && git commit -m x`, `pnpm lint && git commit -m x`, `pnpm test:unit && git commit -m x`, and `cat > .pr-text/m <<'EOF' && git commit -F .pr-text/m` with its text |
| Stays allowed, when nothing differs: more on one line | `git add a.ts; git commit -m x`, `git add a.ts` and `git commit -m x` on two lines, `git commit -m x \| tail -5`, `git commit -m x 2>&1 \| tail -5`, `git push origin HEAD > $TMPDIR/log`, `git switch -c feat/y && git add -A && git commit -m x && git push -u origin feat/y`, `git branch --show-current && git commit -m x`, `cd src && git add a.ts && git commit -m x`, `grep -rn foo src && git commit -m x`, `find src -name x && git commit -m x`, `git diff --stat \| cat && git commit -m x`, `sleep 1 && git push origin HEAD`, `pnpm exec eslint src && git commit -m x`, `tsc --noEmit && git commit -m x`, `sed -i -e s/a/b/ src/a.ts && git commit -m x`, `npx prettier --check . && git commit -m x`, `git ls-files \| xargs eslint && git commit -m x`, `sed -i s/a/b/ src/a.ts && git commit -m x`, `touch src/c.ts && git commit -m x`, `cp a.ts src && git commit -m x`, `git push -u origin feat/x && gh pr create --fill`, `git push -u origin feat/x 2>&1 \| tail -3 && gh pr create --fill`, `git remote -v && git push origin HEAD`, `git branch -vv && git commit -m x`, `NODE_ENV=test; git commit -m x`, `git commit -m x \|\| cp x lefthook.yml` |
| Asks, as before: the name of the variable | `MSG=x; git commit -m y` |

In these rows, `link` is a link to `scripts/kit`, and `\|` is a `|`: the backslash is Markdown.

**The trusted base (existing row #6).** The comparison rests on `refs/remotes/origin/main`, so `git fetch`, `git pull` and `git push` do not write it, nor the local `main`. The destination of a refspec counts:

- in every spelling that git completes to one of the two: `main`, `heads/main`, `refs/heads/main`, `origin/main`, `remotes/origin/main`, `refs/remotes/origin/main`, with or without `+` and without regard to case; for `push` the three of `origin/main` (those of `main` have #7). `refs/remotes/origin/HEAD` points to `origin/main`, so it counts too: `origin`, `origin/HEAD`, and both behind `remotes/` and `refs/remotes/`;
- with a `*`, when the pattern can match one of the two. The one exception is remote `origin` with exactly `refs/heads/*:refs/remotes/origin/*`, with or without `+`, and in front of it only flags and `--depth=<n>`;
- `--refmap` and `--stdin` are refused with every value, by every start of the name from `--ref` and `--std`: they give refspecs in another place.

| Verdict | Commands |
|---|---|
| Refused, with the text of #6 | `git fetch origin 'refs/heads/*:refs/heads/*'`, `git fetch origin 'refs/heads/m*:refs/heads/m*'`, `git fetch origin 'refs/pull/*/head:refs/remotes/origin/*'`, `git fetch up '+refs/heads/*:refs/remotes/origin/*'`, `git pull origin 'refs/heads/*:refs/heads/*'`, `git fetch origin x:heads/main`, `git fetch origin +x:remotes/origin/main`, `git fetch --refmap=x:refs/remotes/origin/main origin x`, `git fetch --refm '+refs/heads/*:refs/remotes/origin/*' up x`, `git fetch --stdin origin`, `git push . x:refs/remotes/origin/main`, `git push . x:origin/main`, `git fetch origin x:refs/remotes/origin/HEAD`, `git push . HEAD:refs/remotes/origin/HEAD`, `git push . x:origin`, `git fetch origin x:refs/remotes/origin/Main`, `git pull --ref=x:refs/remotes/origin/main origin x`, `git fetch -o origin up '+refs/heads/*:refs/remotes/origin/*'` |
| Stays allowed | `git fetch origin 'refs/heads/*:refs/remotes/origin/*'`, `git fetch origin '+refs/heads/*:refs/remotes/origin/*'`, `git fetch up '+refs/heads/*:refs/remotes/up/*'`, `git fetch origin 'refs/heads/feat/*:refs/heads/feat/*'`, `git fetch origin main`, `git fetch origin feat/x:feat/x`, `git fetch --prune origin`, `git fetch --depth=1 origin '+refs/heads/*:refs/remotes/origin/*'`, `git fetch --unshallow origin '+refs/heads/*:refs/remotes/origin/*'`, `git push origin HEAD:feat/x` |

**Options of `git`.** The guard reads a long option of `git` by every start from its first letter on (`--m` for `--mirror`), as git does. A key `trailer.*` in `-c` or `git config` asks like the other keys that start a program (#4). In a path, a backslash counts as a pattern, as `*` does.

| Verdict | Commands |
|---|---|
| Refused (#12) | `git ls-remote --u='sh x.sh' .`, `git push --e='sh x.sh' . HEAD:refs/heads/y` |
| Refused (#7) | `git push --m origin` |
| Refused (#16) | `git rm 'db/migrations/0001\_init.sql'` (a committed migration) |
| Asks (#4) | `git -c trailer.x.command='sh x.sh' commit --trailer x=1 -m m` |

### Part B: what `xargs` gets (rows #1 and #18, deny)

A program under `xargs` works on the names or values in its input. The guard lets it through only when the line shows that they come from a list of files or stand there literally. This holds for every program under `xargs`, and beside the refusals that exist for `git`, `gh`, a shell and a writer there. `xargs` without a program prints: its verdict stays as it was, and it is no source.

**`xargs` with a program passes only when all of this holds:**

1. It stands outside parentheses, directly behind a plain `|`, and the command before that `|` is a source, or a filter that itself stands so behind a source or filter.
2. It has no `<`, `<<`, `<<-`, `<<<`, `<&` or `<>`, with or without a number in front.
3. Its options are in its option table, without `-a`, `--arg-file`, `-d`, `--delimiter` and `--replace`. With `-I X` or `-IX` a word with `X` in it passes only when `X` is the whole word or the whole last part after a `/`, and never as the program.
4. It does not stand behind a launcher (`pnpm exec xargs …`). A wrapper (`timeout 5 xargs …`) is fine.
5. No command on the line is an `exec` without a program: that only moves the input or output of the shell.

**A launcher under `xargs`** (`pnpm exec`, `npx`, `mise exec`, also one behind another or behind a wrapper) counts as a wrapper: the program behind it is judged, with the same text, as if it stood directly under `xargs`, and the words of the launcher are no place for the word of `-I`. A launcher without a program behind it keeps its question.

**Sources and filters.** They have no wrapper, launcher or assignment, no redirect but one to `/dev/null`, and only the options named here; short ones may be bundled, and `--` passes. The value of an option is attached, behind `=` or the next word, whatever that word starts with (`-g '*.ts'`, `-size -5k`).

| Source | Needs | Other options that pass |
|---|---|---|
| `git ls-files` | — | `-z`, `-c`, `--cached`, `-m`, `--modified`, `--exclude-standard`, `--full-name`; `-o` and `--others` together with `--exclude-standard` |
| `git diff` | `--name-only` | `-z`, `--cached`, `--staged`, `--diff-filter` |
| `git grep` | `-l` or `--files-with-matches` | `-i`, `-w`, `-v`, `-n`, `-E`, `-F`, `-P`, `-e`, `-z` |
| `grep` | `-l` or `--files-with-matches` | `-r`, `-R`, `-i`, `-w`, `-x`, `-v`, `-n`, `-H`, `-h`, `-s`, `-E`, `-F`, `-P`, `-e`, `-Z`, `--null`, `--include`, `--exclude`, `--exclude-dir` |
| `rg` | `-l`, `--files-with-matches` or `--files` | `-i`, `-S`, `-s`, `-w`, `-x`, `-v`, `-n`, `-F`, `-P`, `-e`, `-g`, `--glob`, `-t`, `--type`, `-T`, `--type-not`, `-0`, `--null`, `--hidden` |
| `ls` | — | `-1`, `-a`, `-A`, `-d`, `-t`, `-r`, `-S` |
| `find` | — | `-name`, `-iname`, `-path`, `-ipath`, `-type`, `-maxdepth`, `-mindepth`, `-not`, `!`, `-o`, `-a`, `-prune`, `-print`, `-print0`, `-newer`, `-mtime`, `-mmin`, `-size`, `-empty`, and `(` and `)` when quoted or escaped |
| `echo` | one word or more, each only of `A-Z a-z 0-9 _ . / @ + , : -` and not starting with `-` | none |

| Filter | Passes with |
|---|---|
| `grep`, `rg` | one pattern, as a word or behind one or more `-e`, and no file; `-v`, `-i`, `-w`, `-x`, `-E`, `-F`, `-P` |
| `head`, `tail` | nothing, `-<n>`, `-n <n>` or `-n<n>`; no file |

- Before the subcommand of `git` only `-C <dir>` and `--no-pager` pass.
- `grep`, `rg` and `ls` are a source under `xargs` too; `echo` is not. Their own input is judged first.
- **A `$`** counts only where bash fills in a variable; then the source or filter does not pass. A `$` at the end of a pattern is text: `'\.ts$'` and `"\.ts$"` pass.
- **An unquoted glob or brace list** passes in a path of `ls`, `grep`, `rg` and `find`, and in the value of `--include`, `--exclude`, `--exclude-dir`, `-g` and `--glob`. Elsewhere it does not pass, also not in a pattern of a filter. For `git` it stays refused, as in every `git` command (#12); quoted it passes.
- The names and words go through the check on secrets as before.

| Verdict | Commands |
|---|---|
| Refused: the source | `cat list.txt \| xargs cat`, `cat list.txt \| xargs grep foo`, `cat list.txt \| xargs wc -l`, `cat list.txt \| xargs eslint`, `cat list.txt \| xargs node scripts/x.mjs`, `cat list.txt \| xargs env cat`, `cat list.txt \| xargs echo`, `git log --format=%s \| xargs cat`, `git log --name-only \| xargs cat`, `git show HEAD:list.txt \| xargs cat`, `git ls-tree -r --name-only HEAD \| xargs cat`, `git diff \| xargs cat`, `git ls-files --format='%(path)x' \| xargs cat`, `git ls-files -s \| xargs cat`, `git ls-files -o \| xargs cat`, `git grep foo \| xargs cat`, `git -c core.quotePath=off ls-files \| xargs cat`, `grep foo src/a.ts \| xargs cat`, `grep -rL foo src \| xargs cat`, `grep -rl foo src --label=x \| xargs cat`, `grep -rl "$X" src \| xargs cat`, `rg foo \| xargs cat`, `rg -L foo \| xargs cat`, `rg -l foo -r x \| xargs cat`, `ls -la src \| xargs cat`, `ls -R src \| xargs cat`, `ls $X \| xargs cat`, `find . -name '*.ts' -printf '%f\n' \| xargs cat`, `find . -name '*.ts' -exec basename {} \; \| xargs cat`, `find . -name '*.ts' -ls \| xargs cat`, `find src -name *.ts \| xargs cat`, `timeout 5 git ls-files \| xargs cat`, `pnpm exec git ls-files \| xargs cat`, `A=1 git ls-files \| xargs cat` |
| Refused: literal names | `echo -n a.txt \| xargs cat`, `echo -e 'a\x2etxt' \| xargs cat`, `echo 'a\b' \| xargs cat`, `echo "a'b" \| xargs cat`, `echo $X \| xargs cat`, `echo src/*.ts \| xargs cat`, `echo \| xargs cat`, `printf '%s\n' a.txt \| xargs cat`, `git ls-files \| xargs echo \| xargs cat` |
| Refused: between source and `xargs` | `echo a.txt \| tr a b \| xargs cat`, `git ls-files \| cat \| xargs cat`, `git ls-files \| sort \| xargs cat`, `git ls-files \| uniq \| xargs cat`, `git ls-files \| sed s/a/b/ \| xargs cat`, `git ls-files \| cut -c2- \| xargs cat`, `git ls-files \| awk '{print $1}' \| xargs cat`, `git ls-files \| grep -o x \| xargs cat`, `git ls-files \| grep --only-matching x \| xargs cat`, `git ls-files \| grep x list.txt \| xargs cat`, `git ls-files \| grep "$X" \| xargs cat`, `git ls-files \| grep *.ts \| xargs cat`, `git ls-files \| rg -r y x \| xargs cat`, `git ls-files \| rg --replace y x \| xargs cat`, `git ls-files \| head -c 5 \| xargs cat`, `git ls-files \| head -n 5 list.txt \| xargs cat`, `cat list.txt \| xargs grep -l foo \| xargs cat`, `git ls-files \| xargs cat \| xargs cat`, `git ls-files \| xargs \| xargs cat` |
| Refused: how the input arrives | `xargs cat`, `xargs -n 1 cat`, `git status && xargs cat`, `xargs cat < list.txt`, `xargs cat <<< a.txt`, `xargs cat` with a here-document, `xargs -a list.txt cat`, `git ls-files \| xargs -a list.txt cat`, `git ls-files \| xargs -alist.txt cat`, `git ls-files \| xargs --arg-file=list.txt cat`, `git ls-files \| xargs cat < list.txt`, `git ls-files \| xargs cat <&3`, `git ls-files < list.txt \| xargs cat`, `git ls-files \| grep x < list.txt \| xargs cat`, `git ls-files 2>&1 \| xargs cat`, `git ls-files \|& xargs cat`, `(git ls-files) \| xargs cat`, `git ls-files \| (xargs cat)`, `(git ls-files \| xargs cat)`, `cat list.txt \| timeout 5 xargs cat`, `git ls-files \| pnpm exec xargs cat`, `pnpm exec xargs cat`, `mise exec node@22 -- xargs cat`, `exec < list.txt; xargs cat`, `exec 3< list.txt && git ls-files \| xargs cat` |
| Refused: the options of `xargs` | `echo v \| xargs -I{} cat .en{}`, `echo a \| xargs -I X cat src/X.ts`, `echo a \| xargs -I{} cat {}/b`, `echo a \| xargs -I{} {} x`, `git ls-files \| xargs --replace cat {}`, `git ls-files \| xargs --replace=X cat X`, `echo aXb \| xargs -d X cat`, `echo aXb \| xargs -dX cat`, `git ls-files \| xargs --delimiter='\n' cat` |
| Stays refused, with its own text | `echo / \| xargs rm -rf`, `echo a \| xargs git status`, `echo a \| xargs sh x`, `git ls-files \| xargs sed -n 1p`, `echo .env \| xargs cat`, `ls .env \| xargs cat`, `git ls-files src/*.ts \| xargs cat` |
| Refused: behind a launcher, with the text of the direct form | `git ls-files \| xargs pnpm exec rm -rf`, `git ls-files \| xargs npx rm`, `git ls-files \| xargs mise exec node@22 -- git push origin`, `git ls-files \| xargs pnpm exec gh pr view`, `git ls-files \| xargs pnpm exec sh x`, `git ls-files \| xargs pnpm exec sed -n 1p`, `git ls-files \| xargs pnpm exec timeout 5 rm`, `git ls-files \| xargs pnpm exec npx rm`, `git ls-files \| xargs timeout 5 pnpm exec rm`, `echo a \| xargs -I{} pnpm exec {} x`, `echo a \| xargs -I{} mise exec {} -- cat x` |
| Refused: more on how the input arrives | `git ls-files \| xargs cat <<< a.txt`, `git ls-files \| xargs cat <<EOF` and `git ls-files \| xargs cat <<-EOF` with a text, `git ls-files \| xargs cat <> list.txt`, `git ls-files \| xargs rg foo \| xargs cat`, `git ls-files \| xargs ls -la \| xargs cat` |
| Stays allowed: sources | `git ls-files \| xargs wc -l`, `git ls-files -z src \| xargs -0 cat`, `git ls-files 'src/*.ts' \| xargs cat`, `git ls-files -m \| xargs cat`, `git ls-files -o --exclude-standard \| xargs wc -l`, `git -C src ls-files \| xargs cat`, `git --no-pager ls-files \| xargs cat`, `git ls-files 2>/dev/null \| xargs wc -l`, `git diff --name-only origin/main...HEAD \| xargs wc -l`, `git diff --name-only --diff-filter=AM --cached -- src \| xargs cat`, `git diff --name-only \| xargs prettier --check`, `git diff --name-only \| xargs eslint`, `git grep -lE 'a\|b' -- src \| xargs grep -n c`, `grep -rl foo src \| xargs cat`, `grep -rl '\.ts$' src \| xargs cat`, `grep -rl "\.ts$" src \| xargs cat`, `grep -r --files-with-matches foo src \| xargs cat`, `grep -rl --include='*.ts' foo src \| xargs wc -l`, `grep -rl --include=*.ts foo src \| xargs wc -l`, `rg -l foo src \| xargs cat`, `rg --files -g '*.ts' \| xargs wc -l`, `rg --files -g *.ts \| xargs wc -l`, `rg -l0 foo \| xargs -0 cat`, `ls src/*.ts \| xargs wc -l`, `ls src/{a,b}.ts \| xargs wc -l`, `ls src \| xargs -I{} cat src/{}`, `find src -name '*.ts' -print0 \| xargs -0 grep -n foo`, `find src -type f -size -5k -not -path '*/x/*' \| xargs cat`, `find src \( -name '*.ts' -o -name '*.tsx' \) \| xargs wc -l`, `find src ! -name '*.ts' \| xargs cat`, `git ls-files \| xargs node scripts/x.mjs`, `cd src && git ls-files \| xargs cat`, `git status && git ls-files \| xargs wc -l` |
| Stays allowed: literal names | `echo a \| xargs cat`, `echo a \| xargs -n 1 cat`, `echo src/a.ts src/b.ts \| xargs wc -l`, `echo a@b,c:d+e \| xargs cat` |
| Stays allowed: filters | `git ls-files \| grep foo \| xargs cat`, `git ls-files \| grep '\.ts$' \| xargs cat`, `git ls-files \| grep "\.ts$" \| xargs cat`, `git ls-files \| grep -vE 'a\|b' \| xargs cat`, `git ls-files \| grep -e a -e b \| xargs cat`, `git ls-files \| rg -v foo \| xargs cat`, `git ls-files \| head \| xargs cat`, `git ls-files \| head -5 \| xargs cat`, `git ls-files \| head -n5 \| xargs cat`, `git ls-files \| tail -n +2 \| xargs cat`, `git ls-files \| grep foo \| head -3 \| xargs wc -l`, `git ls-files \| xargs grep -l foo \| xargs wc -l` |
| Stays allowed: `xargs` itself | `wc -l a.ts \| xargs`, `cat list.txt \| xargs`, `xargs`, `git ls-files \| xargs echo`, `git ls-files \| timeout 5 xargs cat`, `git ls-files \| xargs -P 4 -n 10 wc -l`, `git ls-files \| xargs -I{} cat {}`, `git ls-files \| xargs -I % cat ./%`, `git ls-files \| xargs cat 2>/dev/null \| head -5` |
| Stays allowed: more | `git ls-files \| xargs pnpm exec eslint`, `git ls-files \| xargs pnpm exec wc -l`, `git ls-files \| xargs npx prettier --check`, `git ls-files \| xargs rg -l foo \| xargs cat`, `git ls-files \| xargs ls \| xargs cat` |

In this table `\|` is a `|`: the backslash is Markdown.

### Part C: a repo script by its path (ask)

The guard asks before `node`, `bash`, `sh` or another shell of its list starts a repo script under `scripts/` when `package.json` of the root has a script that starts that file, under a name that is not in `SAFE_SCRIPT`: the same question as for `pnpm <name>`.

- The file decides: without regard to case, without a `./` in front, after a `cd`, and by its real path when a folder or the file is a link.
- Every script in `package.json` whose text holds that path as a word counts, with or without `./`. A word ends at a character that is no letter, digit, `_`, `.`, `/` or `-`. One name that asks is enough.
- No list of names or files in the guard. The rule is one function, called at one place (`notAllowed`), so that an exact form with a rule of its own can go before it, as `pnpm schema:from-ci` does in `scriptPlan`.
- A path that `package.json` does not name, and every rule on another form of `node` or a shell, stay as they were.

The rows are for `starter/package.json`.

| Verdict | Commands |
|---|---|
| Ask | `node scripts/kit/pr-merge.mjs 12`, `node ./scripts/kit/pr-merge.mjs 12`, `node scripts/kit/PR-Merge.mjs 12`, `cd . && node scripts/kit/pr-merge.mjs 12`, `timeout 60 node scripts/kit/pr-merge.mjs 12`, `pnpm exec node scripts/kit/pr-merge.mjs 12`, `echo 12 \| xargs node scripts/kit/pr-merge.mjs`, `node scripts/kit/new-resource.mjs invoices`, `node scripts/kit/schema-from-ci.mjs`, `node scripts/github-ruleset.mjs o/r`, `node scripts/seed.mjs`, `node scripts/admin-create.mjs`, `bash scripts/db-generate.sh`, `sh scripts/db-generate.sh`, `bash scripts/runner.sh db` (the file of `test:db` and also of `ui:check`) |
| Asks, as before | `node --check scripts/kit/pr-merge.mjs`, `scripts/kit/pr-merge.mjs 12`, `pnpm pr:merge 12`, `node src/api/server.ts` |
| Stays refused | `node scripts/kit/app-lesson.mjs` (#34), `node --env-file=.env.local scripts/seed.mjs` (#1) |
| Stays allowed | `node scripts/kit/check-migrations.mjs`, `node scripts/kit/check-secdef.mjs`, `node scripts/kit/catalogus.mjs`, `bash scripts/check-snapshot.sh`, `node scripts/dev.mjs`, `node scripts/kit/code-map.mjs invoice`, `node scripts/kit/kooi.mjs --proef`, `node scripts/kit/check-kit.mjs`, `node scripts/kit/commit-msg.mjs msg.txt`, `cat scripts/kit/pr-merge.mjs`, `git diff -- scripts/kit/pr-merge.mjs`, `pnpm exec eslint scripts/kit/pr-merge.mjs`, `pnpm test:db` |

### Part D: options of writers (existing rows, #12, #15, #16, #18)

**`sed`** takes a long option by every start of its name that is unique. The guard reads `--expression`, `--file`, `--in-place` and `--line-length` by such a start too (at least `--e`, `--fi`, `--i`, `--l`), alone or with `=`, everywhere it reads the options of `sed`. A bundle of short options is read letter by letter, up to the first one that takes a value: `-nfx.sed` names the script file `x.sed`. In-place is also `-I` of `sed`, and an `i` behind digits in a bundle of `perl` (`-0777pi`, `-0xFFpi`). What the guard then does with a script, a script file or a target stays as it was.

Behind `--` no word of `sed` is an option: the script and the files are there. `--sandbox` changes nothing: the guard judges a script the same with and without it.

**The folder of `cp`, `mv`, `install` and `ln`** is that of `-t` or `--target-directory`. The guard reads the long name by every start that is unique (at least `--t`), alone or with `=`, and `-t` in a bundle of short options with the folder as next word or attached (`-vt<d>`), up to the first letter that takes a value. Behind `--` no word is an option. `rsync` has no such folder: its `-t` keeps the times, and its last word is the target. `ln` with one operand and no such folder writes `./<last part of the operand>`.

**Paths.** The guard resolves the path of a target, of `git -C` and of the folder that git works in as the system does: segment by segment from the real path of the working directory, each link at its place, so before a `..` behind it. A link whose target is not there yet counts as that target. Only `cd` itself drops the segment in front of a `..` as typed, as bash does; the folder it gives then has its real path. This holds for every rule on a path, in this part and in part A; a path that is protected as typed stays protected.

In the rows `<m>` is a committed migration, `<d>` its folder and `<n>` its file name; `docs/m` is a link to `<d>`. "As with the full name" is the verdict on the same command with the option written out.

| Verdict | Commands |
|---|---|
| Refused, as with the full name (#16) | `sed --in-p s/a/b/ <m>`, `sed --i=.bak -es/a/b/ <m>`, `sed --i s/a/b/ <m>`, `sed -s --in-pl -e s/a/b/ <m>`, `sed -I .bak s/a/b/ <m>`, `sed '--exp=w <m>' a.ts`, `sed --e 'w <m>' a.ts`, `perl -0777pi -e x <m>`, `perl -0xFFpi -e x <m>`, `sed -nfl -i <m>`, `sed -fe -i <m>` |
| Asks, as with the full name | `sed --fi=x.sed a.ts`, `sed --fi x.sed a.ts`, `sed -nfx.sed a.ts` |
| Stays allowed | `sed -n 1,5p <m>`, `sed --quiet -n 1p <m>`, `sed --exp=p -n a.ts`, `sed --line-length=5 -n 1p <m>`, `sed --l 5 -n 1p <m>`, `sed -es/i/x/ <m>`, `sed --follow-symlinks -n 1p <m>`, `sed --in-p s/a/b/ src/a.ts` |
| Refused: the script starts a program (#12) | `sed -- '1e id' a.ts -e`, `sed --sandbox '1e id' a.ts`, `sed '1e id' a.ts --sandbox`, `sed -- '1e id' a.ts --sandbox` |
| Refused: a write of the script (#16) | `sed --l 5 'w <m>' a.ts`, `sed -- 'w <m>' a.ts -e`, `sed 'w <m>' a.ts --sandbox` |
| Refused, as with `--target-directory <d>` (#16) | `cp --t <d> src/<n>`, `cp --t=<d> src/<n>`, `cp --target-dir=<d> src/<n>`, `mv --t=<d> src/<n>`, `install --t <d> src/<n>`, `install --target=<d> src/<n>`, `cp -vt<d> src/<n>`, `cp -- -tsrc <m>`, `rsync -rtv src/<n> <m>` |
| Refused, as with ` .` behind it (#16) | `cd <d> && ln -s ../../src/<n>` |
| Refused: the real path (#16) | `cp x docs/m/../migrations/<n>`, `rm docs/m/../migrations/<n>`, `git -C docs/m/.. rm migrations/<n>`, `cd docs/m && rm ../migrations/<n>` |
| Stays allowed: `sed` with `--sandbox` | `sed -n 1p a.ts --sandbox` |
| Stays allowed: copy, move and link | `cp --t src a.ts`, `cp --t=src a.ts`, `cp --no-t a.ts src/c.ts`, `cp -vtsrc a.ts`, `ln -s src/a.ts`, `ln -s a b`, `cd docs/m && cd .. && rm a.md` |

### Messages (verbatim)

`<sub>` is `commit` or `push`. `<files>` holds at most ten names with `, ` between them, then ` and <n> more`. They are sorted as whole names by code unit, tracked, untracked, `package.json (…)` and ` (staged)` in one row. A name is the path from the root; for `package.json` with what differs behind it: `package.json (prettier)`, `package.json (script lint)`, or `package.json (script prelint)` for its `pre` form. When only the version in the index differs, ` (staged)` follows.

| Rule | Text |
|---|---|
| A, a file differs | `git <sub> starts the git hooks, and what they start is not that of origin/main: <files>. Confirm (#35)` |
| A, no comparison | `git <sub> starts the git hooks, and what they start cannot be compared with origin/main: run git fetch origin main, or confirm (#35)` |
| A, one line | `git <sub> goes in a call of its own here: the guard compares what the git hooks start before the line runs (#35)` |
| B | `xargs gets names or values that the command line does not show: name the files in the command itself, or take them from git ls-files, git diff --name-only, grep -l, rg -l or find (#1, #18)` |
| C, a name | `<program> <path> is what pnpm <name> starts, and that is not a script the guard knows by name: confirm` |
| C, a name, while another script starts the same file under a name that passes | the same text with `, or use pnpm <safe name>` behind it |
| C, no `package.json` | `package.json cannot be read, so the guard does not know the name of <path>: confirm` |

`<path>` is the word as typed; `<name>` is the first name that asks and `<safe name>` the first that passes, in the order of `package.json`.

## Acceptance criteria

The files of part A run the entry point on a real git repository with a local `refs/remotes/origin/main`; no network. The rows of one line, part B and part C use a fake environment, part C with the scripts of `starter/package.json`; the entry point where a criterion says so. **risk**: the tester writes these first.

- **starter-guard-commands/AC-1** (risk) — Given a repository in which `lefthook.yml` differs, then every command under "Ask, when a file differs" is an ask without a deny, with the text of #35 and the name `lefthook.yml`. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-2** (risk) — Given a branch with changes in every place that the first row of the situations names, among them a dependency and a script `foo` in `package.json`, with a new `package.json` without `prettier` in a subfolder, and with untracked files, then every command under "Ask, when a file differs" passes without a question. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-3** (risk) — Given each row of the list that is compared by bytes, with one path per name and ending, and for "every folder" also a path in a subfolder, then a commit asks and names that path when the file is new, also when `.gitignore` names it. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-4** (risk) — Given a file of the list that `origin/main` has, then a commit asks and names it when the file is changed, is removed, is a link to a file with the same bytes, or lies behind a folder that is a link. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-5** (risk) — Given a folder `.config`, `mise` or `scripts/kit` that is a link to a folder in which a file with a fixed place is new, then a commit asks and names that file by its fixed place. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-6** (risk) — Given `package.json` in the root, then a commit asks with `package.json (script <name>)` when `lint`, `typecheck` or `test:unit` has another text, is removed, or has a new `pre` or `post` form; with `package.json (prettier)` when that key is new, changed or removed, also in a `package.json` in a subfolder; with the scripts when the file is removed; and with the path when the file is no JSON object. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-7** (risk) — Given a file of the list, and a script `lint` in `package.json`, of which the staged version differs while that in the worktree is that of `origin/main`, then a commit asks and the name ends in ` (staged)`; given the reverse, then it asks too, without that ending; given an entry in the index that is not merged, then it asks. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-8** (risk) — Given each of the five programs in `node_modules/.bin`, then a commit asks and names it; given only other programs there, and a package under `node_modules` with an ESLint and Prettier config of its own, then it passes. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-9** (risk) — Given a branch behind `main` where `main` changed one file of the list, added one and removed one, then a commit and a push pass; they pass too after `main` is merged with `--no-commit`, and after that commit. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-10** (risk) — Given one file that equals only `origin/main` and another that equals only the merge-base, then a commit asks and names only what differs from the merge-base; given a history without a merge-base, then `origin/main` alone decides, also in the names. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-11** (risk) — Given no `refs/remotes/origin/main`, then a commit and a push ask with the text for no comparison. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-12** (risk) — Given an index that git cannot read, then a commit and a push ask with the text for no comparison. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-13** (risk) — Given a session in the root, in a subfolder and in a linked worktree, and a command with `-C` and one after `cd`, then the files of the worktree in which git works decide: a file that differs in the one worktree gives no question in the other. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-14** (risk) — Given another repository inside the worktree and a commit there with `-C`, then its own files and its own `origin/main` decide: a file that differs only in the outer repository gives no question, one that differs only in the inner repository does, and without an `origin/main` there the text for no comparison comes. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-15** (risk) — Given a file that differs, then every command under "Refused, when a file differs" is a deny with the text it had. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-16** — Given a file that differs, then every command under "Stays allowed, when a file differs" passes. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-17** — Given an environment without `hooks`, then a commit and a push pass. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-18** (risk) — Given `starter/lefthook.yml`, then each path of the repository in a `run:` line, each relative import (static, dynamic or `export … from`) of those scripts and of `starter/eslint.config.js.overlay`, followed to the end, and each script that a `run:` line starts by name with `pnpm`, gives a question of #35 when it changes in the repository of the test. The test also holds a written list of what it finds: the four files of the third row of the list, `lint`, `typecheck` and `test:unit`. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-19** — Given a written list of candidate names, wider than that of the guard (`lefthook.json5`, `.config/.lefthook.yml`, `.prettierrc.jsonc`, `prettier.config.json`, `eslint.config.json` and more), then each name that the installed lefthook (`dump`), Prettier (`resolveConfigFile`) or ESLint (`findConfigFile`) reads as its config gives a question of #35 when it is new. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-20** — Given twelve files that differ, among them tracked and untracked ones, one with ` (staged)` and a `package.json (script lint)`, then the question names the first ten of all of them in sorted order and then ` and 2 more`, before the closing words. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-21** (risk) — Given `hooks` in the environment and nothing that differs, then every command in the four "Refused" rows of one line is a deny with the text for one line and the right `<sub>`. Test: `test/starter/guard-hook-line.test.ts`
- **starter-guard-commands/AC-22** (risk) — Given the same, then every command in the two rows "Stays allowed, when nothing differs" of one line passes without a question, and the one under "Asks, as before" asks with the text on the name alone. Test: `test/starter/guard-hook-line.test.ts`
- **starter-guard-commands/AC-23** — Given an environment without `hooks`, then no command of these rows gets the text for one line. Test: `test/starter/guard-hook-line.test.ts`
- **starter-guard-commands/AC-24** (risk) — Every command in the "Refused" rows of part B is a deny with the text of B; those behind a launcher have AC-43. Test: `test/starter/guard-xargs.test.ts`
- **starter-guard-commands/AC-25** (risk) — Every command in the five "Stays allowed" rows of part B passes without a question. Test: `test/starter/guard-xargs.test.ts`
- **starter-guard-commands/AC-26** — Every command under "Stays refused, with its own text" of part B is a deny with the text it had. Test: `test/starter/guard-xargs.test.ts`
- **starter-guard-commands/AC-27** (risk) — Given for each source and each filter one option that its table does not name, alone and in a bundle where the program has bundles, then refused with the text of B; each option that the tables do name passes, with its value attached, behind `=` and as the next word where the program takes it so. Test: `test/starter/guard-xargs.test.ts`
- **starter-guard-commands/AC-28** (risk) — Every command under "Ask" of part C is an ask without a deny, with the text of C and a name that `starter/package.json` has for that file. Test: `test/starter/guard-script-names.test.ts`
- **starter-guard-commands/AC-29** — Every command under "Stays allowed" of part C passes, every one under "Asks, as before" asks and every one under "Stays refused" is a deny, each with the text it had. Test: `test/starter/guard-script-names.test.ts`
- **starter-guard-commands/AC-30** (risk) — Given a file that two scripts start, one with a safe name and one without, in either order, then the guard asks with the other name and ends in `, or use pnpm <safe name>`; for `bash scripts/runner.sh db` that is `pnpm test:db`. Test: `test/starter/guard-script-names.test.ts`
- **starter-guard-commands/AC-31** (risk) — Given a script text that holds the path only as part of a longer path (`scripts/kit/pr-merge.mjs.bak` (example), `x/scripts/kit/pr-merge.mjs`), then it passes. Test: `test/starter/guard-script-names.test.ts`
- **starter-guard-commands/AC-32** (risk) — Given the entry point on a real repository, then `node scripts/kit/pr-merge.mjs 12` asks, also through a link under `scripts/` to that file. Test: `test/starter/guard-script-names.test.ts`
- **starter-guard-commands/AC-33** (risk) — Given the entry point and a `package.json` that is missing or no JSON object, then a repo script asks with the text for no `package.json`. Test: `test/starter/guard-script-names.test.ts`
- **starter-guard-commands/AC-34** — Given the entry point and a `package.json` without `scripts`, then a repo script passes. Test: `test/starter/guard-script-names.test.ts`
- **starter-guard-commands/AC-35** — Given an environment without `scripts`, then `node scripts/kit/pr-merge.mjs 12` passes. Test: `test/starter/guard-script-names.test.ts`
- **starter-guard-commands/AC-36** (risk) — Every command under "Refused, as with the full name" and "Asks" of part D has the verdict and the texts of the same command with the option in full (for `-I` and the `perl` rows: a deny with `(#16)`). Test: `test/starter/guard-sed-options.test.ts`
- **starter-guard-commands/AC-37** — Every `sed` command under "Stays allowed" of part D passes without a question. Test: `test/starter/guard-sed-options.test.ts`
- **starter-guard-commands/AC-38** (risk) — Given the entry point on a real repository in which nothing differs and `src/eslint.config.js` (example) is there, then `rm -rf src && git commit -m x`, `gh pr checkout 12 && git commit -m x` and `git commit -m x | cp x lefthook.yml` are a deny with the text for one line, and `git add src/a.ts && git commit -m x` passes. Test: `test/starter/guard-hook-line.test.ts`
- **starter-guard-commands/AC-39** (risk) — Given `hooks` and nothing that differs, then each `git` command, reader, script, dev tool and option of a writer that the free list names passes in front of a commit without the text for one line; each other subcommand of `GIT_ALLOWED` (`branch`, `remote`, `switch` and `checkout` in a form that the list does not name), each action of `find` that the list names, and for each writer with a row of options one option that its row does not name, is a deny with that text. Test: `test/starter/guard-hook-line.test.ts`
- **starter-guard-commands/AC-40** (risk) — Given a commit and behind it `cp x lefthook.yml`, then only `|` or `|&` between them, and `&` or a `)` between them, also with `&&` or `;` next to it, are a deny with the text for one line; `&&`, `||`, `;` and a line break pass, also behind a pipeline that the commit starts (`git commit -m x | tail -5 && …`). Test: `test/starter/guard-hook-line.test.ts`
- **starter-guard-commands/AC-41** (risk) — Every command under "Refused, with the text of #6" is a deny with `git <sub> into main or origin/main moves the trusted base (#6)`, and every one under "Stays allowed" of that table passes. Test: `test/starter/guard-trusted-base.test.ts`
- **starter-guard-commands/AC-42** (risk) — Given a fixed place that is a link to itself (`.config`, `mise.toml`), then a commit and a push ask with the text for no comparison; given a fixed place that is not there, then they pass. Test: `test/starter/guard-hook-files.test.ts`
- **starter-guard-commands/AC-43** (risk) — Every command under "Refused: behind a launcher" of part B is a deny with the text of the direct form; when the word of `-I` stands in the words of the launcher, with the text of B. Test: `test/starter/guard-xargs.test.ts`
- **starter-guard-commands/AC-44** (risk) — Every `sed` command in the "Refused" rows of part D that AC-36 does not cover is a deny with the number of its row. Test: `test/starter/guard-sed-options.test.ts`
- **starter-guard-commands/AC-45** (risk) — Every `cp`, `mv`, `install`, `rsync` and `ln` command in the "Refused" rows of part D is a deny with `(#16)`, and every one under "Stays allowed: copy, move and link" passes; the rows of real paths and the `cd` rows run in a real folder with that link. Test: `test/starter/guard-writer-options.test.ts`
- **starter-guard-commands/AC-46** (risk) — Given a link in the worktree whose real folder lies outside it, then `cp x link/../y`, `rm link/../y` and `git -C link/.. rm y` are a deny with `(#18)`; given a link into another worktree inside it, then for `git -C <link>/.. commit -m x` the files of that worktree decide. Test: `test/starter/guard-writer-options.test.ts`
- **starter-guard-commands/AC-47** (risk) — Every command of the table on options of `git` has its verdict with the number of its row. Test: `test/starter/guard-trusted-base.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A branch that changes the git hooks or the lint config on purpose, also one that brings a newer kit | Each commit and push asks, with the names, until the change is on `main` and fetched | n/a |
| A personal `mise.local.toml` or `lefthook-local.yml` | It differs, so each commit and push asks while it is there | n/a |
| `main` has moved on GitHub since the last fetch | The local `origin/main` counts; `git fetch origin main` renews it | n/a |
| A commit in another repository inside the worktree | The files and `origin/main` of that repository decide (AC-14) | n/a |
| Git cannot list the files | Ask (AC-12) | n/a |
| A commit or push with `gh`, a repo script or an install in front of it on one line | Refused; the other command goes in a call of its own (AC-21) | n/a |
| `git push … && gh pr create …` | Passes: a later command (AC-22) | n/a |
| A free command that has a question of its own | That question stays | n/a |
| Text for a commit written and used on one line | Passes, because the file is not on the list (AC-22) | n/a |
| Merge `main` and commit | Two calls, as the golden path has it (AC-21) | n/a |
| Prettier or ESLint moves to a version that reads another name | AC-19 is red when the name is on its list of candidates | n/a |
| A name with a space in a list for `xargs` | `-z`, `-print0`, `-Z` or `-0` in the source, with `-0` | n/a |
| A refused `xargs` | Name the files in the command, or let the tool search itself (`rg foo src`, `grep -r foo src`) | n/a |
| A script gets another name in `package.json` | Part C follows it, without a change in the guard | n/a |

## Also affects

- `starter/hooks/guard.mjs`: besides the code the comment at the top (the questions of #32 to #35) and the lines of `Env`.
- `docs/plans/backlog/starter-design.md`: §1, the paragraph on built choices and the bullet on launchers (`xargs`), the bullet on repo scripts; §1b a row 35, KEEP (ask and refuse), spec `starter-guard-commands`, `test/starter/guard-hook-files.test.ts`; under the totals: "#35 was added later (27 December 2026, on our recommendation; the owner decides by landing): 35 categories, 24 KEEP, 11 KIT." The sentence on one line, there and in row 35, names the free list; the bullet on launchers names the launcher under `xargs`.
- `starter/CLAUDE.kit.md`, "Hooks and sandbox", one sentence behind the first bullet: "It asks before a commit or push when a file that decides what the git hooks start is not that of `origin/main`, and before a repo script by path whose `pnpm` name asks. On one line, only `git add`, reading, checks and plain writes may go before a commit or push; for `xargs`, name the files or use `git ls-files`, `grep -l` or `find`." `app-extensions/AC-2` keeps the headings of that file.
- `starter/docs/gouden-pad.md`, "Merge conflicts": the sentence on what asks a yes gets "and the commit when a file that the git hooks start differs from `main`".
- Texts of the starter that name a command of part C: `starter/docs/landing-boundary.md` (twice) and a comment in `starter/github/workflows/codeql.yml`, `node scripts/github-ruleset.mjs <owner>/<repo>`. The owner runs it with an own login, so the texts stay. All other texts (`starter/`, and the skills, agents and review files that `.kit/starter.json` ships) use `pnpm <name>`, or `code-map.mjs`, `kooi.mjs` and `ontwerp-meten.mjs`, which have no name in `starter/package.json`. No text of the starter prescribes `xargs`.
- `docs/template-changelog.d/claude-project-thread-cia5fp.md` (new): what asks and what is refused, and for an update that the guard comes with the kit.
- Existing tests: none changes. Searched `xargs`, `git commit`, `git push` and `node scripts` in `test/starter`: the rows with a fake environment have no `hooks` and no `scripts`; the `xargs` rows that must pass (`echo a | xargs cat`, `echo a | xargs -n 1 cat`) stay allowed, and those without input in front (`xargs gh pr merge 1`, `xargs -n1 git log`, `xargs env a.b=/x/cat …`, `xargs -n …`) are refusals or compare that no verdict gets milder. Searched too for `--target-directory`, `--sandbox`, `ln -s`, `git fetch` with a refspec, and a launcher under `xargs`: no row that passes gets another verdict. If one has to change after all, the build stops and reports it (R-TEST-02).
- `docs/template/specs/app-lessons.md` and `docs/template/specs/kit-schema-from-ci.md`: unchanged; `START_FILES` stays one list for both rules. `docs/template/specs/kit-update.md`: unchanged; an exact form of its command goes before part C.
- ADRs: none new, no threshold is reached. ADR 0061 is about the template and does not change; `starter/.claude/settings.json` does not change.
- Checks: `pnpm ratchet`, `check:budget` with a `Factory-growth:` line, `check:language`, the starter tests. Not touched: `check:migrations`, `check:secdef`, `test:db`, `test/security/app/resources.ts`, permissions, the role gate, `allowed-tools`.

## Out of scope

- The role gate of the template and its own rules on these commands.
- New programs on the allow-list of the guard.
- The command of ticket 59 and its exact form.
- Changes in `starter/lefthook.yml` and in `starter/.claude/settings.json`.

## Test plan

1. The developer first adds the optional fields to the types, so that the tests fail on what they assert. The tester writes the **risk** criteria before the build.
2. AC-2, AC-9 and AC-22 also run once with an extra change to `lefthook.yml` in the same repository or environment, which must ask, so that a green result cannot come from a comparison that did not run.
3. Time: the hook has 10 seconds in total. Measured on this repository on 27 December 2026: `git ls-files` with untracked and ignored files (3,679 names), `git ls-files -s -z`, `git ls-tree -r` of `origin/main` and `git merge-base` each take 0.05 to 0.06 s. Listings and one `git cat-file --batch` per state are enough: no git process per file. The developer measures the whole entry point on `git commit -m x` in this repository and puts the time in the PR; above 2 seconds the build stops and reports it.
4. `pnpm exec vitest run test/starter`, `pnpm lint`, `pnpm typecheck` and `pnpm ratchet` are green.
5. In the PR: assemble a trial (`node scripts/kit/starter-assemble.mjs <dir> --trial`), make it a repository with a local `origin/main`, and run the guard there on a commit of an ordinary change and on one with a changed `lefthook.yml`.
6. The `reviewer` and the skill `security-review` look at the exact head; the owner lands the PR.

## Open questions

- **OV-1 ✅ decided** — Chosen on our recommendation, as the owner asked on 27 December 2026; the owner decides by landing.
  - Part A: a question, with two trusted states instead of only `origin/main`; the version in the index counts next to that in the worktree; of `package.json` the key `prettier` and the three scripts of the push hook; every form of commit and push, for simplicity; a refusal, not a question, for a commit or push behind a command that changes the files or the branch, because two calls are always possible; that refusal goes by a list of what is free, not of what is not, and leaves `ln` and all of `gh` out of it, to keep it small.
  - Part B: a refusal; `xargs` with a program passes only behind a list of known sources and filters, each with a table of options that pass; `git ls-tree`, `printf`, `sort`, `uniq`, `-d` and `--replace` are left out to keep it small; `xargs` without a program stays as it was; a launcher under `xargs` counts as a wrapper.
  - Part D: added after the review of the other parts, because the same reading of `sed` serves part A; for the same reason it holds the folder option of the copying programs and the real path behind a link, and part A the destinations of `git fetch`, `pull` and `push`.
  - Part C: a question; one name that asks is enough, and the text names the safe script when there is one.
