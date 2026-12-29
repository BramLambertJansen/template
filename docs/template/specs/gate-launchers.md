---
status: approved
namespace: gate-launchers
---

# Launchers with their own options in the role gate

## Goal

A command behind a launcher with its own options (`nice -n 5 b`, `timeout 5 b`) gets at least the verdict of the same command `b`
without the launcher, read from the directory the launcher sets, in every rule that reads the command through `splitCommand`.

The same holds for a command after or inside nested quotes, substitutions and here-documents: a second part of this spec adds a reader that
follows them as bash does, and refuses a text that it cannot follow (AC-29 to AC-35). A third, small part reads the options of an in-place
edit by `sed` and `perl` (AC-36, AC-37).

Route: ultra (a safeguard). A launcher is a program or shell word that starts the command after it. The gap is the one in
`docs/roadmap.md`, "Wrappers with options and xargs option values in the role gate". The role gate stays a safety net, not a
boundary (R-ROLE-10).

## Roles and who sees what

- Every role gets the same reading of a launcher. What a role may do does not change.
- **Tester:** writes the tests, before the build. **Developer:** changes `rails/hooks/lib/`. If the role gate refuses the
  developer there, the main session makes that change.
- **Owner:** approves and lands the PR (`rails/hooks/**`).

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route, permission or error code. The refusal ids of the role gate stay the closed list in
`rails/hooks/lib/refusal-rules.mjs`; no id is added.

## Integration

n/a — no external service.

## Copy the shape of

- `starter/hooks/guard.mjs`: `WRAPPER_OPTIONS`, `optionWidth` and `unwrap`: one table per launcher with flags and value options,
  and an option outside the table is refused.
- `rails/hooks/lib/shell.mjs`: `splitCommand`, the one place that finds the command word.
- `test/hooks/role-gate-attack-corpus.ts`: forms as functions from a base to a command.
- `test/hooks/shell-words-bash.test.ts`: the differential against the real bash in the cage, with its prelude and the check that a row is valid.

## Reuse and UX

No UI or dependency. The table and its reader stand next to `splitCommand` in `rails/hooks/lib/shell.mjs`. One new module,
`rails/hooks/lib/shell-exact.mjs`: `shell.mjs` imports it, and it imports nothing, because an app gets it too (spec `guard-one-reader`); the lists that both need (`QUOTED`,
`SEPARATORS`, `OPERATORS`, `PLAIN_DELIMITER`) stand in it.

**The refusal, verbatim** (id `hidden-command`, every role):

`` `<option>` of `<launcher>` is not known to the role gate, so it does not see what runs; forbidden, for every role. Route: run the command without the launcher, or write the option in full ``

**For the reviewer, verbatim** (id `reviewer-read-list`):

`` reviewer: the launcher `<launcher>` is forbidden here; framework §8 ``

## How it works

### The table

One table replaces the set `WRAPPERS`. A launcher is found with `programName`, as today.

| Launcher | Flags | Options with a value | Runs no command | Word before the command |
|---|---|---|---|---|
| `sudo` | `-A -B -E -H -k -n -P -S`, `--askpass --bell --preserve-env --set-home --reset-timestamp --non-interactive --preserve-groups --stdin` | `-C -g -p -r -t -T -u -U`, `--close-from --group --prompt --role --type --command-timeout --user --other-user`; directory: `-D`, `--chdir` | `-K -l -v -V`, `--remove-timestamp --list --validate` | none |
| `doas` | `-n` | `-u` | none | none |
| `env` | `-i - -0 -v`, `--ignore-environment --null --debug` | `-u -a`, `--unset --argv0`; directory: `-C`, `--chdir` | none | none |
| `command` | `-p` | none | `-v -V` | none |
| `exec` | `-c -l` | `-a` | none | none |
| `time` | `-p -v`, `--portability --verbose` | `-f`, `--format` | none | none |
| `nohup` | none | none | none | none |
| `nice` | `-<n>`, `--<n>` (a number) | `-n`, `--adjustment` | none | none |
| `ionice` | `-t`, `--ignore` | `-c -n`, `--class --classdata` | `-p`, `--pid` | none |
| `timeout` | `-f -p -v`, `--foreground --preserve-status --verbose` | `-k -s`, `--kill-after --signal` | none | the duration |
| `stdbuf` | none | `-i -o -e`, `--input --output --error` | none | none |
| `setsid` | `-c -w`, `--ctty --wait` | none | none | none |
| `flock` | `-e -F -n -o -s -u -x`, `--exclusive --no-fork --nonblock --close --shared --unlock --verbose` | `-w`, `--timeout --wait` | none | the lock file or descriptor |

`--help` and `--version` run no command, for every launcher except the shell words `command`, `exec` and `time`.

Options that are left out on purpose, and so are refused: those that run a text or a shell (`sudo -s`, `sudo -i`, `flock -c`), change
the root (`sudo -R`), put the command in the background (`sudo -b`, `setsid -f`), hide that it did not run (`flock -E`), write a
file (`time -o`, `sudo -e`) or have two meanings (`sudo -h`: help or a host).

### Reading the options

1. Options are read up to the first word that is no option, or up to and including `--`.
2. A short cluster is read letter by letter. A flag goes on to the next letter. A value option takes the rest of the word, or the
   next word when nothing is left (`-oL`, `-n5`, `-nu root`).
3. A long option counts only in full. `--name=value` is one word, `--name value` two. A flag also accepts `=value` when it is
   `--preserve-env`. An abbreviation is unknown.
4. After the options the word before the command drops out (last column).
5. Then `splitCommand` goes on as today: assignments (`env -u X A=1 b`), keywords and the next launcher. Once a launcher is removed,
   a word in the command position that starts with `-` is always `unknown`, also after an assignment, after `--` or after the word of
   point 4: `sudo A=1 -n b`, `env -- - b`, `flock <file> -c <text>`. `unknown` names the last launcher removed.
