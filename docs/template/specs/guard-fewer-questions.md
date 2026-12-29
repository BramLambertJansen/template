---
status: approved
namespace: guard-fewer-questions
---

# The guard of an app asks less

## Goal

The guard of an app (`starter/hooks/guard.mjs`) asks the owner only about a real risk or something it does not know. What is harmless passes. A known wrong form that has a right one is refused, and the refusal names the right form, so an unattended agent goes on by itself.

Route: ultra (safeguards, an owner path). The tester writes the tests first; the owner lands the PR.

In the first trial build of an app the guard asked 28 questions, 22 of them needless; three of them stopped the unattended build for over an hour. The owner decided the principle and the list below on 29 December 2026, except OV-4 and OV-5: those are our recommendation, and the owner decides them by landing the PR. This changes decision 11 of `docs/plans/backlog/starter-design.md`; its new text stands under "Also affects". The guard stays a safety net, no boundary.

## Roles and who sees what

"Main" is the main session, the `developer` and every other subagent without a rule of its own.

| What | Main | `tester` | `reviewer` |
|---|---|---|---|
| The forms under "What passes" | pass | stay refused (#17), but `pnpm test:unit` with words passes as in "What passes" | stay refused (#20) |
| The forms under "What is refused with a route" | refused (#36) | refused (#36), next to #17 | refused (#36), next to #20 |
| `pnpm typecheck`; `eslint` and `prettier --check` through `pnpm exec` | pass, as now | pass (new) | stay refused (#20) |

A refusal of today stays, in every role, except the three commands of the tester in the last row (OV-4), also when a rule below would let the command pass. Refusals are added up: with one refusal the questions of the same line are not shown, as now.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route. The new refusals carry the number `#36`, the next one in the table of `docs/plans/backlog/starter-design.md`.

## Integration

n/a — no external service. The guard reads the text of a command, the kind of the files it names and its own folder; it starts nothing new.

## Copy the shape of

- `starter/hooks/guard.mjs`: `scriptPlan` and `launcherPlan` (what a launcher starts), `readList` with a `ListSpec` (a table of options that pass), `devToolReason` (the options of the development tools), `checkFileTool` (how Edit is judged), `sedParts` and `sedValueAt` (how the options of `sed` are read).
- `test/starter/guard-script-names.test.ts`: one row per command, with the exact text.
- `test/support/guard-entry.ts`: the entry point in a real repository.
- `test/starter/guard-one-reader-bash.test.ts`: generated input for the guard and for the real program.

## Reuse and UX

No dependency, no screen, and nothing in the code that the two guards share. All of it stands in `starter/hooks/guard.mjs`.

### Two terms

- **All words on the line**: the command does not run under `xargs`, also not through a launcher; it is not a body of `find -exec` with `{}` in a word; and bash expands no word of it (`$`, a glob, a brace list, `~`, a line continuation). Only a leading `$TMPDIR/` is allowed, as for the writers.
- **The folder the command runs in**: that of the session, moved by each `cd` the guard follows (a plain `cd <dir>` in a chain of `&&`). After any other change of folder it is not known. Nor is it known for the body of `find -execdir` and `find -okdir`, which run in the folder of each file that `find` meets. `pnpm exec`, `npx` and `mise exec` start their program in the current folder, not in the root of the package (measured with pnpm 12.30.1, also with `--dir .`).

### What passes

| Command | Passes | Keeps asking |
|---|---|---|
| Version and tools | exactly `node -v`, `node --version`, `pnpm -v`, `pnpm --version`, `mise ls` and `mise which <name>`, a name of letters, digits, `.`, `_` and `-` that starts with a letter or digit | one word more or less, another program (`npm -v`), another subcommand of `mise`. `mise which gh` keeps its verdict of now: `gh` behind a launcher has its own rule |
| `cut`, `tr` | every form; they only read | none |
| `sort` | all words on the line, and only `-b -d -f -g -i -M -h -n -R -r -V -c -C -m -u -s -z` and `-k`, `-t` with a value, also bundled and attached | every other option, among them `-o`, `--output`, `--compress-program`, `-T`, `-S`, `--files0-from` and every long one |
| `uniq` | all words on the line, only `-c -d -D -i -u -z` and `-f`, `-s`, `-w` with a value, and at most one file, as the last word; `-` and a word behind `--` count as a file | a second file, which `uniq` writes, an option behind the file, which some systems read as that second file, and every other option |
| `new:resource` | all words on the line: `pnpm new:resource <name>` or `pnpm run new:resource <name>`, with or without `--roles` or `--rollen` with a list (`a,b`, as the next word or behind `=`), with or without `--dry-run`, the name first and the options in any order; the same behind `node scripts/kit/new-resource.mjs` | `--roles` without a list, another option, the name behind an option, `npm` or `yarn` |
| `test:unit` | `pnpm test:unit <words>` and `pnpm run test:unit <words>`, when `pnpm exec vitest run <words>` passes; for the `tester` only the first form | what asks there, such as `--update` and `--config` |
| `prettier --write` | the next part | the next part |

- **Behind `npx` and `pnpx`** all rows but the last, and `prettier --write` through `pnpx`, keep asking: such a launcher can fetch a package of that name. Behind `pnpm exec` and `mise exec` they pass.
- **`cut`, `sort`, `uniq` and `tr`** follow the rule on secret files that every command follows (#1). A redirect behind them is judged as behind `cat`. They are no readers of `.git`: a word with a `.git` folder in it stays refused (#5). Between a list and `xargs` they stay refused (spec `starter-guard-commands`, part B).
- **`node scripts/kit/new-resource.mjs`** passes by the name in `package.json`, as part C of that spec has it: the exception is for the name `new:resource`. A link under `scripts/` to the file of another script asks by the name of that one.

### `prettier --write`

`prettier --write <files>` and `-w`, bare or through a launcher (`pnpm exec`, `npx`), pass only when all of this holds:

1. All words are on the line, and the folder the command runs in is known.
2. Every option but `--write` and `-w` is in the table of `prettier` in `DEV_OPTIONS`. There is at least one file. Every word that is no option counts as a file, so the value of `--log-level` passes only behind `=`.
3. Each file is there, and is a regular file itself, not a link or a folder. `prettier` reads any other word as a pattern and expands it itself, also when it is quoted.
4. Each file lies in the worktree, by the path as typed and by its real path.
5. Edit gives no refusal and no question for it. Three things ask there beside the guard, so they ask here too, by both paths and without regard to case: a path with a file or folder whose name starts with a `.`, `package.json` and `pnpm-lock.yaml` in every folder.

When 1, 2 and 3 hold, a file that Edit refuses is refused with the text of Edit: a generated file (#15), a committed migration (#16), a file outside the worktree and the temp directory (#18), `.git` (#5), a secret file (#1). A file that fails 4 or 5 otherwise asks. When 1, 2 or 3 does not hold, the question of today stays. The `tester` stays refused, also for its own test files (OV-2).

### What is refused with a route

| Command | Refused | Not refused by this rule: keeps the verdict of now |
|---|---|---|
| A folder for `pnpm` | `pnpm` with `--dir <x>`, `--dir=<x>`, `-C <x>` or `-C<x>`, among the words that start with `-` in front of its first other word, when every `<x>` is literal and is the folder the command runs in, by real path | another folder, a folder with a variable, a folder that is not known (also in a body of `find -execdir`), the option behind `exec` or a script name |
| `sed` in place | `-i` or `-I`, alone, with a suffix or in a bundle (`-ni`), and `--in-place` and each start of it. A bundle is read up to the first letter that takes a value (`sedValueAt`), so that letter is `i` or `I` | `sed` without one, also when a value holds an `i`: `-finit.sed`, `-es/i/x/` |
| `perl` in place | `i` in a word of switches in front of the first word without a `-`, behind only `0`-`9`, `a`, `c`, `f`, `l`, `n`, `p`, `s` and `w`: `-i`, `-pi`, `-pi.bak`, `-0777pi` | `perl -e`, `perl -ne`, `perl x.pl -i`, `perl -Mstrict` |
| `python` with its script in the command | `python`, `python3` or `python3.12` (any version) with `-c` in front of its first word without a `-`, also in a bundle (`-Ic`) or with the text attached; or with a here-document or `<<<`, and no script (no word, or `-`), behind only switches without a value | a script file, `-m` (also attached: in `-mcProfile` the `c` belongs to the name), a switch with a value, a script from a pipe, `--version` |
| A loop | `for`, `while` or `until` where bash reads a command | every other keyword |

- **Why these and no more.** The settings of an app ask about `sed -i` and `perl -pi` in one breath, and the guard reads both as a change of the file in place, so `perl` in place is the same class. `ruby -i` and `awk -i` are not: the same letters also load a library there. `perl -e`, `ruby -e` and `node -e` keep asking: they did not come up, and most often they compute something, which Edit does not replace. `python <file>` is a script of its own, which the owner wants to see. `inPlaceOption` itself does not change: the rules on protected files use it, and read more words as in place.
- **`--dir .` in a subfolder.** Leaving it out is the right route there too. A script by name runs in the nearest package above, so `cd src && pnpm lint` runs the script of the app, while `pnpm --dir . lint` looks for it in `src` and finds none.
- **Harmless input that is refused too**, by decision of the owner: `python3 -c 'print(1)'`, a loop that only reads, and `pnpm --dir . lint`.
- **Other keywords stay as they are.** `if`, `case`, `{`, `!`, `((`, `[[`, `select`, `read`, `set` and the like ask, because the command behind them or its values are not all in sight; there is no one right form to name. Next to git, `gh`, a writer or a launcher every keyword stays refused with the text of #12, which already names the way on. A loop there keeps that text, and gets no second one.
- **`sed -i` in the settings.** The guard ends with code 2, and Claude Code stops a call on that before it looks at its own `ask` rules, so the refusal wins. The rules `Bash(sed -i *)` and `Bash(perl -pi *)` stay in `starter/.claude/settings.json`.
- **Behind `xargs`, `find -exec` and a launcher** the rules on `sed`, `perl` and `python -c` hold too, because the guard judges the command behind it as if it stood alone.

### The tester

The `tester` may run these, with the output on screen, in `/dev/null` or in a test path, as for its test runner:

- exactly `pnpm typecheck`;
- `pnpm exec eslint <words>` and `pnpm exec prettier <words>` with `--check` among them, when `devToolReason` has nothing against the options, bash expands no word and `--format` or `-f` of `eslint` holds no path (a `/`): `eslint` loads such a file.

`--fix`, `--write`, `prettier` without `--check`, `pnpm run typecheck`, `pnpm run test:unit <words>`, `npx eslint` and `mise exec -- pnpm typecheck` stay refused (#17).

### On one line with a commit or push (#35)

No program that newly passes is on the free list. In front of `git commit` or `git push`, or at the same time, each stays refused with the text of #35: `node -v`, `pnpm -v`, `mise ls`, `mise which`, `cut`, `sort`, `uniq`, `tr`, `new:resource`, `pnpm test:unit <words>` and `prettier --write`. `pnpm test:unit` without words, `pnpm exec vitest run <words>` and `prettier --check` stay free. So the plan of a launcher carries a mark "passes, not free" that `freePaths` reads, and `cut`, `sort`, `uniq` and `tr` do not go into the sets `PLAIN` and `READERS`.

### The texts

| When | Text |
|---|---|
| A folder for `pnpm` | `leave <option> out: pnpm finds the package itself (#36)`; `<option>` is `--dir` or `-C`, the first one on the line |
| `sed` or `perl` in place | `<program> changes a file from the command line here: use Edit, or Write for the whole file (#36)` |
| `python` | `python with its script in the command: change a file with Edit or Write, read one with cat, sed -n or grep, compute with node and a script under scripts/ (#36)` |
| A loop | `a loop hides what runs: write the commands out, name all files in one command, or wait with one sleep per call (#36)` |
| `sort`, `uniq` | `<program> in this form can write a file, start a program or is not known to the guard: confirm` |
| `prettier --write`, points 4 and 5 | `prettier --write changes <path>, which Edit asks about too: confirm`; `<path>` from the root of the repository |

Every other question and refusal keeps its text.

## Acceptance criteria

"Passes" is no refusal and no question; "asks" is a question and no refusal. Unless a criterion says otherwise, the agent is the main session, in the root of an app repository on disk that does not lie in the temp directory (otherwise `../x` counts as a temp file).

- **guard-fewer-questions/AC-1** — Given the 28 commands of the trial in the fixture `test/starter/fixtures/guard-trial-28.json`, an app repository with the files they name and `/tmp/claude-0` as the temp directory, then each gives the verdict that stands beside it: 17 refused, 8 pass and at most 3 ask (`env` once, a script outside the repository twice). Each refusal is one text of "The texts" with `(#36)`. The fixture holds the commands and the verdict of the plan, not what the guard gives. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-2** — In a repository reached through a link, `pnpm --dir . lint`, `pnpm --dir=<root> lint`, `pnpm -C <root> lint`, `pnpm -C. lint`, `pnpm --silent --dir . lint`, `pnpm --dir . add zod`, `pnpm --dir <the link to the root> lint` and `cd src && pnpm --dir . lint` are refused with the text for a folder, with `<option>` as typed. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-3** — `pnpm --dir src lint`, `cd src && pnpm --dir <root> lint`, `cd src; pnpm --dir . lint`, `pnpm --dir . --dir src lint`, `pnpm --dir $X/y lint`, `pnpm exec --dir . eslint src`, `pnpm --filter x --dir . lint`, and `find src -name x -execdir pnpm --dir . lint \;` and the same with `-okdir` keep the verdict and texts of now. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-4** — The six forms under "Version and tools" pass. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-5** — `cat a.md | cut -c1-80`, `cut -d: -f1 a.md`, `tr -d '\n' < a.md`, `ls | sort`, `sort -t, -k2 -rn a.md b.md`, `sort -- -o`, `sort a.md | uniq -c`, `uniq -f 1 a.md`, `sort $TMPDIR/a.md`, `git ls-files | xargs cut -c1` and `sort a.md > b.md` pass. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-6** (risk) — These ask with the text for `sort` and `uniq`: `sort -o b a`, `sort a -ob`, `sort -nob a`, `sort --output=b a`, `sort --outp b a`, `sort --compress-program=x a`, `sort -T x a`, `sort --files0-from=x`, `sort $X`, `sort *.md`, `uniq a b`, `uniq - b`, `uniq -c -- a b`, `uniq a -c`, `uniq a -f 1`, `uniq --count a`, `uniq *.md`, `find . -name x -exec uniq {} +`, `find . -name x -exec sort {} \;` and, behind `git ls-files |`, `xargs sort`, `xargs uniq` and `xargs pnpm exec uniq`. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-7** (risk) — `cut -c1 .env`, `sort .env.local`, `uniq < .env`, `tr a b < .env`, `sort ~/.ssh/id_rsa` and `sort a > .env` are refused with the text of the same command with `cat` (#1). Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-8** (risk) — For at least 3,000 generated forms of `sort` and as many of `uniq`, with a fixed seed, one to five words from a pool of file names (also `-o`, `-`, `3`), every option of the table, every writing form of AC-6, bundles, attached and separate values, `--` and the old `+1` and `-1`: when the guard lets a form pass, the real program run with the same words in a fresh folder adds or changes no file. The pool holds only plain names without a `/`. At least 200 forms pass and at least 100 write a file, so the comparison sees both. Test: `test/starter/guard-fewer-questions-programs.test.ts`
- **guard-fewer-questions/AC-9** — `pnpm new:resource customers --roles user,admin`, the same with `--dry-run` at the end and in the middle, with `--roles=user`, with `--rollen user`, behind `pnpm run` and behind `node scripts/kit/new-resource.mjs` pass, and so do `pnpm new:resource customers`, `pnpm new:resource customers --dry-run` and `node scripts/kit/new-resource.mjs customers` (the skeleton of the spec). Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-10** — For each `<words>` of `src/a.test.ts` (example), `src/web`, `--reporter=dot src`, `-t name`, `--update`, `--config x`, `--output-file=x`, `-- --update` and `src/*.test.ts`, `pnpm test:unit <words>` and `pnpm run test:unit <words>` give the refusals and questions of `pnpm exec vitest run <words>`, for the main session; `pnpm test:unit $X` stays refused. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-11** — With each file there, `pnpm exec prettier --write src/a.ts`, `npx prettier -w src/a.ts src/b.ts`, `prettier --write --log-level=warn src/a.ts`, `pnpm exec prettier --write 'src/[id].ts'` and `cd src && pnpm exec prettier --write a.ts` pass. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-12** (risk) — `prettier --write` asks with the text of now for: no file, `.`, `src`, `'src/*.ts'`, `src/*.ts`, `src/{a,b}.ts`, a file that is not there, a link to a file, `--config x src/a.ts`, `--plugin=x src/a.ts`, `--log-level warn src/a.ts`, `a.ts` behind `cd src;`, `src/a.ts` (example) behind `git ls-files | xargs`, and `{}` in `find . -exec … \;`; `$X` keeps the verdict and text of now. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-13** (risk) — `prettier --write` is refused with the text that Edit gives for the same path: `src/web/routeTree.gen.ts`, `src/api/db/schema.ts`, a committed file in `db/migrations`, an existing file outside the worktree and the temp directory, `.git/config`, and `.env`. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-14** (risk) — For each `Edit(<pattern>)` rule under `ask` and `deny` in `starter/.claude/settings.json`, read from that file, `prettier --write` on a file the pattern covers does not pass: one in the root, and for a pattern without a `/` also one in a subfolder and one in other capitals. The test fails on a pattern for which it has no file, so a new rule there gets one. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-15** (risk) — For at least 200 generated forms of `prettier`, with a fixed seed, one to five words from `--write`, `-w`, `--check`, `-l`, `--`, `-u`, `--log-level`, `warn`, and names and patterns (`a.ts`, `./a.ts`, `src/../b.ts` (example), `x y.ts`, `!b.ts`, `[a].ts`, `{a,b}.ts` and `*.ts` as names of files that are there, `[ab].ts`, `**/*.ts`, `src`, `.`, a link to a file, a file behind a link to a folder), each quoted: when the guard lets a form pass, the real `prettier` of the repository changes no file but those that the words name, compared by real path. At least 20 forms that pass change a file. Test: `test/starter/guard-fewer-questions-programs.test.ts`
- **guard-fewer-questions/AC-16** — `sed -i s/a/b/ a.ts`, `sed -i.bak s/a/b/ a.ts`, `sed -ni p a.ts`, `sed -I s/a/b/ a.ts`, `sed --in-p s/a/b/ a.ts`, `sed -i s/a/b/ src/*.ts`, `cp a.ts b.ts && sed -i s/a/b/ b.ts`, `find . -name x -exec sed -i s/a/b/ {} \;`, `perl -pi -e s/a/b/ a.ts`, `perl -i -pe s/a/b/ a.ts`, `perl -w -0777pi.bak -e x a.ts` and `mise exec -- perl -pi -e x a.ts` are refused with the text for in place, with `sed` or `perl` as `<program>`. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-17** — `python3 -c 'print(1)'`, `python -c x`, `python3.12 -Ic x`, `python3 -cx`, `env python3 -c x`, `pnpm exec python3 -c x`, and `python3`, `python3 -` and `python3 -u - a.md` with a here-document, and `python3 <<< x`, are refused with the text for `python`. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-18** — These keep asking, with the texts of now: `python3 x.py`, `python3 x.py -c a`, `python3 x.py` with a here-document, `python3 -m json.tool a.json`, `python3 -mjson.tool` with a here-document, `echo x | python3 -`, `python3 --version`, `perl x.pl -i`, `perl -Mstrict -e 1`, `perl -ne print a.ts`, `ruby -i -pe x a.ts`, `gawk -i inplace x a.ts`, `python3 -mcProfile x.py`, `python3 -Werror::DeprecationWarning x.py`, `sed -finit.sed a.ts`, `node -e 1`, `node <a script outside the repository>`, `env` and `jq . a.json`. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-19** — `for f in a b; do echo $f; done`, `while :; do sleep 1; done`, `until false; do sleep 1; done`, `cat a | while read x; do echo $x; done`, `if true; then for f in a; do cat $f; done; fi` and `ls; for f in a; do cat $f; done` are refused with exactly the text for a loop. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-20** — `while :; do git push; done`, `for f in a; do rm $f; done` and `for f in a; do pnpm lint; done` stay refused with the text of #12, without the text for a loop. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-21** — For the `tester`, `pnpm typecheck`, `pnpm exec eslint --max-warnings 0 test/a.test.ts`, `pnpm exec prettier --check test/a.test.ts` and `pnpm exec eslint src > /dev/null` pass. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-22** (risk) — For the `tester`, these stay refused with #17: `pnpm typecheck --watch`, `pnpm run typecheck`, `pnpm lint`, `pnpm exec tsc --noEmit`, `pnpm exec eslint --fix test/a.test.ts`, `pnpm exec eslint --output-file=x test`, `pnpm exec eslint -c x test`, `pnpm exec eslint test/*.ts`, `pnpm exec prettier test/a.test.ts`, `pnpm exec prettier --write test/a.test.ts`, `pnpm exec prettier --check --write test/a.test.ts`, `pnpm exec prettier --check test > src/x`, `npx eslint test`, `node -v`, `sort a` and `pnpm new:resource customers --roles user`. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-23** (risk) — Given `hooks` in the environment and nothing that differs, then one command of each kind under "What passes" in front of `&& git commit -m x`, and in front of `&& git push origin HEAD`, is refused with the text of #35. Test: `test/starter/guard-hook-line.test.ts`
- **guard-fewer-questions/AC-24** — Given the entry point on a real repository, then `sed -i s/a/b/ a.ts` ends with code 2 and the text on stderr, `node -v` with code 0 and no output, and `sort -o b a` with code 0 and the JSON of a question. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-25** — `prettier --write` asks for a file in the temp directory, `.claude/hooks/x.mjs` (example), `.claude/settings.json`, a file in a folder that is a link to `.claude/hooks`, and one of two files that asks, each with its question of point 5 or of Edit. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-26** — `if [ -f a ]; then echo x; fi`, `case a in a) ls;; esac`, `{ ls; }`, `! ls`, `[[ -f a ]]`, `((i++))`, `select x in a; do echo $x; done`, `read x` and `set -e` keep asking with the texts of now. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-27** (risk) — For the `reviewer`, every command of AC-21, `pnpm test:unit`, `node -v`, `cut -c1 a`, `sort a` and `pnpm new:resource customers` stay refused with #20. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-28** — Given the same as in AC-23, then `pnpm test:unit && git commit -m x`, `pnpm exec vitest run a && git commit -m x` and `prettier --check a && git commit -m x` pass. Test: `test/starter/guard-hook-line.test.ts`
- **guard-fewer-questions/AC-29** — For the `tester`, `pnpm test:unit test/a.test.ts` passes, `pnpm test:unit --update` asks, and `pnpm run test:unit test/a.test.ts`, `pnpm run test:unit --update` and `./pnpm run test:unit src` stay refused (#17). Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-30** — `pnpm new:resource`, `pnpm new:resource customers --roles`, `pnpm new:resource customers --roles user --force`, `pnpm new:resource customers --roles $X`, `npm new:resource customers --roles user`, `echo x | xargs pnpm new:resource customers --roles` and a link `scripts/x.mjs` (example) to `scripts/kit/pr-merge.mjs` with the words `customers --roles user` do not pass. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-31** — `node -v x`, `node -p 1`, `npm -v`, `pnpm -v x`, `mise`, `mise ls --json`, `mise which`, `mise which --plugin`, `mise which node bun`, `mise which $X`, `mise which gh` and `mise install` keep the verdict and texts of now. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-32** (risk) — `sort .git/HEAD` stays refused (#5); `sort a > .claude/hooks/x.mjs` asks and `sort a > ../x` is refused, each with the text of `cat a > <the same>`. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-33** (risk) — Given `a.ts` in the root and in `src`, then `find src -name x -execdir prettier --write a.ts \;`, the same with `-okdir`, and `find src -name x -execdir pnpm exec prettier --write a.ts \;` ask with the text of now. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-34** — `sed -n 1p a.ts`, `sed -es/i/x/ a.ts`, `sed -n -e p a.ts` and `echo for f in a` pass. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-35** (risk) — `npx pnpm -v`, `npx -y node --version`, `npx mise ls`, `npx mise which node`, `pnpx node -v`, `npx sort a`, `npx cut -c1 a`, `npx tr a b`, `npx uniq a`, `pnpx sort a`, `npx --no-install sort a`, `npx pnpm new:resource customers`, `npx pnpm test:unit src`, `npx node scripts/kit/new-resource.mjs customers`, `pnpx node scripts/kit/new-resource.mjs customers --roles user` and `pnpx prettier --write src/a.ts` (example) ask; `pnpm exec sort a` and `mise exec -- node -v` pass. Test: `test/starter/guard-fewer-questions.test.ts`
- **guard-fewer-questions/AC-36** (risk) — For the `tester`, `pnpm exec eslint --format=./test/x.mjs test`, the same with `--format ./test/x.mjs`, `-f ./test/x.mjs` and `-f./test/x.mjs`, and `pnpm exec eslint --format=/tmp/x.mjs test` stay refused (#17); `pnpm exec eslint --format=json test/a.test.ts` passes. Test: `test/starter/guard-fewer-questions.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| One line with a refused form and a question | Refused; the question comes back when the agent runs the rest (AC-1, the fourth command) | n/a |
| `pnpm --dir <root> add zod` | Refused with the route; `pnpm add zod` then asks as now (AC-2) | n/a |
| A change of the same text in many files | One Edit per file; a repository script when there are many | n/a |
| `prettier --write` on a file that the same line makes | Asks: the guard looks before the line runs and does not find the file | n/a |
| `time for …` or another wrapper in front of a loop | Stays refused with the text of #12 | n/a |
| A `sort` or `uniq` of another system than GNU | The same table. An option behind the file can be read as a file there: `uniq` asks about it, and `sort` only reads it | n/a |
| An app has more `ask` rules for Edit in its own settings | The guard does not see them: it knows only the files of point 5. `prettier --write` passes there | n/a |
| `node -v` in a folder with another version | Passes; it only prints | n/a |

## Also affects

**Tests that change on purpose.** Measured on 29 December 2026 with a throwaway copy of the guard in which this spec was tried: of the 5,797 tests that load the guard these eleven went red, and no other. The build measures this again on the real code, and the PR gives that list.

| Test | Row | Old | New |
|---|---|---|---|
| `test/hooks/hard-core-rows.ts`, `guard-hard-core/AC-5: app: …` | `pnpm typecheck` | app `AADD` | `AAAD` |
| the same | `pnpm exec prettier --check src/a.ts` | app `AADD` | `AAAD` |
| the same | `mise exec -- pnpm --version` | app `QQDD` | `AADD` |
| `test/support/guard-line-rows.ts`, `starter-guard-commands/AC-22: … passes` | `sed -i s/a/b/ src/a.ts && git commit -m x` | passes | refused (#36): the row moves to a test of its own |
| the same | `sed -i -e s/a/b/ src/a.ts && git commit -m x` | passes | refused (#36), the same |
| `test/starter/guard-sed-options.test.ts`, `starter-guard-commands/AC-37: … passes` | `sed --in-p s/a/b/ src/a.ts` | passes | refused (#36), the same |
| `test/starter/guard.test.ts`, `S1 shell keywords: asks` | `while :; do sleep 1; done` and `for f in a b; do echo $f; done` | asks | refused |
| `test/starter/guard.test.ts`, `B4 pnpm scripts with extra arguments ask: asks` | `pnpm test:unit src/a.test.ts` | asks | passes |
| `test/starter/guard.test.ts`, `m1 directory targets are judged by what lands in them: asks` | `sed -i s/a/b/ src/*.ts` | asks | refused |
| `test/starter/guard.test.ts`, `m3 hook and settings files ask: asks` | `sed -i s/a/b/ .claude/hooks/x.mjs` | asks | refused |
| `test/starter/guard-script-names.test.ts`, the row of `new:resource` | `node scripts/kit/new-resource.mjs invoices` | asks | passes |

The three rows of `ORDINARY` and the five of `guard.test.ts` each have a line in `test/hooks/dropped-rows.json`, which the owner lands with the PR (spec `rolhek-leerpunten`).

`pnpm exec prettier --write src/a.ts` in `hard-core-rows.ts` keeps `QQDD`: that test has no such file.

**Living specs and the design**, changed in the same PR by the main session:

- `docs/plans/backlog/starter-design.md`:
  - "Tester check", the sentence on Bash: after "`pnpm exec playwright test`)" comes ", the checks of its own files (`pnpm typecheck`, and `eslint` and `prettier --check` through `pnpm exec`, with the options the guard knows and without one that rewrites; spec `guard-fewer-questions`)". "Anything else is refused" stays, and is true again.
  - The table gets row 36: `A known wrong form that has a right one: pnpm --dir with its own folder, sed and perl in place, python with its script in the command, a loop` | spec `guard-fewer-questions` | KEEP (refuse) | `test/starter/guard-fewer-questions.test.ts`. Under the totals: "#36 was added later (the owner said yes on 29 December 2026): 36 categories, 25 KEEP, 11 KIT."
  - "What the hook is, honestly (decision 11)", the last two sentences: "So the hook is an allow-list with an ask fallback. It refuses the KEEP rows and the clearly dangerous forms. It also refuses a known wrong form that has a right one, and names the right form, so that an unattended agent goes on by itself (#36, spec `docs/template/specs/guard-fewer-questions.md`). Anything else it does not recognise as safe asks the user, and a false positive there asks rather than refuses."
  - The list below it: `cut sort uniq tr` join the read tools, with "(`sort` and `uniq` only in a form that writes nothing)"; `while` leaves the keywords that ask, and "A `for`, `while` or `until` loop is refused (#36)." follows; "A `pnpm` script by name with extra arguments asks" gets ", except `test:unit` with what `vitest run` may have and `new:resource` in its own form"; the sentence on the dev tools gets "`prettier --write` passes on files named one by one that Edit may change without a question."
  - Decision 11 in the list of decisions: "It refuses the KEEP rows, clearly dangerous forms and, since 29 December 2026, a known wrong form that has a right one, with the right form in the text (#36); it asks about anything else it does not recognise as safe, and prefers ask to refuse for a false positive there."
- `docs/template/specs/starter-guard-commands.md`:
  - The two `sed -i … && git commit -m x` commands leave the rows "Stays allowed, when nothing differs", and `sed --in-p s/a/b/ src/a.ts` the row "Stays allowed" of part D. Under each table: "Refused since spec `guard-fewer-questions` (#36): `<the commands>`." So AC-22 and AC-37 stay true for their rows.
  - The row `sed` of the writers on the free list gets "; in place it is refused anyway (#36)".
  - Part C, first sentence, gets: "Only `new:resource` in the form of spec `guard-fewer-questions` passes." The command `node scripts/kit/new-resource.mjs invoices` leaves the row "Ask" of part C, so AC-28 and AC-29 stay true.
  - "Out of scope": "New programs on the allow-list of the guard (later: spec `guard-fewer-questions`)."
- `docs/template/specs/guard-hard-core.md`, "Ordinary work": `pnpm typecheck` moves to the row `AAAD`, `AAAD`.
- `docs/template/specs/guard-package-launchers.md`, "Ordinary work": `pnpm exec prettier --check src/a.ts` moves to the row `AAAD`, `AAAD`, and `mise exec -- pnpm --version` to `AAAD`, `AADD`. "No change in the app" there stays true for that spec.
- Read and unchanged: `starter-guard-gaps.md`, `starter-guard-brackets.md` (its `for` runs in the cage, not through the guard), `guard-one-reader.md` (AC-6 has no loop among the forms that ask), `guard-text-commands.md`, `guard-gaps-followup.md`, `app-lessons.md`, `kit-schema-from-ci.md`, `kit-update-apply.md` and `kit-update-text.md`. Searched: `sed -i`, `python`, `--dir`, `for`, `while`, `sort`, `--write`, `test:unit`, `typecheck` and `new:resource` in `docs/template/specs` and `test`.

**Files and checks**

- `starter/hooks/guard.mjs`: also the comment at its top (the refusals get #36). What `isFreeSed` says of a backup is no longer reached; it stays, so #35 does not change here.
- `starter/CLAUDE.kit.md` does not change: it is full, and the refusal carries the explanation. No text in `starter/`, the shared skills or the agents tells an agent to use a form that is now refused; searched the same words there. `starter/.claude/settings.json` does not change.
- `docs/template-changelog.d/`: a new fragment named after the branch, `soort: gewijzigd`, on what now passes, what is refused with its route, and that a running app gets it with the next update of its kit.
- `.kit/floor.json`: unchanged; no listed title of `test/starter/guard.test.ts` changes. The PR touches files on the floor, so its body opens with `Protection:`, `Proof:` and `Undo:`, and names the table rows above.
- `.kit/starter.json` and `.kit/baseline.json`: unchanged; they name no file of this work.
- `.kit/parser-keywords.json`: `--rollen` now also stands in the guard. When `pnpm check:language` asks for it, an entry of class `cli` for `starter/hooks/guard.mjs`, as `scripts/kit/new-resource.mjs` has.
- Checks: `pnpm ratchet`, `pnpm check:language`, `pnpm check:budget` with a `Factory-growth:` line, `pnpm check:floor`, the starter tests. Not touched: `check:migrations`, `check:secdef`, `test:db`, `test/security/app/resources.ts`, permissions, the role gate, `allowed-tools`.

## Out of scope

- The role gate of the template and the code that both guards share.
- `env`, a script outside the repository, dependencies, hooks and settings, and every program the guard does not know: they keep asking.
- `cut`, `sort`, `uniq` and `tr` for the `reviewer` and the `tester`, and as a filter in front of `xargs`.
- Other tools that rewrite files (`eslint --fix`, `pnpm lint --fix`): they keep asking.
- A new release of the starter, and the running trial app.

## Test plan

1. The tester writes AC-1 to AC-36, the fixture and the changed rows. The fixture is a copy of the list of the trial with `<root>` for the app folder; the paths in it are already shortened and it holds no name or secret. Green before and after, against a rule that is too wide: AC-3, AC-7, AC-12, AC-14, AC-18, AC-20, AC-22, AC-23, AC-26 to AC-28, AC-30, AC-31, AC-33 and AC-34, and most rows of AC-29, AC-35 and AC-36, which came from the reviews and were red against the first build. AC-6 and AC-25 are red only on their text. All others are red first.
2. The generated commands of AC-8 and AC-15 run without a shell, in a fresh folder in the temp directory, with only names that stay inside it.
3. The developer builds until green, and runs all tests that load the guard again. A row outside the table above that turns red is a stop, not a change.
4. Two extra readers, the reviewer and the skill `security-review`.
5. Already tried with the throwaway copy: the trial gives 17 refused, 8 pass and 3 ask. Of 195 rows of the criteria, each gave the verdict of this spec. Of 6,000 generated forms of `sort`, 2,347 passed and 771 wrote a file, none of them one that passed; of 6,000 of `uniq`, 1,785 and 231, also none. Of 350 forms of `prettier`, 240 passed; those changed only files that their words name, by real path.

## Open questions

- **OV-1 ✅ decided** — `pnpm new:resource <name>` without roles passes too: it makes one new file, the skeleton of the spec. The plan the owner agreed to lets `new:resource` pass with its known options (29 December 2026).
- **OV-2 ✅ decided** — May the `tester` run `prettier --write` on its own test files? The decision names its test paths as a limit for `prettier --write`, and also says "no rewriting" for the tester. No: it stays refused. `prettier --check` shows the tester which file is wrong, and the developer formats it. Chosen on our recommendation; the PR names it and the owner decides by landing it.
- **OV-3 ✅ decided** — A known wrong form is refused with its route, harmless passes, real risk and the unknown keep asking; the lists of this spec (owner, 29 December 2026).
- **OV-4 ✅ decided** — The `tester` gets `pnpm typecheck`, and `eslint` and `prettier --check` through `pnpm exec`. On 29 December 2026 the owner chose to take the other finds of the trial about the guard along in this work, and one of them was that the tester could not check its own files. This is the only place where a refusal of today becomes a pass. Chosen on our recommendation; the PR names it and the owner decides by landing it.
- **OV-5 ✅ decided** — `while` and `until` are the same class as the agreed `for`, and `perl` in place the same as the agreed `sed -i`, so they are refused with the same text. Chosen on our recommendation; the PR names them and the owner decides by landing it.
