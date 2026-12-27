---
status: approved
namespace: starter-guard-commands
---

# The guard of an app: what a command starts and works on

## Goal

The guard of an app (`starter/hooks/guard.mjs`) judges three kinds of commands by what they start or work on: a commit or push by the files that decide what the git hooks start, `xargs` by where its names come from, and a repo script by the name it has in `package.json`.

Route: ultra (safeguards, an owner path). The tester writes the tests first; the owner lands the PR. The guard is a safety net and no boundary (`docs/plans/backlog/starter-design.md` §1, "What the hook is").

## Roles and who sees what

| Part | Rule | Main session, `developer`, `architect`, other agents | `tester` | `reviewer` |
|---|---|---|---|---|
| A | commit or push while a file behind the git hooks differs (#35) | ask | ask on a commit it may make; the rest stays refused (#17) | stays refused (#20) |
| B | names that `xargs` cannot have from a known list (#1, #18) | deny | stays refused (#17) | stays refused (#20) |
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
| `Env` | `hooks?: (cwd: string) => string[] \| null` | part A: the names of the files that differ, for the worktree of that folder; empty when none does, `null` when `origin/main` cannot be read. `realEnv` always sets it; it computes once per worktree, and only when a commit or push asks for it |
| `Env` | `scripts?: () => Record<string, string> \| null` | part C: `scripts` of `package.json` in the root, empty when the file has none, `null` when the file cannot be read as a JSON object. `realEnv` always sets it |
| `Segment`, `Cmd` | one field for "has a here-document", one for the option words that stood behind `xargs` | part B |

### Part A: what a commit or push starts (new row #35, ask)

`git commit` and `git push` start the git hooks of `starter/lefthook.yml`. The guard asks before every form of these two commands when a file of the list below differs from the trusted state. It counts behind a wrapper or launcher too, and after `cd` and `-C`. No other git command counts.

**The list.** Paths are relative to the root of the worktree in which the git command works.

| Files | Compared |
|---|---|
| `lefthook.*`, `.lefthook.*`, `lefthook-local.*`, `.lefthook-local.*`, `.config/lefthook.*`, `.config/lefthook-local.*` | bytes |
| `START_FILES` of section 6c (`pnpm` and `mise`), the same constant | bytes |
| `scripts/kit/commit-msg.mjs`, `scripts/kit/main-achterstand.mjs`, `scripts/kit/betterleaks.toml`, `rails/eslint/klassen-kit.mjs` | bytes |
| in every folder `eslint.config.` with `js`, `mjs`, `cjs`, `ts`, `mts` or `cts` | bytes |
| in every folder `.prettierrc`, `.prettierrc.` with `json`, `yml`, `yaml`, `json5`, `toml`, `js`, `mjs`, `cjs`, `ts`, `mts` or `cts`, and `prettier.config.` with `js`, `mjs`, `cjs`, `ts`, `mts` or `cts` | bytes |
| in every folder `package.yaml` | bytes |
| in every folder `package.json` | the value of the top-level key `prettier`, or that there is none |
| `package.json` in the root | also the scripts `lint`, `typecheck` and `test:unit`, each with its `pre` and `post` form: the text of each, or that there is none |
| `node_modules/.bin/` with `gh`, `git`, `node`, `sh` or `bash` | differs as soon as one is there |

- ESLint and Prettier look from the checked file upwards, so their files count in every folder. A folder `node_modules` counts only for the last row and for files that git tracks.
- The files are those of the worktree, also the ones that git ignores or does not track yet, together with those of the trusted state. A file that exists on one side only differs.
- Equal bytes means: a regular file on both sides, reached through no link, with the same bytes. A `package.json` that is no JSON object, or no such file, is compared by bytes.

**Two trusted states.** `refs/remotes/origin/main`, and the merge-base of `HEAD` with it, so that a branch does not ask because `main` moved on. The guard does not ask when the whole list equals the one, or the whole list equals the other. Otherwise it names what differs from the merge-base, or from `origin/main` when there is no merge-base.

| Situation in the worktree | Verdict on the commands below |
|---|---|
| Changes only in `src/`, `test/`, `e2e/`, `db/`, `docs/`, other scripts, and in `package.json` the dependencies, the version or another script | as without this rule |
| The branch is behind `main`, and `main` changed a file of the list since then | as without this rule |
| `main` was merged into the branch, committed or not yet, and the files are those of `main` | as without this rule |
| One file of the list is changed, new, removed or a link | ask |
| One file equals only `origin/main` and another only the merge-base | ask |
| `origin/main` cannot be read | ask |

| Verdict | Commands |
|---|---|
| Ask, when a file differs | `git commit -m x`, `git commit -F msg.txt`, `git commit --amend --no-edit`, `git commit --dry-run`, `git push origin HEAD`, `git push`, `git push -u origin feat/x`, `git push --dry-run origin HEAD`, `git -C src commit -m x`, `cd src && git commit -m x`, `git --no-pager commit -m x`, `git add -A && git commit -m x`, `timeout 60 git commit -m x`, `nice git push origin HEAD`, `pnpm exec git commit -m x`, `mise exec node@22 -- git push origin HEAD`, and as `tester` `git commit -m "test: x" test/a.test.ts` |
| Refused, when a file differs | `git commit --no-verify -m x`, `git push origin main`, `git push --force origin feat/x`, `git -C ../other commit -m x`, as `tester` `git commit -m x src/x.ts` and `git push origin HEAD`, as `reviewer` `git commit -m x` |
| Stays allowed, when a file differs | `git status`, `git add -A`, `git diff`, `git stash`, `git pull`, `git rebase origin/main`, `git fetch origin main`, `git log --grep "git commit"` |
| Stays allowed, when nothing differs | every command of the first row |

### Part B: names that `xargs` gets (rows #1 and #18, deny)

A command under `xargs` works on the names in its input. The guard lets it through only when the command line shows that those names are a list of real files or stand there literally. This holds for every program under `xargs`, and beside the refusals that exist for `git`, `gh`, a shell and a writer there.

`xargs` has input on the line when it stands behind `|` or `|&`, has a `<`, `<<<` or here-document, or has `-a` or `--arg-file`. Without any of these the verdict stays as it was. `xargs` without a program only prints: that stays as it was too, but it is no source for a next `xargs`.

**With input it passes when all of this holds.** `xargs` gets it through a plain `|`, outside parentheses; the command before it is a source, or a filter with a source or another filter before it, up to a source. Sources and filters have no wrapper, launcher, assignment, `<` or here-document, no word with a `$`, and no word with a glob that starts with `-`. Only the options named here pass; short ones may be bundled.

| Source | Needs | Other options that pass |
|---|---|---|
| `git ls-files` | — | `-z`, `-c`, `--cached`, `-m`, `--modified`, `--exclude-standard`, `--full-name`; `-o` and `--others` only together with `--exclude-standard` |
| `git ls-tree` | `--name-only` | `-r`, `-d`, `-t`, `-z`, `--full-tree`, `--full-name` |
| `git diff` | `--name-only` | `-z`, `--cached`, `--staged`, `--diff-filter=…`, `--relative`, `--no-renames` |
| `git grep` | `-l`, `-L`, `--files-with-matches` or `--files-without-match` | `-i`, `-w`, `-v`, `-n`, `-E`, `-F`, `-P`, `-e`, `-z` |
| `grep` | the same four | `-r`, `-R`, `-i`, `-w`, `-x`, `-v`, `-n`, `-H`, `-h`, `-s`, `-E`, `-F`, `-P`, `-e`, `-Z`, `--null`, `--include=…`, `--exclude=…`, `--exclude-dir=…` |
| `rg` | `-l`, `--files`, `--files-with-matches` or `--files-without-match` | `-i`, `-S`, `-s`, `-w`, `-x`, `-v`, `-n`, `-F`, `-P`, `-e`, `-g`, `--glob`, `-t`, `--type`, `-T`, `--type-not`, `-0`, `--null` |
| `ls` | — | `-1`, `-d`, `-t`, `-r`, `-S` |
| `find` | — | all but `-printf`, `-fprintf`, `-fprint`, `-fprint0`, `-ls`, `-fls`, `-exec`, `-execdir`, `-ok` and `-okdir` |
| `echo`, `printf '%s\n'` | one word or more, each only of `A-Z a-z 0-9 _ . / @ + , : -` and not starting with `-` | none |

- Before the subcommand of `git` only `-C <dir>` and `--no-pager` pass.
- In `rg`, `-L` follows links and prints no names, so it is no form of "without match" there.
- A command that is itself under `xargs` is a source by the same table, except `echo` and `printf`; its own input is judged first.
- The names and words go through the check on secrets as before.

| Filter | Passes with |
|---|---|
| `grep`, `rg` | one pattern, as a word or behind `-e`, no file; `-v`, `-i`, `-w`, `-x`, `-E`, `-F`, `-P`, `-e` |
| `head`, `tail` | nothing, `-<n>`, `-n <n>`, `-n<n>`; no file |
| `sort`, `uniq` | no file; `sort` with `-u`, `-r`, `-n`, `-V`, `-z`; `uniq` with `-d`, `-u`. The programs themselves ask, as before |

**Options of `xargs`, when it has input.** `-I X`, `-IX`, `--replace` (`X` is `{}`) and `--replace=X`: a word with `X` in it passes only when `X` is the whole word or the whole last part after a `/`, and never as the program. `-d` and `--delimiter`: only `'\n'` or `'\0'`, in single quotes. `-a` and `--arg-file` never pass. The rest of its option table stays as it is.

**Behind a wrapper** (`timeout 5 xargs …`) the same rule holds. **Behind a launcher** (`pnpm exec xargs …`, `mise exec … -- xargs …`) `xargs` is always refused.

| Verdict | Commands |
|---|---|
| Refused: the source | `cat list.txt \| xargs cat`, `cat list.txt \| xargs grep foo`, `cat list.txt \| xargs wc -l`, `cat list.txt \| xargs eslint`, `cat list.txt \| xargs node scripts/x.mjs`, `cat list.txt \| xargs env cat`, `cat list.txt \| xargs echo`, `git log --format=%s \| xargs cat`, `git log --name-only \| xargs cat`, `git show HEAD:list.txt \| xargs cat`, `git diff \| xargs cat`, `git ls-files --format='%(path)x' \| xargs cat`, `git ls-files -s \| xargs cat`, `git ls-files -o \| xargs cat`, `git ls-tree HEAD \| xargs cat`, `git ls-tree --name-only --format=x HEAD \| xargs cat`, `git grep foo \| xargs cat`, `git -c core.quotePath=off ls-files \| xargs cat`, `grep foo src/a.ts \| xargs cat`, `grep -rl foo src --label=x \| xargs cat`, `rg foo \| xargs cat`, `rg -L foo \| xargs cat`, `rg --files --hidden \| xargs cat`, `rg -l foo -r x \| xargs cat`, `ls -a \| xargs cat`, `ls -la src \| xargs cat`, `ls -R src \| xargs cat`, `find . -name '*.ts' -printf '%f\n' \| xargs cat`, `find . -name '*.ts' -exec basename {} \; \| xargs cat`, `find . -name '*.ts' -ls \| xargs cat`, `timeout 5 git ls-files \| xargs cat`, `pnpm exec git ls-files \| xargs cat`, `A=1 git ls-files \| xargs cat`, `ls $X \| xargs cat` |
| Refused: literal names | `echo -n a.txt \| xargs cat`, `echo -e 'a\x2etxt' \| xargs cat`, `echo 'a\b' \| xargs cat`, `echo "a'b" \| xargs cat`, `echo $X \| xargs cat`, `echo src/*.ts \| xargs cat`, `echo \| xargs cat`, `printf 'a.txt' \| xargs cat`, `printf '%s' a.txt \| xargs cat`, `printf '%s%s\n' a .txt \| xargs cat`, `git ls-files \| xargs echo \| xargs cat` |
| Refused: between source and `xargs` | `echo a.txt \| tr a b \| xargs cat`, `git ls-files \| cat \| xargs cat`, `git ls-files \| sed s/a/b/ \| xargs cat`, `git ls-files \| cut -c2- \| xargs cat`, `git ls-files \| awk '{print $1}' \| xargs cat`, `git ls-files \| grep -o x \| xargs cat`, `git ls-files \| grep --only-matching x \| xargs cat`, `git ls-files \| grep x list.txt \| xargs cat`, `git ls-files \| rg -r y x \| xargs cat`, `git ls-files \| rg --replace y x \| xargs cat`, `git ls-files \| head -c 5 \| xargs cat`, `git ls-files \| head -n 5 list.txt \| xargs cat`, `git ls-files \| sort list.txt \| xargs cat`, `git ls-files \| uniq -c \| xargs cat`, `cat list.txt \| xargs grep -l foo \| xargs cat`, `git ls-files \| xargs cat \| xargs cat`, `git ls-files \| xargs \| xargs cat` |
| Refused: how the input arrives | `xargs cat < list.txt`, `xargs cat <<< a.txt`, `xargs cat` with a here-document, `xargs -a list.txt cat`, `xargs -alist.txt cat`, `xargs --arg-file list.txt cat`, `xargs --arg-file=list.txt cat`, `git ls-files < list.txt \| xargs cat`, `git ls-files \| grep x < list.txt \| xargs cat`, `git ls-files \|& xargs cat`, `(git ls-files) \| xargs cat`, `git ls-files \| (xargs cat)`, `(git ls-files \| xargs cat)`, `cat list.txt \| timeout 5 xargs cat`, `cat list.txt \| nice xargs cat`, `git ls-files \| pnpm exec xargs cat`, `pnpm exec xargs cat`, `mise exec node@22 -- xargs cat` |
| Refused: the options of `xargs` | `echo v \| xargs -I{} cat src/a{}`, `echo a \| xargs -I X cat src/X.ts`, `echo a \| xargs --replace=X cat aX`, `echo a \| xargs --replace cat a{}`, `echo a \| xargs -I{} cat {}/b`, `echo a \| xargs -I{} {} x`, `echo aXb \| xargs -d X cat`, `echo aXb \| xargs -dX cat`, `echo aXb \| xargs --delimiter=X cat` |
| Stays refused, with its own text | `echo / \| xargs rm -rf`, `echo a \| xargs git status`, `echo a \| xargs sh x`, `git ls-files \| xargs sed -n 1p`, `echo .env \| xargs cat`, `ls .env \| xargs cat` |
| Stays allowed: sources | `git ls-files \| xargs wc -l`, `git ls-files -z src \| xargs -0 cat`, `git ls-files -m \| xargs cat`, `git ls-files -o --exclude-standard \| xargs wc -l`, `git -C src ls-files \| xargs cat`, `git --no-pager ls-files \| xargs cat`, `git ls-files 2>/dev/null \| xargs wc -l`, `git ls-tree -r --name-only HEAD \| xargs cat`, `git diff --name-only origin/main...HEAD \| xargs wc -l`, `git diff --name-only --diff-filter=AM --cached \| xargs cat`, `git diff --name-only \| xargs prettier --check`, `git diff --name-only \| xargs eslint`, `git grep -lE 'a\|b' -- src \| xargs grep -n c`, `grep -rl foo src \| xargs cat`, `grep -rL foo src \| xargs cat`, `grep -r --files-with-matches foo src \| xargs cat`, `grep -rl --include='*.ts' foo src \| xargs wc -l`, `rg -l foo src \| xargs cat`, `rg --files -g '*.ts' \| xargs wc -l`, `rg --files-without-match foo \| xargs cat`, `rg -l0 foo \| xargs -0 cat`, `ls src/*.ts \| xargs wc -l`, `ls src \| xargs -I{} cat src/{}`, `find src -name '*.ts' -print0 \| xargs -0 grep -n foo`, `git ls-files \| xargs node scripts/x.mjs`, `cd src && git ls-files \| xargs cat`, `git status && git ls-files \| xargs wc -l` |
| Stays allowed: literal names | `echo a \| xargs cat`, `echo a \| xargs -n 1 cat`, `echo src/a.ts src/b.ts \| xargs wc -l`, `printf '%s\n' src/a.ts src/b.ts \| xargs cat`, `printf '%s\n' a@b,c:d+e \| xargs cat` |
| Stays allowed: filters | `git ls-files \| grep foo \| xargs cat`, `git ls-files \| grep -vE 'a\|b' \| xargs cat`, `git ls-files \| grep -e a \| xargs cat`, `git ls-files \| rg -v foo \| xargs cat`, `git ls-files \| head \| xargs cat`, `git ls-files \| head -5 \| xargs cat`, `git ls-files \| head -n5 \| xargs cat`, `git ls-files \| tail -n +2 \| xargs cat`, `git ls-files \| xargs grep -l foo \| xargs wc -l` |
| Stays allowed: `xargs` itself | `xargs cat`, `xargs -n 1 cat`, `wc -l a.ts \| xargs`, `git ls-files \| xargs echo`, `git ls-files \| timeout 5 xargs cat`, `git ls-files \| xargs -P 4 -n 10 wc -l`, `git ls-files \| xargs -I{} cat {}`, `git ls-files \| xargs -I % cat ./%`, `git ls-files \| xargs --replace=X cat X`, `git ls-files \| xargs -d '\n' cat`, `git ls-files \| xargs --delimiter='\n' cat`, `git ls-files -z \| xargs -d '\0' cat` |
| Asks, as before | `git ls-files \| sort \| xargs cat`, `git ls-files \| sort -u \| uniq \| xargs cat`, `git ls-files \| grep foo \| sort \| head -3 \| xargs wc -l` |

In this table `\|` is a `|`: the backslash is Markdown.

### Part C: a repo script by its path (ask)

The guard lets `node`, `bash`, `sh` and the other shells of its list start a repo script under `scripts/`. It now asks when `package.json` of the root has a script that starts that file, under a name that is not in `SAFE_SCRIPT`: the same question as for `pnpm <name>`.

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

### Messages (verbatim)

`<sub>` is `commit` or `push`. `<files>` holds at most ten names, sorted and with `, ` between them, then ` and <n> more`. A name is the path from the root; for `package.json` with what differs behind it: `package.json (prettier)`, `package.json (script lint)`.

| Rule | Text |
|---|---|
| A, a file differs | `git <sub> starts the git hooks, and what they start is not that of origin/main: <files>. Confirm (#35)` |
| A, no `origin/main` | `git <sub> starts the git hooks, and origin/main cannot be read to compare what they start: run git fetch origin main, or confirm (#35)` |
| B | `xargs gets names that the command line does not show: name the files in the command itself (#1, #18)` |
| C, a name | `<program> <path> is what pnpm <name> starts, and that is not a script the guard knows by name: confirm` |
| C, no `package.json` | `package.json cannot be read, so the guard does not know the name of <path>: confirm` |

`<path>` is the word as typed; `<name>` is the first name that asks, in the order of `package.json`.

## Acceptance criteria

Part A runs the entry point on a real git repository with a local `refs/remotes/origin/main`; no network. Part B uses the fake environment; part C the fake environment with the scripts of `starter/package.json`, and the entry point where it says so. **risk**: the tester writes these first.

- **starter-guard-commands/AC-1** (risk) — Given a repository in which `lefthook.yml` differs, then every command under "Ask, when a file differs" is an ask without a deny, with the text of #35 and the name `lefthook.yml`. Test: `test/starter/guard-hook-files.test.ts` (new)
- **starter-guard-commands/AC-2** (risk) — Given a branch with changes in every place that the first row of the situations names, among them a dependency and another script in `package.json`, and untracked files there, then every command under "Ask, when a file differs" passes without a question. Test: `test/starter/guard-hook-files.test.ts` (new)
- **starter-guard-commands/AC-3** (risk) — Given each row of the list that is compared by bytes, with one path per name and ending, and for "in every folder" also a path in a subfolder, then a commit asks and names that path when the file is new, also when `.gitignore` names it. Test: `test/starter/guard-hook-files.test.ts` (new)
- **starter-guard-commands/AC-4** (risk) — Given a file of the list that `origin/main` has, then a commit asks and names it when the file is changed, is removed, is a link to a file with the same bytes, or lies behind a folder that is a link. Test: `test/starter/guard-hook-files.test.ts` (new)
- **starter-guard-commands/AC-5** (risk) — Given `package.json` in the root, then a commit asks with `package.json (script <name>)` when `lint`, `typecheck` or `test:unit` has another text, is removed, or has a new `pre` or `post` form; with `package.json (prettier)` when that key is new, changed or removed, also in a `package.json` in a subfolder; and with the path when the file is no JSON object. Test: `test/starter/guard-hook-files.test.ts` (new)
- **starter-guard-commands/AC-6** (risk) — Given each of the five programs in `node_modules/.bin`, then a commit asks and names it; given only other programs there, and a package under `node_modules` with an ESLint and Prettier config of its own, then it passes. Test: `test/starter/guard-hook-files.test.ts` (new)
- **starter-guard-commands/AC-7** (risk) — Given a branch behind `main` where `main` changed one file of the list, added one and removed one, then a commit and a push pass; they pass too after `main` is merged with `--no-commit`, and after that commit. Test: `test/starter/guard-hook-files.test.ts` (new)
- **starter-guard-commands/AC-8** (risk) — Given one file that equals only `origin/main` and another that equals only the merge-base, then a commit asks and names only what differs from the merge-base; given a history without a merge-base, then `origin/main` alone decides, also in the names. Test: `test/starter/guard-hook-files.test.ts` (new)
- **starter-guard-commands/AC-9** (risk) — Given no `refs/remotes/origin/main`, then a commit and a push ask with the text for no `origin/main`. Test: `test/starter/guard-hook-files.test.ts` (new)
- **starter-guard-commands/AC-10** (risk) — Given a session in the root, in a subfolder and in a linked worktree, and a command with `-C` and one after `cd`, then the files of the worktree in which git works decide: a file that differs in the one worktree gives no question in the other. Test: `test/starter/guard-hook-files.test.ts` (new)
- **starter-guard-commands/AC-11** (risk) — Given a file that differs, then every command under "Refused, when a file differs" is a deny with the text it had. Test: `test/starter/guard-hook-files.test.ts` (new)
- **starter-guard-commands/AC-12** — Given a file that differs, then every command under "Stays allowed, when a file differs" passes; given an environment without `hooks`, then a commit and a push pass. Test: `test/starter/guard-hook-files.test.ts` (new)
- **starter-guard-commands/AC-13** (risk) — Given `starter/lefthook.yml`, then each path of the repository in a `run:` line, each relative import (static, dynamic or `export … from`) of those scripts and of `starter/eslint.config.js.overlay`, followed to the end, and each script that a `run:` line starts by name with `pnpm`, gives a question of #35 when it changes in the repository of the test. The test also holds a written list of what it finds: the four files of the third row of the list, `lint`, `typecheck` and `test:unit`. Test: `test/starter/guard-hook-files.test.ts` (new)
- **starter-guard-commands/AC-14** — Given a written list of candidate names, wider than that of the guard (`lefthook.json5`, `.config/.lefthook.yml`, `.prettierrc.jsonc`, `prettier.config.json`, `eslint.config.json` and more), then each name that the installed lefthook (`dump`), Prettier (`resolveConfigFile`) or ESLint (`findConfigFile`) reads as its config gives a question of #35 when it is new. Test: `test/starter/guard-hook-files.test.ts` (new)
- **starter-guard-commands/AC-15** — Given twelve files that differ, then the question names the first ten in sorted order and ends in ` and 2 more`, before the closing words. Test: `test/starter/guard-hook-files.test.ts` (new)
- **starter-guard-commands/AC-16** (risk) — Every command in the five "Refused" rows of part B is a deny with the text of B. Test: `test/starter/guard-xargs.test.ts` (new)
- **starter-guard-commands/AC-17** (risk) — Every command in the four "Stays allowed" rows of part B passes without a question. Test: `test/starter/guard-xargs.test.ts` (new)
- **starter-guard-commands/AC-18** — Every command under "Stays refused, with its own text" of part B is a deny with the text it had, and every one under "Asks, as before" an ask without a deny. Test: `test/starter/guard-xargs.test.ts` (new)
- **starter-guard-commands/AC-19** (risk) — Given for each source and each filter one option that its table does not name, alone and in a bundle where the program has bundles, then refused with the text of B; each option that the tables do name passes, except `sort` and `uniq`, which ask. Test: `test/starter/guard-xargs.test.ts` (new)
- **starter-guard-commands/AC-20** (risk) — Every command under "Ask" of part C is an ask without a deny, with the text of C and a name that `starter/package.json` has for that file. Test: `test/starter/guard-script-names.test.ts` (new)
- **starter-guard-commands/AC-21** — Every command under "Stays allowed" of part C passes, every one under "Asks, as before" asks and every one under "Stays refused" is a deny, each with the text it had. Test: `test/starter/guard-script-names.test.ts` (new)
- **starter-guard-commands/AC-22** (risk) — Given a file that two scripts start, one with a safe name and one without, in either order, then the guard asks with the other name; given a script text that holds the path only as part of a longer path (`scripts/kit/pr-merge.mjs.bak`, `x/scripts/kit/pr-merge.mjs`), then it passes. Test: `test/starter/guard-script-names.test.ts` (new)
- **starter-guard-commands/AC-23** (risk) — Given the entry point on a real repository, then `node scripts/kit/pr-merge.mjs 12` asks, also through a link under `scripts/` to that file; with a `package.json` that is missing or no JSON object every repo script asks with the text for no `package.json`; with one without `scripts` it passes. Test: `test/starter/guard-script-names.test.ts` (new)
- **starter-guard-commands/AC-24** — Given an environment without `scripts`, then `node scripts/kit/pr-merge.mjs 12` passes. Test: `test/starter/guard-script-names.test.ts` (new)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A branch that changes the git hooks or the lint config on purpose, also one that brings a newer kit | Each commit and push asks, with the names, until the change is on `main` and fetched | n/a |
| A personal `mise.local.toml` or `lefthook-local.yml` | Differs, so each commit and push asks while it is there | n/a |
| The local `origin/main` is old | It still counts: the guard fetches nothing | n/a |
| The git command works in another repository inside the worktree | The files and `origin/main` of that repository decide | n/a |
| The listing or a read of git fails | As without `origin/main`: ask (AC-9) | n/a |
| `git commit` in a `find -exec` body or under `xargs` | Stays refused | n/a |
| Prettier or ESLint moves to a version that reads another name | AC-14 is red when the name is on its list of candidates | n/a |
| `xargs -d "\n"` in double quotes | Refused: the guard reads the value literally only in single quotes | n/a |
| A real file list with a space in a name | As before; `-z` with `-0` keeps such a name whole | n/a |
| A refused `xargs` | Name the files in the command, or use the search of the tool itself (`rg foo src`, `grep -r foo src`) | n/a |
| A script gets another name in `package.json` | Part C follows it, without a change in the guard | n/a |

## Also affects

- `starter/hooks/guard.mjs`: besides the code the comment at the top (the questions of #32 to #35) and the lines of `Env`.
- `docs/plans/backlog/starter-design.md`: §1, the paragraph on built choices and the bullet on launchers (`xargs`), the bullet on repo scripts; §1b a row 35, KEEP (ask), spec `starter-guard-commands`, `test/starter/guard-hook-files.test.ts`; under the totals: "#35 was added later (27 December 2026, on our recommendation; the owner decides by landing): 35 categories, 24 KEEP, 11 KIT."
- `starter/CLAUDE.kit.md`, "Hooks and sandbox", one sentence behind the first bullet: "It asks before a commit or push when a file that decides what the git hooks start is not that of `origin/main`, and before a repo script by path whose `pnpm` name asks; for `xargs`, name the files or use a list of real files." `app-extensions/AC-2` keeps the headings of that file.
- `starter/docs/gouden-pad.md`, "Merge conflicts": the sentence on what asks a yes gets "and the commit when a file that the git hooks start differs from `main`".
- Texts of the starter that name a command of part C: `starter/docs/landing-boundary.md` (twice) and a comment in `starter/github/workflows/codeql.yml`, `node scripts/github-ruleset.mjs <owner>/<repo>`. The owner runs it with an own login, so the texts stay. All other texts (`starter/`, and the skills, agents and review files that `.kit/starter.json` ships) use `pnpm <name>`, or `code-map.mjs`, `kooi.mjs` and `ontwerp-meten.mjs`, which have no name in `starter/package.json`. No text of the starter prescribes `xargs`.
- `docs/template-changelog.d/claude-project-thread-cia5fp.md` (new): what asks and what is refused, and for an update that the guard comes with the kit.
- Existing tests: none changes. Searched `xargs`, `git commit`, `git push` and `node scripts` in `test/starter`: the rows with a fake environment have no `hooks` and no `scripts`, and the allowed `xargs` rows (`echo a | xargs cat`, `echo a | xargs -n 1 cat`) stay allowed. If one has to change after all, the build stops and reports it (R-TEST-02).
- `docs/template/specs/app-lessons.md` and `docs/template/specs/kit-schema-from-ci.md`: unchanged; `START_FILES` stays one list for both rules. `docs/template/specs/kit-update.md`: unchanged; an exact form of its command goes before part C.
- ADRs: none new, no threshold is reached. ADR 0061 is about the template and does not change; `starter/.claude/settings.json` does not change.
- Checks: `pnpm ratchet`, `check:budget` with a `Factory-growth:` line, `check:language`, the starter tests. Not touched: `check:migrations`, `check:secdef`, `test:db`, `test/security/app/resources.ts`, permissions, the role gate, `allowed-tools`.

## Out of scope

- The role gate of the template and its own rules on these commands.
- New programs on the allow-list of the guard, among them `sort` and `uniq`.
- The command of ticket 59 and its exact form.
- What lefthook runs, and the settings of the sandbox.

## Test plan

1. The developer first adds the optional fields to the types, so that the tests fail on what they assert. The tester writes the **risk** criteria before the build.
2. Red first: AC-1, AC-3 to AC-6, AC-8 to AC-10, AC-13 to AC-16, AC-19 (the refusals), AC-20, AC-22 (the question) and AC-23. Green before and after, against a rule that is too wide: AC-2, AC-7, AC-11, AC-12, AC-17, AC-18, AC-21 and AC-24.
3. AC-2 and AC-7 also run once with an extra change to `lefthook.yml` in the same repository, which must ask, so that a green result cannot come from a comparison that did not run.
4. Time: the hook has 10 seconds in total. Measured on this repository on 27 December 2026: 3,679 names from `git ls-files -z --cached --others --exclude=node_modules` in 0.05 s, `git ls-tree -r` of `origin/main` and `git merge-base` in 0.06 s each. The developer measures the whole entry point on `git commit -m x` in this repository and puts the time in the PR; above 2 seconds the build stops and reports it. One listing per trusted state and one of the worktree is enough: no git process per file.
5. `pnpm exec vitest run test/starter`, `pnpm lint`, `pnpm typecheck` and `pnpm ratchet` are green.
6. In the PR: assemble a trial (`node scripts/kit/starter-assemble.mjs <dir> --trial`), make it a repository with a local `origin/main`, and run the guard there on a commit of an ordinary change and on one with a changed `lefthook.yml`.
7. The `reviewer` and the skill `security-review` look at the exact head; the owner lands the PR.

## Open questions

- **OV-1 ✅ decided** — Chosen on our recommendation, as the owner asked on 27 December 2026; the owner decides by landing: a question for part A and C and a refusal for part B; two trusted states instead of only `origin/main`; the three scripts that the push hook starts count in `package.json`, the rest of that file does not; a table of options per source instead of a list of refused ones; `xargs` without a program stays as it was; behind a launcher `xargs` is refused; one unsafe name is enough in part C.