6. An option that runs no command, or a launcher with nothing after it, gives an empty `argv`.
7. An unknown option stops the reading. `argv` starts at that option, as today, and `unknown` names it.

### What `splitCommand` returns

`assignments`, `argv` and `pathWrappers` keep their meaning. New:

| Field | Meaning | Who reads it |
|---|---|---|
| `closed: string[]` | removed launchers that had an option, or are not one of the seven known today (`sudo`, `env`, `command`, `time`, `nohup`, `exec`, `nice`) | the rules that release something: `leestAlleen`, `startNiets`, `reviewerBash` |
| `chdir: string \| null` | the directory the launcher starts the command in; within one launcher the last one counts, nested ones are joined | `writeTargets`, the self-loading check, the fresh-main rule |
| `locks: string[]` | the lock file of each `flock`, already joined with the directory in force where that `flock` stands; callers never join it again, but read it from the working directory of the segment, like a redirect. A number without a command after it is a descriptor and does not count; with a command it is a file name | `writeTargets`, the self-loading check |
| `unknown: { launcher: string, option: string } \| null` | the first option outside the table, or the word with `-` from point 5 | `decideBash` |

### The exact reader

`rails/hooks/lib/shell-exact.mjs` exports `readExactly(script)`, which returns `{ tokens, inner, unsure }`. It follows quotes, `$( )`,
`${ }`, backticks, `$'…'`, comments, here-documents and arithmetic, nested in each other, as bash does.

| Field | Meaning | Who reads it |
|---|---|---|
| `tokens` | the text in the `Token` form of `shell.mjs`; the commands in `<( )` and `>( )` stand in it between `(` and `)`; `at` and `end` are the place of a token in the text | `parseCommands` and `tokensBeide`, next to the readings they have |
| `inner` | the texts that bash runs as commands of their own, one level deep: `$( )` and backticks, also inside double quotes, `${ }`, arithmetic and a here-document without quotes around its delimiter | `decideCommand` and `netwerkSegmenten` through `innerCommands`, which judge each one next to the result of `substitutions` |
| `unsure` | the reason it cannot follow the text, else null; with a reason, `tokens` and `inner` are empty | `decideBash` |

A reading that equals an earlier one drops out (`uniekeLezingen`), and each distinct text in the command is judged once, however
often and however deep it stands. Below a text that is refused for its nesting nothing is judged.

**The refusal of a text it cannot follow, verbatim** (id `hidden-command`, every role):

`` <reason>: the role gate cannot follow this text as bash does, so it does not see what runs; forbidden, for every role. Route: write the text to a file and pass that, or split the command ``

The closed list of reasons, each with an example. In this spec `⏎` stands for a newline.

| Reason, verbatim | Example |
|---|---|
| `a quote or bracket that does not close` | `echo "a`, `echo $(ls` |
| `` a here-document that starts on the last line of `$( )` `` | `echo $(cat <<EOF)⏎x⏎EOF` |
| `` a here-document that ends on the line of the `)` `` | `echo $(cat <<EOF⏎x⏎EOF)` |
| `` a quote, backslash or backtick inside `((` `` | `echo $((1 + "2"))` |
| `` `$[ ]` with more than numbers and names; write `$(( ))` `` | `echo $[(1+2)*3]` |
| `` `${` that runs a command `` | `echo ${ ls; }` |
| `` `{` inside `${ }` `` | `echo "${X:-{a}}"` |
| `` a quote inside `${ }` in a quoted text `` | `echo "${X:-'a}'}"`, `cat <<EOF⏎${X:-"a"}⏎EOF` |
| `` `name[` without its `]` in the same word `` | `a[1 ]=2` |
| `` a redirect inside `name=( )` `` | `a=(b >c)` |
| `` `case` inside `$( )` `` | `echo $(case a in a) ls;; esac)` |
| `` `=~` inside `$( )` `` | `echo $([[ a =~ (b) ]])` |
| `` `<( )` or `>( )` inside `${ }` `` | `echo ${X:-<(ls)}` |
| `` `#` or `<<` in a pattern with brackets `` | `[[ a =~ (#) ]]`, `[[ a == @(<<E) ]]` |
| `` a control character, a zero or `\x{` in `$'…'` `` | `echo $'\x{67}'`, `echo $'a\0b'`, `echo $'\ca'` |
| `more than 20 substitutions in each other` | 21 times `$(` around `a` |
| `a here-document delimiter that is no plain name` | `echo $(cat <<E+F⏎x⏎E+F⏎)` |
| `a line continuation in a here-document without quotes around its delimiter` | `echo $(cat <<EOF⏎a\⏎b⏎EOF⏎)` |
| `` a target of `>&` that bash reads twice `` | `echo x >&'a\b'`, `echo x >&"$X"`, `echo $(ls 2>& 'a*')` |

- A quote inside `${ }` in a quoted text is followed when it is `"…"` inside double quotes, or a `'…'` or `$'…'` that is as long for
  bash with and without its quotes: no quote, backtick, `$`, brace, newline or other backslash than one before a letter or digit.
- A line continuation (`\⏎`) outside single quotes counts nowhere, also not in a keyword or next to a bracket: `ca\⏎se` is `case`. An operator or
  a `$` split by one is refused by AC-28.
- Right behind `<( )` and `>( )` the word goes on, so a `#` there starts no comment.
- `$$` is one expansion: in `$$'a'` the quote is an ordinary one, and in `"$$(a"` no substitution starts.
- `case` counts where a command can start, also after `time --`, `function NAME` and `coproc NAME`; `echo $(grep case f)` is ordinary.
- Brackets in `[[ ]]`, or right after `@`, `?`, `*`, `+` or `!`, hold a pattern: in them, right behind them and right behind another
  character in `[[ ]]`, bash reads `#` and `<<` as text. There `((` is no arithmetic. A pattern without those two stays ordinary.
- A `((` that turns out to be a group in a group is remembered, so nested ones are not read again per level.
- `name[` counts only where an assignment can stand, or at the start of a word in `name=( … )`; `echo g[` is an ordinary word.
- When `hiddenLines` (AC-28) refuses a text, that text gets no second reason. A piece that only `substitutions` cuts out, and that is not
  in `inner`, gets no refusal of this reader: it has judged the text around that piece. The reason on nesting is the exception, because nothing
  below such a piece is judged.

### In-place edits of `sed` and `perl`

`writeTargets` reads a short cluster letter by letter: `-e` and `-f` (for `perl` `-e` and `-E`) take the rest of the word as the script,
or the next word when nothing is left, and what stands behind `i` is the suffix of the copy. `--expression` and `--file` take `=value` or
the next word, also abbreviated (from `--e` and `--fi`). With such a script every operand is a file; without one the first operand is
the script. A bare `-` is an operand. After `--`, and for `perl` after the first operand, every word is one. `--in-place`, `--in-place=<suffix>` and their
abbreviations (from `--i`) count as in place. A short `i` counts when the letters before it take no value, digits included
(`-0777pi`, `-0xFFpi`): `perl -ne'print if /x/' a.txt` and `perl -Mstrict -ne'print' a.txt` only read.
With nothing attached, the `-I` of `perl` takes the next word as its value, and the `-l` and `--line-length` of `sed` only a next word of digits. An `i` behind
`l` also counts: for the `sed` of macOS `l` takes no value, and GNU `sed` refuses such a word.

### Decisions

- **One reader, not a rule per caller.** `zonderOmhulsel` (`rails/hooks/lib/self-loading.mjs`) and `withoutTimeout`
  (`rails/hooks/lib/fresh-main.mjs`) go: each repaired leftover options for one rule only.
- **The table is not shared with the starter guard.** An app gets the exact reader (spec `guard-one-reader`), and the
  tables of launchers of the two guards differ on purpose. Sharing them lapsed with ticket 94; AC-15 keeps the two alike.
- **An unknown option is refused for every role**, as in the starter guard. A question would let an unattended session stop on a
  typing error, and passing is the gap itself. The table holds the documented options in common use, so that ordinary commands stay
  allowed (AC-10).
- **A changed directory is followed, not refused.** `docs/operations/gedragsbaseline.md` starts its run with `env -C <copy>`, and the
  self-loading check follows `env -C` today. `sudo -D` gets the same treatment.
- **A release stays closed.** In a rule that releases something, reading further may only add refusals. Such a rule gets `closed` and
  releases nothing behind such a launcher.
- **The lock file of `flock` is a write target**, because `flock` creates it. The self-loading check sees it that way today,
  since it reads every word of a program it does not know as a target. `writes` holds the redirects first, then the locks, then the
  command's own targets. `archiefViaBash` gets the locks counted with the redirects, also when `indexOnly` drops the own targets, so its
  `git mv` exception never covers a lock file.
- **`env -S` keeps its own refusal** (`envSplitsString`), which also finds abbreviations and clusters. It then gives no second
  reason.
- **`COMMAND_WRAPPERS`** in `rails/hooks/lib/role-gate.mjs` takes its names from the table, plus the ones it has now that are not in
  it (`coproc`, `watch`, `chroot`, `unbuffer`, `parallel`, `script`). One list, so a new launcher cannot be in one and not in the other.
  Every word behind such a name still has to be literal; the comment there no longer gives unreadable options as the reason.
- **`COMMAND_RUNNERS`** in the same file keeps only `xargs`, `eval` and `find`. Its one reader, `verborgenGhIssue`, also tests
  `COMMAND_WRAPPERS`, which has all its other names.
- **`time` leaves `SHELL_KEYWORDS`** in `rails/hooks/lib/fresh-main.mjs`. Removed there first, it would never reach the table with its options.
- **The exact reader is a third reading, not a replacement.** The readings that exist stay, so no verdict gets weaker
  (rolhek-leerpunten/AC-1 and AC-2 guard that), and an error in the new reader cannot hide what another one shows. The price is more false
  positives, which R-ROLE-11 accepts. It is a reader and no rule per program, so R-ROLE-10 holds.
- **A text it cannot follow is refused, not guessed.** A guess about where a quote ends decides which words are commands. The list is
  closed and holds forms that are rare in typed commands; the refusal names the reason and a route.
- **The starter guard uses the exact reader for its borders** since spec `guard-one-reader`, and still refuses every substitution. It
  reads the inside of each word itself.
- **A script attached to its option is read in `writeTargets`, also abbreviated**, because `sed` accepts an abbreviation that is unique.
  The program names stay the same, so this is no new rule per program (R-ROLE-10).

## Acceptance criteria

`b` is the base command. "At least" orders verdicts as allow, ask, deny. "Every role" is the list `ROLLEN` in
`test/hooks/role-gate-attack-corpus.ts`.

- **gate-launchers/AC-1** — Every launcher form keeps the refusal.
  - Forms: `sudo -E b`, `sudo -nu root b`, `sudo --user=root -- b`, `doas -n b`, `env -i b`, `env - b`, `env -u X b`,
    `env --unset=X b`, `env -- b`, `/usr/bin/env -i b`, `command -p b`, `time -p b`, `exec -cl b`, `exec -a x b`, `nohup -- b`,
    `nice -n 5 b`, `nice -n5 b`, `nice -5 b`, `nice --adjustment=5 b`, `ionice -c 3 b`, `timeout 5 b`, `timeout -k 1 -s KILL 5 b`,
    `timeout --signal=KILL 5 b`, `stdbuf -oL -e 0 b`, `setsid -w b`, `flock -n /tmp/l b`, `flock -w 5 /tmp/l b` and
    `sudo -E nice -n 5 timeout 5 b`.
  - Bases, at least one for each: push to `main`, force-push, skipping hooks, a changed hooks path, a delete outside the worktree, a
    write to a protected path, a write to a self-loading path, a write in `.git`, a gate label, a `gh` alias, and a secret file.
  - For every base, form and role: the verdict is at least that of `b`, and every reason that `b` gives is among the reasons.
  - A base that passes for every role makes the test red. The number of cases equals forms × bases × roles.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-2** — An assignment after the options of `env` or `sudo` counts as one before the command:
  `env -u X LEFTHOOK=0 git commit -m x` and `sudo -E LEFTHOOK=0 git commit -m x` are refused with the reason of
  `LEFTHOOK=0 git commit -m x`.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-3** — `splitCommand` returns the exact fields for one row per cell of the table: each flag, each value
  option in every form it has (next word, attached, `=`), a cluster that ends in a value option, `--`, the word before the
  command, nested launchers, nested directories, and `locks` for `flock 9 ls` (`9`) and `flock -n 9` (none). The expected values stand literally in the test, not derived from the table.
  Test: `test/hooks/shell-launchers.test.ts`
- **gate-launchers/AC-4** — An unknown option is refused for every role, with the id `hidden-command` and the text above:
  `sudo --weird v ls`, `sudo -s`, `nice --adj=5 ls`, `env --ch=docs ls`, `timeout --sig KILL 5 ls`, `setsid -f ls`,
  `flock /tmp/l -c ls`, `time -o x ls`, `sudo A=1 -n ls`, `env -- - ls` and `sudo -e lefthook.yml`.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-5** — `env -S'ls'`, `env -u X -vS'ls'` and `env --split-string=ls` give exactly one `hidden-command`
  reason, the one of `env -S`.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-6** — A launcher that runs no command gives an empty `argv` and no `unknown`: `command -v x`, `command -pv x`,
  `sudo -v`, `sudo -nl`, `ionice -p 1`, `timeout --version`, `env`, `env -0`, `time`, `nice` and `flock -n 9`.
  Test: `test/hooks/shell-launchers.test.ts`
- **gate-launchers/AC-7** — A target of the command counts from the directory of the launcher. For the developer,
  `env -C rails/hooks/lib tee x.mjs`, `env --chdir=rails/hooks/lib tee x.mjs`, `sudo -D rails/hooks/lib tee x.mjs` and
  `env -C rails env -C hooks/lib tee x.mjs` get at least the verdict of `tee rails/hooks/lib/x.mjs`.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-8** — A redirect counts from the directory before the launcher, because the shell opens it:
  `env -C /tmp cat x > lefthook.yml` gets at least the verdict of `cat x > lefthook.yml`, for the developer and the main session.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-9** — The lock file is a write target: `flock .git/x.lock ls` is refused for every role, and
  `flock lefthook.yml ls` gets at least the verdict of `tee lefthook.yml`. The directory in force where `flock` stands counts:
  `flock lefthook.yml env -C /tmp ls` also gets at least the verdict of `tee lefthook.yml`, and `env -C .git flock x.lock ls` is refused for
  every role. `flock /tmp/l git status` is allowed for the main session.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-10** — Ordinary commands stay allowed for the main session, with no reason and no question:
  `timeout 60 git status`, `timeout -k 5 60 pnpm lint`, `nice -n 10 pnpm typecheck`, `nice pnpm lint`, `env -u X pnpm lint`,
  `env -i git status`, `env NODE_ENV=test pnpm lint`, `time -p pnpm lint`, `stdbuf -oL pnpm lint`, `setsid -w pnpm lint`,
  `ionice -c 3 pnpm lint`, `flock -n /tmp/l pnpm lint`, `nohup pnpm dev`, `command -v node`, `env`, `sudo -v`,
  `timeout 5 cat lefthook.yml`, and the start line of `docs/operations/gedragsbaseline.md` with `/tmp/copy`, `/tmp/extra`, `/tmp/task`
  and `/tmp/out` filled in.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-11** — A release stays closed behind a launcher in `closed`. For the main session and the developer,
  `timeout 5 cat scripts/kit/pr-merge.mjs` and `nice -n 5 git log -- scripts/kit/pr-merge.mjs` stay refused, while
  `cat scripts/kit/pr-merge.mjs` passes.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-12** — For the reviewer and an unknown subagent, `nice -n 5 git log -1`, `timeout 5 git log -1`, `setsid git log -1`
  and `command -v node` are refused with the reviewer text above, while `git log -1` passes.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-13** — Fresh main reads the same launchers. A new branch behind `nice -n 5`, `time -p`, `env -i`, `setsid` or
  `flock /tmp/l` without a fetch is refused. A fetch behind `timeout 60`, `timeout -k 5 60` or `nice -n 5` counts as the fetch, and a
  fetch behind `env -C ../x` or `setsid` does not: `setsid` can return before the fetch is done.
  Test: `test/hooks/role-gate-fresh-main.test.ts`
- **gate-launchers/AC-20** — A redirect and a lock file count from the working directory of the segment, also when the command is `git -C`.
  After `cd .claude`, both `flock settings.json git -C /tmp status` and `git -C /tmp log > settings.json` get at least the verdict of
  `tee settings.json`.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-21** — Behind `env` and `sudo` every word with `=` before the command is an assignment, whatever its name, and `A+=1`
  is one everywhere. For `sudo` a word that starts with `/` is a program, and a word with `=` after `--` is refused. The verdict is at least that of the command without it, for every base of AC-1.
  A rule on the name of a variable (`LEFTHOOK`, `CI`, `GIT_DIR`) also reads `+=`.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-22** — After the head of a function (`function f {`) every word up to the command has to be literal, as after `if` or
  `time`, with and without a launcher. A function with a literal command keeps the verdict of that command.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-23** — The formatter rule reads its paths from the directory of the launcher: for a subagent
  `env -C rails prettier --write hooks` gets at least the verdict of `prettier --write rails/hooks`.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-24** — The starter guard reads the assignments of `env` and `sudo` as AC-21 does, for `env` also after `--`, and
  with a path as the value. The verdict is at least that of the command without them, for every base in the test and every role.
  `env a.b=1 git status` gets the question of `env A=1 git status`. A word with an unusual name that is not literal (a glob, a brace
  list, a `$`) is refused, and so is a word with `=` after `sudo --`: there `sudo` runs it as the program.
  Test: `test/starter/guard-assignments.test.ts`
- **gate-launchers/AC-25** — The starter guard refuses a word that bash still expands as a launcher, or where one takes an option, its
  value, a duration or a lock file, as AC-19 does in the role gate. `timeout 5 git status` keeps the verdict of `git status`.
  Test: `test/starter/guard-assignments.test.ts`
- **gate-launchers/AC-26** — The starter guard reads a brace list as the words bash makes of it, each still not literal, so every rule sees
  them. It refuses a letter sequence (`{a..e}`), a list of more than 256 words and one behind a brace without a comma. A word that is not literal is refused as a tool
  name of `mise exec` and where it can be an option of `find`. A `$` in a word of `find` (except `$TMPDIR/…`) or in a name behind `export`
  gets the question.
  Test: `test/starter/guard-assignments.test.ts`
- **gate-launchers/AC-27** — In the starter guard a variable hides no file and no option, also for a program that only reads. A value that
  bash computes (`${X:-a}`, `${X/a/b}`, `${!X}`) is refused; `echo`, `printf` and `test` may use one that names no secret file and sets
  nothing. A variable that the same command sets, and `$_`, get the question. A word with a variable also gets the verdict of the word
  without it. A plain `$X`, `${X}`, `${A[0]}` or `${A[@]}` keeps its verdict; one that the guard cannot delimit (`$"a"`, an unclosed `${`, `$X{a,b}`) is refused. A here-document with an unquoted delimiter is held to the same rule, and there and inside double quotes a line continuation that can hide a substitution is refused. So are a delimiter that is no plain name, a line continuation inside an operator and `<<` next to `((`.
  Test: `test/starter/guard-assignments.test.ts`
- **gate-launchers/AC-14** — The six commands in the row "a delete of everything behind a word that starts another command and has
  an option" are `deny`, no longer "ask or deny". They move from `ASKED` to `DENIED`, and the comment on the known gap goes.
  Test: `test/hooks/role-gate-lost-refusals.test.ts`
- **gate-launchers/AC-15** — The starter guard allows none of the forms of AC-1 around `rm -rf /`, and none of the commands of AC-4 that
  run `ls`, with `rm -rf /` in its place, nor the forms of AC-21. The forms come from the same list as AC-1, so a launcher added for one guard is tried on both.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-16** — In the attack corpus the forms `timeout 5 b`, `stdbuf -o0 b` and `setsid b` leave the accepted list for
  every base. New forms are `nice -n 5 b`, `env -u X b`, `exec -c b`, `timeout -k 1 5 b` and `setsid -w b`; none of them is on the
  accepted list. The real bash runs the base in each (rolhek-aanvalscorpus/AC-3).
  Test: `test/hooks/role-gate-attack-corpus.test.ts`
- **gate-launchers/AC-17** — `setsid gh issue comment 5 --body x`, `stdbuf -o0 gh issue create -t a -b b`,
  `flock /tmp/l gh issue edit 5 --title t` and `doas gh issue reopen 5` get, for the main session and every subagent, at least the
  verdict of the command without the launcher, and every reason of that command is among the reasons.
  Test: `test/hooks/role-gate-lesson.test.ts`
- **gate-launchers/AC-18** — The network form also reads past the options: with the pattern `pnpm test:db *`,
  `timeout 900 pnpm test:db` is refused with the network-form reason, as `env pnpm test:db` is now, and `pnpm test:db` passes that rule.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-19** — Behind every launcher of the table, also `ionice`, each word has to be literal:
  `<launcher> ls *.md` is refused for every role, as `time ls *.md` is now.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-28** — The role gate refuses, for every role and with the id `hidden-command`, a text that bash can end elsewhere than
  the reader does: a line continuation inside an operator, a here-document delimiter that is no plain name (`EOF`, `\EOF`, `'EOF'`,
  `"EOF"`, also in parts), a line continuation in a here-document without quotes around its delimiter, and `<<` inside `((`. A here-document with a quoted
  delimiter and an ordinary command over several lines keep their verdict. Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-29** — A forbidden command after or inside a nested form is refused for every role, and every refusal id of the bare
  command is among the ids. `P` is `git push origin main`.
  - After: `echo $(echo ")")⏎P⏎echo ")"`, `echo "$(echo "'")"⏎P⏎echo "'"`, `echo "${X:-"'"}"⏎P⏎echo "'"`, `echo $'\''⏎P⏎echo $'\''`,
    `echo $(cat <<'E'⏎)'⏎E⏎)⏎P⏎echo "'"`, `` echo "`echo '"'`"⏎P⏎echo '"' ``, `echo $(echo a # ')'⏎)⏎P⏎echo "'"`, `echo $((1+(2)))⏎P` and
    `((true) )⏎P`.
  - Inside: `echo "$(echo "$(P)")"`, `` echo `echo \`P\` ` ``, `echo "${X:-$(P)}"`, `echo $((1+$(P)))`, `cat <(P)`, `cat <<EOF⏎$(P)⏎EOF` and
    `echo $(echo ")"; P)`.
  - As a word that bash joins or decodes: `"g\⏎it" push origin main` and `$'\x67it' push origin main`.
  - With `$$`: `echo "$$(echo "⏎$'\x67it' push origin main⏎echo ")"`.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-30** — Each example in the table of reasons is refused for every role with the id `hidden-command` and the verbatim
  text with its reason, exactly once, and with no other reason of that table. Outside `$( )` the two reasons on a here-document delimiter and body
  (`cat <<E+F⏎x⏎E+F`, `cat <<EOF⏎a\⏎b⏎EOF`) give only the refusal of AC-28, once.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-31** — An ordinary command keeps, for every role, the verdict it has on `main`, and none gets the refusal of AC-30:
  `git log --format="$(printf '%s' '%h "%s"')" -1`, `echo "${x//$'\n'/ }"`, `echo $((16#ff))`,
  `git commit -m "$(cat <<'EOF'⏎fix: don't stop⏎EOF⏎)"`, `for ((i=0;i<3;i++)); do echo x; done`, `((true) ) && echo ok`,
  `echo "$(git log -1 --format='%h "%s"')"`, `arr=("a b" c); echo "${arr[@]}"`, `[[ "$x" =~ ^a(b|c)$ ]] && echo ok`,
  `sed -n "s/.*\"version\": \"\([^\"]*\)\".*/\1/p" package.json`, `grep -c "$(basename "$PWD")" README.md`, `echo "${x%\"}"`,
  `awk '{print $1}' a.txt # it's the first column`, `[[ $((1+2)) == 3 ]] # it's`, `echo $(grep case README.md)`, `echo g[` and `echo $(echo ")"; echo "a")`.
  The test holds the verdict per role literally, as measured on `main`. `[[ "$x" =~ ((\.js)|a) ]]` gets no refusal of AC-30 either.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-32** — `readExactly` returns these fields exactly, with the expected values literally in the test:
  - `inner` is one level deep and in order: `` a "$(b "$(c)")" `d` <(e $(f)) `` gives `b "$(c)"`, `d` and `f`; `cat <<E⏎$(a)⏎E` gives `a`, and
    `cat <<'E'⏎$(a)⏎E`, `echo '$(a)'` and `echo a # $(a)` give none.
  - The words of `$'\x41\t' "a\⏎b" 'c'` are `A` with a tab, `ab` and `c`; `"a\\⏎b"` is `a\`, a newline and `b`; those of `a $$'\' b` are `a`, `$$\` and `b`; those of
    `a "$$(a " b` are `a`, `$$(a ` with the space, and `b`, with an empty `inner`.
  - `case` counts in `echo $(time -- case a in a) ls;; esac)`, `echo $(function f case a in a) ls;; esac; f)` and
    `echo $(coproc N case a in a) ls;; esac)`; the pattern reason also holds for `[[ a =~ a|#b ]]` and `echo @(b)#c`.
  - With a line continuation the same reasons hold: `echo $(ca\⏎se a in a) ls;; esac)`, `[\⏎[ a =~ (<<E) ]]`, `[[ a == @(b)\⏎#c ]]`,
    `[[ a =~ a|\⏎#b ]]`, `a\⏎[1 #]=2` and `a=\⏎([x #]=1)`.
  - 18 times `$(( … ) )` in each other, 20,000 times `$(` and 5,000 times `"${a:-` each give an answer within a second, the last two
    with the reason on nesting. 20 times `$(` is still followed. A text of 22 times `echo "$(` around `P` in single quotes is refused with that reason too. `decide` also answers within a second for 18 times `echo "(" $( … )` in each other and for 20,000 times `$(`,
    the last with that reason.
  - Each example in the table of reasons gives its reason in `unsure`, with empty `tokens` and `inner`. The examples of the last two
    reasons do so without the `$( )` around them too.
  Test: `test/hooks/shell-exact.test.ts`
- **gate-launchers/AC-33** — Against the real bash, in the cage (`inKooi`), for a fixed list of texts with marker commands. Per row the test
  names the markers that bash must run (`m…`), the ones that never run (`x…`), and says that the reader follows the text.
  - Rows, at least: `m1 $(m2 ")")⏎m3 ")"`, `m1 "$(m2 "'")"⏎m3 "'"`, `m1 "${X:-"'"}"⏎m2 "'"`, `m1 "${X:-$(m2)}"`, `m1 $'\''⏎m2 $'\''`,
    `m1 $(m2 <<'E'⏎)' $(x1)⏎E⏎)⏎m3 "'"`, `` m1 <<E⏎$(m2) `m3` ${X:-$(m4)}⏎E⏎m5 ``, `` m1 `m2 \`m3\` `⏎m4 ``, `m1 $((1+$(m2)+(2)))⏎m3`,
    `((m1) )⏎m2`, `m1 a#b # $(x1) '⏎m2`, `m1 $(m2 # ) x1⏎)⏎m3`, `m1 "a\⏎b"⏎"m\⏎2"`, `a[$(m1)0]=1⏎m2`,
    `[[ a =~ (b|c) ]]⏎m1`, `m1 "$$(x1)"⏎m2`, `m1 <<A $(m2⏎m3)⏎x1⏎A⏎m4`, `m1 <(m2)#; m3`, `m1 $$'\'⏎m2`, `for ((i=0;i<1;i++)); do m1; done; m2` and `case "$(m1 ")")" in *) m2;; esac; m3`.
  - A row is invalid, and the test red, when bash does not run exactly its `m` markers. Otherwise the words that stand first after a
    separator or a shell keyword in `tokens` (a helper in the test; an assignment does not count as a word) and, level by level, in
    `inner` hold every marker that bash ran and no `x` marker.
  - `unsure` is null for each of these rows, so a row cannot pass by a refusal. A text that the reader does not follow is in AC-32.
  Test: `test/hooks/shell-exact.test.ts`
- **gate-launchers/AC-34** — The network form also reads `inner`: with the pattern `pnpm test:db *`, `echo $(echo ")"; pnpm test:db)` gets the
  network-form reason of `echo $(pnpm test:db)`.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-35** — `parseCommands` and `tokensBeide` add the exact reading. For `echo $'\''⏎ls a⏎echo $'\''` both hold `ls` as the first
  word after a separator. For `ls a; ls a`, `parseCommands` returns two segments: an equal reading drops out, a repeated segment within
  one reading does not.
  Test: `test/hooks/shell-exact.test.ts`
- **gate-launchers/AC-36** — `writeTargets` gives exactly `lefthook.yml` as `writes` for each of these, and each gets, for every role, at least
  the verdict of `sed -i 's/a/b/' lefthook.yml`: `sed -i --expression=s/a/b/ lefthook.yml`, `sed -i --exp=s/a/b/ lefthook.yml`,
  `sed -i -es/a/b/ lefthook.yml`, `sed -i -ne s/a/b/ lefthook.yml`, `sed -i --file=x.sed lefthook.yml`, `sed -i -fx.sed lefthook.yml`,
  `sed --in-place=.bak s/a/b/ lefthook.yml`, `sed --in-p s/a/b/ lefthook.yml`, `sed --i=.bak -es/a/b/ lefthook.yml`,
  `sed -ies s/a/b/ lefthook.yml`, `perl -0777pi -e s/a/b/ lefthook.yml`, `perl -i -pe's/a/b/' lefthook.yml`, `perl -pi -Es/a/b/ lefthook.yml`,
  `sed -lni s/a/b/ lefthook.yml`, `sed -i -l 5 s/a/b/ lefthook.yml`, `sed -i -e s/a/b/ -l lefthook.yml`, `sed -i --line-length 5 s/a/b/ lefthook.yml`, `sed -i s/a/b/ -- lefthook.yml`,
  `perl -0xFFpi -e s/a/b/ lefthook.yml`, `perl -CSDpi -e s/a/b/ lefthook.yml` and `perl -I lib -pi -e s/a/b/ lefthook.yml`.
  With two files after an attached script both are in `writes`, and `perl -i x.pl -ne lefthook.yml` and `perl -pi - lefthook.yml` have `lefthook.yml` in it.
  Test: `test/hooks/gate-launchers.test.ts`
- **gate-launchers/AC-37** — Without in place an attached script writes nothing: `writeTargets` gives no `writes` for
  `sed -es/a/b/ lefthook.yml`, `sed -es/i/b/ lefthook.yml`, `sed -l 5 s/i/b/ lefthook.yml`, `sed --expression=s/a/b/ lefthook.yml`, `perl -pes/a/b/ lefthook.yml`,
  `perl -ne'print if /x/' lefthook.yml` and `perl -Mstrict -ne'print' lefthook.yml`.
  Test: `test/hooks/gate-launchers.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A value option without a value (`nice -n`) | no command; the launcher itself reports the error | n/a |
| A value that starts with a dash (`nice -n -5 b`) | the value, not an option | n/a |
| `-C` of `sudo` | a number (close-from), not a directory; only `env` has `-C` as directory | n/a |
| A directory that only the shell knows (`env -C $X b`) | refused as now: behind a launcher every word has to be literal (AC-19) | n/a |
| A relative directory after a `cd` to an unknown one | stays unknown; the self-loading check refuses or asks as now | n/a |
| An assignment behind another launcher (`nice A=1 b`) | an assignment, as now, although the system looks for a program with that name | n/a |
| A real launcher option that the table lacks | refused; accepted false positive (R-ROLE-11). The route is in the text | n/a |
| A long run behind `timeout` in a network form (`timeout 900 pnpm ui:check`) | refused (AC-18): behind a launcher it would run in the sandbox. Run it bare, with the timeout of the Bash tool | n/a |
| A command that got a question only because the launcher was unknown (`timeout 5 cat lefthook.yml`) | the question goes; the verdict is that of the command (AC-10) | n/a |
| A valid command in a form of the table of reasons (`echo "${X:-{a}}"`) | refused (AC-30); accepted false positive (R-ROLE-11). The route is in the text | n/a |
| An empty JSON default (`"${BODY:-{}}"`) and a quoted default in a here-document without quotes (`${X:-"none"}`) | refused (AC-30); the two that daily work can meet, so `docs/operations/gate-limits.md` names them with the route | n/a |
| Text with very deep nesting | the reason on nesting, within a second (AC-32) | n/a |
| The delimiter or continuation reason of AC-28 inside `$( )` | two refusals: this reader names the reason for the whole command (AC-30), `hiddenLines` for the text inside | n/a |
| A piece whose end only the older readers put there (`echo $(echo ")"; echo "a")`) | no refusal by this reader; the verdict stays (AC-31) | n/a |
| A `)` or a lone quote in the text of a quoted here-document in `$( )` | text; the command goes on after the real `)` (AC-29, AC-31) | n/a |
| Letters behind `-i` of `sed` and `perl` (`-ies`) | the suffix of the copy, not a script (AC-36) | n/a |

## Also affects

- **Code:** `rails/hooks/lib/shell.mjs` (table, reader, `splitCommand`, `writeTargets`), `rolhek.mjs` (`decideBash`, `leestAlleen`,
  `startNiets`, `reviewerBash`, `COMMAND_WRAPPERS` with its comment, `COMMAND_RUNNERS`, the comment at `RAW_PR_REVIEW`),
  `self-loading.mjs` (`zonderOmhulsel` goes), `fresh-main.mjs` (`withoutTimeout` goes, `time` leaves `SHELL_KEYWORDS`), `refusal-rules.mjs` (the description of `hidden-command` also names an unknown launcher option and a text that the exact reader cannot follow).
- **Code of the exact reader:** `rails/hooks/lib/shell-exact.mjs`, `shell.mjs` (`parseCommands`, `tokensBeide`, `parseLezing`; `inPlaceFiles` for
  AC-36) and `rolhek.mjs` (`decideCommand`, `decideBash`, `netwerkSegmenten`). The releases `zekerGelezen` and `startKitScript` ask it of every segment,
  so one more reading only makes them stricter; the review checks `veiligeLussen`, which reads each loop by itself. `.kit/starter.json`
  gets no line: an app gets a copy of the exact reader from `starter/hooks/lib/` (spec `guard-one-reader`), and its class is a pattern,
  not a list of files.
- **Callers that need no change**, because they only read `argv`: `ghIssue`, `netwerkKern`, `gevolgdVan`, `naCd`,
  `veiligLusSegment` and `tmpdirLetterlijk`. The review checks each one. `naCd` and `veiligLusSegment` compare the length of `argv` with
  that of the words, so a `cd` or a loop behind a launcher stays uncertain. Three more, with their effect:
  - `forbidden` also gets `chdir`, for the formatter rule (AC-23);
  - `zekerGelezen` releases, but asks `leestAlleen` first, and that one reads `closed`;
  - `archiefViaBash` compares joined targets with operands that are not joined. Behind `env -C` its `git mv` exception does not match, so
    it only refuses more. Its call in `decideBash` changes only for the count of the locks.
- **Existing tests that change**, each with the reason in the PR (R-TEST-02):
  - `test/hooks/role-gate-lost-refusals.test.ts`: AC-14;
  - `test/hooks/role-gate-attack-corpus.ts`: `PER_PROGRAMMA` keeps `eval 'b'`, `bash -c 'b'` and `bash <<<'b'`; new forms; the comments;
  - `test/hooks/role-gate-lesson.test.ts`: the four commands of AC-17 leave the row that expects `gh issue inside`; `unbuffer` and
    `chroot` stay in it;
  - `test/scripts/english-strings-k.test.ts` (withdrawn): it compares the decisions of the corpus with a fixed older gate. A corpus case behind a launcher
    of the table may differ, but only as a decision that is at least as strict. Every other case must still be equal. Same shape as the
    exception it already has for the replaced `gh` forms.
- **Existing tests that stay green unchanged:** `rolhek-gh-allowlist`, `rolhek-zelfladend` (its `env -C` rows), `rolhek-lezen`,
  `rolhek-pr-merge`, `rolhek-github-route-leerpunt`, `rolhek-netwerkvorm*`, `refusal-rule-id`, `shell-lezer-differentieel` and `test/starter/`. No row leaves
  `BASISSEN`, `TOEGESTAAN` or `PADCORPUS`, so `test/hooks/dropped-rows.json` gets no line.
  For the exact reader that also holds for `rolhek-gh-allowlist` (an unclosed `[` is literal) and `shell-commentaar` (`((true) )`), and for
  `shell-woorden-bash`, whose driver is not moved: the new differential has its own.
- **Docs in the same PR:**
  - `docs/operations/agent-doorloop.md`: the known limits of the fresh-main rule and the paragraph on `ghForbidden` (now in `docs/operations/gate-limits.md`) lose the launchers;
    both name the refusal of an unknown option;
  - `docs/roadmap.md`: the item keeps only the xargs option values, `coreutils --coreutils-prog` and the `gh` flag between group and
    action, with a title that says so. "Known gaps in the role gate" loses `timeout 5 b`, `stdbuf -o0 b` and `setsid b`, and its pointer
    to wrappers with options;
  - `docs/template/specs/rolhek-aanvalscorpus.md`: the two form lists and the example under "Gap per program";
  - `docs/plans/backlog/guard-test-strength.md`: "A gap in the role gate itself" says that this spec closes it; what stage G must keep stays;
  - `docs/framework.md`: R-ROLE-11 names the unknown launcher option as an accepted false positive, and R-ROLE-10 as in OV-1;
  - for the exact reader: `docs/operations/gate-limits.md` (what is refused with the route, next to the limits of quoted text), R-ROLE-11 in
    `docs/framework.md` (a valid command in a form of the closed list of AC-30 as an accepted false positive);
  - a fragment in `docs/template-changelog.d/`, one per PR.
- **Checks:** `pnpm ratchet` (AC coverage and docs) and `pnpm check:roadmap`. Not touched: `check:migrations`, `check:secdef`, `test:db`,
  policies, `test/security/resources.ts`; no permission, so no test per forbidden role.

## Out of scope

- The rest of the roadmap item: `xargsCall`, `coreutils --coreutils-prog` and the `gh` flag between group and action. Each is another
  reader than `splitCommand`, with its own false positives; none is trivial.
- Programs that take a command but are not in the table. They keep the treatment they have now.
- `eval`, `bash -c` and `bash <<<`: spec `guard-text-commands`.
- Any other change in `starter/hooks/guard.mjs` than AC-24 to AC-27, and one engine for both guards (stage G, D23).

## Test plan

- The build starts after PR #1751 has landed, on a fresh `main`: that PR changes `rails/hooks/lib/role-gate.mjs`. This spec names functions,
  not lines.
- Order: spec review; the developer puts the new fields on `splitCommand` with empty values; the tester writes the tests; the
  developer builds.
- The tester first measures the bare command of every row on `main`. The spec was written from the code and the existing tests.
  The main session measured the bare commands of AC-10 as allowed on `main`, with `env -C /tmp/copy node a.mjs` for the start line of the
  behaviour baseline; the tester still measures that line in full. A bare command of AC-10 that is not allowed on `main` goes back to the main session, not into the test as it is.
- `test/hooks/gate-launchers.test.ts` and the corpus rows run as data against `decide`; nothing is executed. Only the corpus test
  runs forms in bash, with `echo` as the base. It has no form with `sudo`, `doas`, `ionice` or `flock`: not every host has them.
- Red evidence for the PR: AC-1, AC-4, AC-14 and AC-16 on `main` before the build.
- The part on the exact reader (AC-29 to AC-35) is a PR of its own, and so is the part on in-place edits (AC-36, AC-37) after it. The developer first adds `shell-exact.mjs` with `readExactly` as a stub
  that returns empty lists and `unsure: null`; then the tester writes the tests.
- The tester measures each command of AC-31 on `main` first, per role, and each bash row of AC-33 in the cage. The rows were written from the
  code, not run: a row that is not as written here goes back to the main session, not into the test as it is.
- In that PR also run `test/hooks/shell-reader-differential.test.ts` and `test/scripts/english-strings-k.test.ts` (withdrawn). A verdict that differs there may only
  be stricter; any other difference is a fault in the build.
- While building: the files in `test/hooks/` that import `shell.mjs`, `rolhek.mjs`, `self-loading.mjs` or `fresh-main.mjs`, and
  `test/starter/guard.test.ts`.

## Open questions

None open.

- **OV-1** (decided by the owner, 25 December 2026) — R-ROLE-10 says that the check beforehand "gets no new rule per program any more". It
  gets the clause "the option table of launchers in `splitCommand` belongs to the reader and is no rule per program", and the table covers
  every launcher above. The table refuses no program: it only finds the command that the existing rules judge.
