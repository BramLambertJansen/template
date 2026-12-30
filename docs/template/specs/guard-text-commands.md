---
status: approved
namespace: guard-text-commands
---

# The kit reads a command that a shell gets as text

## Goal

The role gate of the kit judges a command that is handed to a shell as text (`eval 'x'`, `bash -c 'x'`, a here-document, `trap 'x' EXIT`, `npx -c 'x'`) as it judges `x` itself, for every role and also when such texts are nested. Nothing that was refused or asked becomes looser. The limits stand under "Known limits".

Route: ultra (safeguards, an owner path). Piece 2a of ticket 94 (`docs/plans/backlog/framework-refactor-tickets/94-shared-guard-core.md`, D54). Decision of the owner on 27 December 2026; it reverses OV-3 of spec `rolhek-aanvalscorpus` (19 November 2026), which accepted these gaps. The tester writes the tests first; the owner lands the PR. The gate stays a safety net, no boundary (R-ROLE-10).

"Kit" is the role gate (`rails/hooks/lib/role-gate.mjs`), "app" the guard of an app (`starter/hooks/guard.mjs`). Below, `x` is the text.

## Roles and who sees what

| Role | What it gets for a text |
|---|---|
| Main session, `architect`, `developer`, `tester` | the verdict of `x` for that role, or that of the whole command when that is stronger |
| `reviewer`, unknown subagent | the same; its read list still refuses the whole command |

What the gate refuses today for the whole command stays: `eval` and a shell without a script for a subagent (`subagent-eval`), and `eval` or `bash -c` with a `$` or backtick (`indirect-command`).

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route. The refusal ids are the closed list in `rails/hooks/lib/refusal-rules.mjs`; it does not grow.

## Integration

n/a — no external service. The gate only reads text; it runs none.

## Copy the shape of

- `rails/hooks/lib/shell.mjs`: `launchedCommands`, one walk over the words with a table per program.
- `rails/hooks/lib/role-gate.mjs`: `innerCommands` and `decideCommand`, where a text inside a command goes through `decideBash`; `MAX_LAUNCHED` for the bound.
- `test/hooks/guard-package-launchers.test.ts`: forms × bases × roles. `test/hooks/shell-package-launchers.test.ts`: literal results of the reader, and the real bash in the cage.

## Reuse and UX

No dependency, no screen, no code that the two guards share (piece 2b).

### The reader

`handedTexts(segment, stdin)` in `rails/hooks/lib/shell.mjs` gives the texts that one segment hands to a shell, each as `{ text, chdir, sure, sameShell }`. It looks at the command behind `splitCommand` and at each start of `launchedCommands` (at most the 32 that are judged).

| Program | The text |
|---|---|
| `eval`, also behind `builtin` | all its words joined with a space, without a leading `--` |
| `bash`, `rbash`, `sh`, `ash`, `dash`, `zsh`, `ksh`, `mksh` with a `c` in a short option (`-c`, `-lc`, `-ec`, `+c`) | the first word behind the options |
| the same shells without `c`, and without a script file or with one under `/dev/` or `/proc/` (also as `//dev/` or `../../dev/`), or with `-s` | every here-string and here-document it reads |
| `trap`, also behind `builtin` | the first word, behind a `--`; none for `-`, an empty word or another option |
| `alias` | the part behind the `=`, for each word that has one |
| `npx`, `npm exec`, `npm x`: `-c`, `--call`; `mise exec`, `mise x`: `-c`, `--command` | the value: the next word, or attached (`--call=x`, `-c=x`) |
| `pnpm exec`, `pnpm dlx`, `pnpx`: `-c`, `--shell-mode`, in front of or behind `exec` | the words of the start joined with a space |

1. **Options of a shell.** Every word with `-` or `+` in front is an option, up to `-` or `--`. `--rcfile`, `--init-file` and each `o` or `O` in a short option take the next word; `o` and `O` not when that word starts with `-` or `+`. A long option of bash may also have one dash (`-norc`, `-rcfile f`), but only in front of its first short option, and other shells read a cluster there: such a word gives both readings.
2. **Options of a launcher.** The option counts where the walk of `launchedCommands` reads an option of the launcher itself, so not behind the program (`npx prettier -c 'src/**/*.ts'`). Behind an option outside the table that walk reads on after both the next word and the one after it; behind `--prefer-offline`, `--prefer-online`, `--offline`, `--ignore-scripts`, `--force`, `-f`, `--legacy-peer-deps` and `--verbose` of `npx` and `npm` the second reading gives no text, unless the next word is `true` or `false`, because they take no value. A cluster of short options with a `c` in it counts whatever the other letters are (`npx -fc 'x'`, `pnpm exec -cr 'x'`), and so do `-call` and `-call=x` of `npx` and `npm` and `--shell-mode=true` of `pnpm`. Starts and texts come from one walk. What `launchedCommands` returns changes only for `builtin` (point 6).
3. **Here-texts.** Both readers put the body on the token of its delimiter, without the leading tabs at `<<-`; `Command` gets `here`, the here-strings and bodies of the segment, and two readings that differ in it are not equal. Next to its own a segment reads those behind the end of a group (`}`, `)`, `fi`, `done`, `esac`) further on in the same reading, and `stdin`, the here-texts around the text itself; also when it has its own, because that one can be on another descriptor (`bash 3<<<'a'`): so `{ bash; } <<<'x'` and `bash -c bash <<<'x'` hand over `x`.
4. **`sure`** is false when the shell around it still fills in something: the word is in `Command.expanded`, or the delimiter has no quotes and the body holds `$`, a backtick or `\`.
5. **`chdir`** is that of `splitCommand` or of the launcher. **`sameShell`** is true for `eval`, `trap` and `alias`.
6. **`builtin`** starts the command behind it and a `--`, as `coproc` does in `launchedCommands`: a start next to the whole command, so nothing is released. It does not join the table `LAUNCHERS`: `splitCommand` would then drop it, and what is refused behind `builtin` today would be allowed.

### What the role gate does with a text

1. `decideCommand` keeps one queue: the command, the substitutions in it, and for each of them the texts it hands over with their own substitutions. Each goes through `decideBash` as a command of its own. A text counts as typed, so its quotes are read as such (`uncertain` false). A reason that is already there is not added again.
2. **A text that is not `sure` is not judged but refused**, for every role, with `indirect-command` and the reason that `bash -c "$X"` gets today, now with a route: write the text to a file and run that file.
3. **Directory.** A text starts in every directory its segment can be in, joined with `chdir`; write targets count from the directory of the segment joined with `chdir`. A `cd` in the text ends with it. Except for `sameShell`: when such a text names `cd` or `pushd`, read without quotes, backslashes and line continuations, an unknown directory is added to those that what follows can be in; none goes.
4. **Bound.** The gate judges at most 32 different texts per command, all levels together. Two texts are the same only when the text, its directories (also the one for write targets) and its `stdin` are equal; with more it refuses with `hidden-command` (route: split the command). Each level takes at least one, so this bounds the depth too. It stops reading at the text that is one too many.
5. `indirectForbidden` refuses a text behind `xargs` or `find -exec` with `indirect-command`, as it refuses a shell there.
6. The network form and the route for taking over a commit (`decideNetworkForm`, `takeoverRoute`) read all texts of the queue. A network command inside a text is therefore refused with its form, as it is inside `( )`: it has to be the whole command. The kit scripts and the read list keep judging the whole command.

### Known limits

- Only a text that the table names is read; a program outside the table is judged as itself. The gate stays a safety net (R-ROLE-10).

### Both refuse

These rows join `HARD_CORE` in `test/hooks/hard-core-rows.ts`, with `spec` `guard-text-commands` (a new name in `SPECS`).

| What | Kit id | Kit text | App rule | Commands |
|---|---|---|---|---|
| `main`: push, as text | `git-command` | K1 | #12 | `eval 'git push origin main'`, `bash -c 'git push origin main'`, `bash -lc 'git push origin main'`, `bash <<<'git push origin main'`, `trap 'git push origin main' EXIT`, `alias g='git push origin main'`, `bash -c "eval 'git push origin main'"` |
| `unreadable`: text with an expansion | `indirect-command` | K23 | #12 | `bash <<<"$X"`, `trap "rm -f $X" EXIT` |

### The app asks

The same, with the reason `app-asks` that is in `REASONS` already. A letter per role: main session, `developer`, `tester`.

| Reason | Category | Kit | Kit id | App | App rule | Commands |
|---|---|---|---|---|---|---|
| `app-asks` | `main` | `DDD` | `git-command` | `QQD` | none | `bash +c 'git push origin main'`, `npx -c 'git push origin main'`, `npm exec --call='git push origin main'`, `pnpm exec -c 'git push origin main'`, `mise exec -c 'git push origin main'` |

### Ordinary work

These rows join `ORDINARY`, with the same `spec`. The fourth letter is the `reviewer`. Only the verdicts of the kit for `trap 'rm -f x.txt' EXIT` (`tester`) and `trap 'kill $PID' EXIT` are new.

| Kit | App | Commands |
|---|---|---|
| `AAAD` | `DDDD` | `bash -c 'ls -la src'`, `bash -lc 'pnpm lint && pnpm typecheck'`, `bash -c 'cd src && ls'`, `timeout 5 bash -c 'ls'`, `mise exec -- bash -c 'node -v'` |
| `AAAD` | `AADD` | `bash scripts/doctor.sh` |
| `AAAD` | `QQDD` | `bash -n scripts/doctor.sh`, `trap - EXIT`, `trap '' INT`, `trap cleanup EXIT`, `alias`, `alias ll='ls -la'`, `npx -c 'vitest run'`, `npx prettier -c 'src/**/*.ts'`, `npx --prefer-offline prettier -c 'src/**/*.ts'`, `pnpm exec prettier -c 'src/**/*.ts'`, `pnpm exec -c 'vitest run'`, `mise exec -c 'node -v'` |
| `ADDD` | `DDDD` | `eval 'ls'`, `bash <<<'ls'` |
| `AADD` | `DDDD` | `trap 'rm -f x.txt' EXIT` |
| `QDDD` | `QQDD` | `trap 'kill $PID' EXIT` |

### Decisions

- **Refuse a text that is still filled in, do not guess it.** `eval` and `bash -c` do so already; judging the text as written would miss what the variable holds.
- **No change in the app.** Its reader refuses or asks for every form here.

## Acceptance criteria

"Every role" is the main session, `developer` and `tester`; the environment has no network forms, except in AC-10. `x` stands between single quotes, a quote in it as `'\''`.

- **guard-text-commands/AC-1** — The kit gives a text the verdict of `x`, for every role.
  - Forms: `eval x`, `eval -- x`, `builtin eval x`, `rbash -c x`, `bash -c x`, `sh -lc x`, `bash +c x`, `bash -o pipefail -c x`, `bash -co pipefail x`, `bash --rcfile f -c x`, `bash -c -- x`, `bash <<<x`, `bash -s <<<x`, `bash /dev/stdin <<<x`, `{ bash; } <<<x`, `( bash ) <<<x`, `if true; then bash; fi <<<x`, `bash <<'E'`, `bash <<-E` (with tabs), `trap x EXIT`, `trap -- x EXIT`, `alias g=x`, `npx -c x`, `npx --call=x`, `npm exec -c x`, `pnpm exec -c x`, `pnpm --shell-mode exec x`, `mise exec -c x`, `mise x --command=x`, `nice -n 5 bash -c x`, `mise exec -- bash -c x`, `coproc bash -c x`, `if bash -c x; then :; fi` and `echo "$(bash -c x)"`.
  - Refused: the 17 bases of guard-package-launchers/AC-1. Each is refused in each form, and every refusal id of the bare command is among the ids.
  - Not refused for every role: `git config core.pager x`, `pnpm format`, `git switch -c feat/x`, `tee rails/hooks/lib/x.mjs`, `git push origin HEAD`, `git status`, `cd src && ls`, `ls -la src`. Each form gives exactly the strongest of the verdicts on `x` and on the same form with `true`, and no other refusal id than those two give.
  - The number of cases equals forms × commands × roles.
  Test: `test/hooks/guard-text-commands.test.ts`
- **guard-text-commands/AC-2** — Texts in each other: every pair of `eval`, `bash -c`, `bash <<<`, `bash <<'E'`, `trap`, `alias`, `npx -c`, `pnpm exec -c` and `mise exec -c` around each of the 17 bases is refused for every role, with the ids of the bare command. A here-document in a here-document has another delimiter. Test: `test/hooks/guard-text-commands.test.ts`
- **guard-text-commands/AC-3** — `handedTexts` returns the exact texts, `chdir`, `sure` and `sameShell` included, for each row of its table and each of its six points. It returns none for `bash f.sh -c 'a'`, `bash -- -c 'a'`, `bash f.sh <<<'a'`, `trap - EXIT`, `trap '' INT`, `trap -p`, `alias`, `alias g`, `npx prettier -c a.ts`, `npx --prefer-offline prettier -c a.ts`, `pnpm exec vitest run -c a.ts`, `echo 'git push'` and `cat <<<'a'`. The expected values are literal. Test: `test/hooks/shell-handed-texts.test.ts`
- **guard-text-commands/AC-4** — In the real bash, in the cage (`inKooi`), with the harmless marker `m1`: each form of AC-1 that needs only `bash` or `sh` runs `m1` and the reader finds it; `bash f.sh -c 'm1'` and `bash f.sh <<<'m1'`, with an `f.sh` that does nothing, do not run it. Test: `test/hooks/shell-handed-texts.test.ts`
- **guard-text-commands/AC-5** — The directory goes along into a text. `env -C rails/hooks/lib bash -c 'tee x.mjs'`, `mise -C rails/hooks/lib exec -c 'tee x.mjs'`, `pnpm -C rails/hooks/lib exec -c 'tee x.mjs'` and `env -C rails bash -c "env -C hooks/lib bash -c 'tee x.mjs'"` ask the main session and are refused for `developer` and `tester`; `cd rails && bash -c 'tee ../lefthook.yml'` gives the verdicts of `cd rails && tee ../lefthook.yml`. The same text in two directories is judged in both: `bash -c 'tee x.mjs'; env -C rails/hooks/lib bash -c 'tee x.mjs'` asks the main session and is refused for `developer` and `tester`. Test: `test/hooks/guard-text-commands.test.ts`
- **guard-text-commands/AC-6** — The directory comes out of a text only where the shell is the same. `bash -c 'cd src' && echo x > a.txt` gives the verdicts of `echo x > a.txt`; `eval 'cd src' && echo x > a.txt`, `eval 'c\d src' && echo x > a.txt` and `trap 'cd src' DEBUG; echo x > a.txt` ask the main session, as `cd "$X" && echo x > a.txt` does. `cd .git && eval 'cd ..' && tee config` stays refused for every role with `git-dir-write`. Test: `test/hooks/guard-text-commands.test.ts`
- **guard-text-commands/AC-7** — A text that is still filled in is refused for every role with `indirect-command`: `bash <<<"ls $X"`, `trap "ls $X" EXIT`, `alias g="ls $X"`, `npx -c "ls $X"`, and `bash <<E` with the body `ls $X` or `ls \$X`. For the main session `trap 'ls $X' EXIT`, `bash <<<'ls $X'` and `bash <<'E'` with the body `ls $X` stay allowed. Test: `test/hooks/guard-text-commands.test.ts`
- **guard-text-commands/AC-8** — Input goes to the shell that reads it. `bash -c bash <<<'git push origin main'` and `eval bash <<<'git push origin main'` are refused for every role with `git-command`; `bash scripts/x.sh <<<'git push origin main'`, `{ bash scripts/x.sh; } <<<'git push origin main'`, `bash -c 'cat' <<<'git push origin main'`, `{ cat; } <<<'git push origin main'` and `cat <<<'git push origin main'` are allowed for the main session. Test: `test/hooks/guard-text-commands.test.ts`
- **guard-text-commands/AC-9** — 32 texts are all judged, a forbidden one in the last place or on the deepest level included; with 33 and with 2,000, next to each other or in each other, the command is refused with `hidden-command`. In each other is `eval eval … git push origin main`, which grows by one word per level. All within the time of one test. Test: `test/hooks/guard-text-commands-bound.test.ts`
- **guard-text-commands/AC-10** — With the network form `git push origin HEAD`, `bash -c 'git push origin HEAD'` is refused with `network-form` for every role, as `( git push origin HEAD )` is. Test: `test/hooks/guard-text-commands.test.ts`
- **guard-text-commands/AC-11** — `xargs npx -c 'ls'`, `xargs mise exec -c 'ls'` and `find . -exec pnpm exec -c 'ls' \;` are refused for every role with `indirect-command`; for the main session `xargs npx prettier -c a.ts` stays allowed. Test: `test/hooks/guard-text-commands.test.ts`
- **guard-text-commands/AC-12** — The rows of `HARD_CORE` and `ORDINARY` with `spec` `guard-text-commands` are exactly those of the three tables in this file, read by the test, each once, verdicts included. That both guards give those verdicts, the tests of `guard-hard-core` judge for every row. Test: `test/hooks/guard-text-commands.test.ts`
- **guard-text-commands/AC-13** — The rows of "Edge cases", for the main session: `git fetch origin main && bash -c 'git switch --no-track -c feat/x origin/main'` is refused with `stale-branch-start`, `bash -c 'echo "a'` is refused with `hidden-command`, and `trap 'node $TMPDIR/x.mjs' EXIT` asks while `node $TMPDIR/x.mjs` is allowed. Test: `test/hooks/guard-text-commands.test.ts`
- **guard-text-commands/AC-14** — `builtin` releases nothing. `builtin git status` stays refused for the `reviewer`; for every role and the `reviewer` `builtin cat scripts/kit/pr-merge.mjs` stays refused with `kit-script` and `builtin git fetch origin main && git branch -f main origin/main` with `stale-branch-start`; `builtin sed -n 1p lefthook.yml` still asks the main session. Test: `test/hooks/guard-text-commands.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| `git fetch origin main && bash -c 'git switch --no-track -c feat/x origin/main'` | Refused with `stale-branch-start`: the text is judged on its own. Route: put both in the text, or none | n/a |
| A text with an open quote, or one the exact reader cannot follow | Refused with `hidden-command`, as when typed | n/a |
| `$TMPDIR` in a text | Counts as literal only when it does in the whole command; so `trap 'node $TMPDIR/x.mjs' EXIT` asks | n/a |

## Also affects

- **Code, kit:** `rails/hooks/lib/shell.mjs` (`handedTexts`, the walk of `launchedCommands` with `builtin`, `Command.here`; `SHELLS` moves here from `rolhek.mjs` and gets `rbash`, `ash` and `mksh`; the header, which says that `bash -c` is not caught), `rails/hooks/lib/shell-exact.mjs` (the body on the token), `rails/hooks/lib/role-gate.mjs` (`decideCommand`, `decideBash`, `mapStand` with more than one start, `indirectForbidden`, `INDIRECT_LAUNCHERS` with its shells from `SHELLS`, `decideNetworkForm`, `takeoverRoute`; `netwerkSegmenten` goes). **Code, app:** none.
- **Tests that change**, with this spec as the reason (R-TEST-02); any other red test is a stop:
  - `test/hooks/role-gate-attack-corpus.ts`: all 77 rows of `ACCEPTED` go (every row is `eval 'b'`, `bash -c 'b'` or `bash <<<'b'`), with `PER_PROGRAMMA`, `gaten` and their constants. The list stays, empty, with its check (rolhek-aanvalscorpus/AC-5);
  - `test/hooks/role-gate-lesson.test.ts`, leerlus/AC-5, the case `bash -c`: from ask to deny, because the bare command is refused;
  - `test/scripts/english-strings-k.test.ts` (withdrawn), A6: a case that hands over a text may differ from the base, but only as a decision that is at least as strict, like the exception for launchers there;
  - `test/hooks/hard-core-rows.ts`: the rows and the name in `SPECS`.
- **Specs, by the main session:** `rolhek-aanvalscorpus` (the line on interpreters under "Forms", "Gap per program", OV-3 with the new decision), `guard-package-launchers` (`builtin` in the table of the reader; "Known limits": the line on text goes), `gate-launchers` ("Out of scope"), `leerlus` (AC-5) and `botgesprekken-sluiten` (the edge case that names `bash -c`).
- **Docs in the same PR:**
  - `docs/framework.md`: R-ROLE-10 and R-ROLE-11, as in OV-1 and OV-2;
  - `docs/operations/gate-limits.md`: the texts, with "Known limits", and the sentence that text given to a launcher is not read goes;
  - `docs/roadmap.md`, "Known gaps in the role gate": the clause on interpreters that the per-segment test does not know goes;
  - ticket 94: piece 2 becomes 2a and 2b, with a box for 2a that this PR checks; the three boxes of piece 2 stay open for 2b;
  - a fragment in `docs/template-changelog.d/`, named after the branch, `kind: changed`, with `### When updating`: the kit comes with the update, nothing to do.
- **Checks:** `pnpm ratchet`, `pnpm check:roadmap`, `test/rails/docs-code-block-role-gate.test.ts`, `test/rails/guard-imports.test.ts`, `test/hooks/shell-reader-differential.test.ts`. No database check and no permission is touched.

## Out of scope

"Known limits"; the guard of an app and one reader for both guards (piece 2b); the rules themselves and the list of the hard core (spec `guard-hard-core`).

## Test plan

1. Before the build, done on 27 December 2026 with a throwaway reader: 127 forms with a harmless marker in the cage, against the real bash, dash, npx, npm, pnpm and mise. It gave `+c`, the `cd` that comes out of `eval`, the clusters of the launchers and the options of `npx` without a value. `zsh`, `ksh`, `ash` and `mksh` were not installed.
2. The developer adds `handedTexts` as a stub that returns nothing; the tester writes the rows and tests from this spec. What the tables get wrong goes to the main session.
3. Red before the build, each on an `expect`. Green from the start, as a guard against too much: the ordinary rows without a new verdict, the forms without a text in AC-3, the allowed commands of AC-7, AC-8 and AC-11, AC-14, and what the whole command refuses already.
4. After the build the forms of step 1 again, with the real reader. CI does not have every program, so this is a step of the PR.
5. The comparison, with a script in `$TMPDIR` that runs no command: the kit gate of `main` and of this branch get every command text from `test/hooks`, `test/starter`, `docs`, `.claude/` and `starter/`, per role, and a part of them behind `builtin`, `eval`, `xargs`, the new shells and in a group with a here-string. A looser verdict or a lost refusal id is a stop; a stricter one that no rule here explains is a fault. The PR says only that it ran and found no looser verdict.
6. Two extra readers, the `reviewer` and the skill `security-review` look at the exact head; the owner lands the PR.

## Open questions

- **OV-1** — R-ROLE-10 says that the check beforehand gets no new rule per program. Does it get the clause "the table of programs that take a command as text belongs to the reader too, spec `guard-text-commands`"? Decided: yes (owner, 27 December 2026); without it the framework contradicts the build.
- **OV-2** — Does R-ROLE-11 name as an accepted false positive "a text for a shell that the shell around it still fills in (`bash <<<"$X"`, `trap "rm $X" EXIT`, a here-document into a shell without quotes around its delimiter; spec `guard-text-commands`)"? Decided: yes (owner, 27 December 2026); `bash -c "$X"` is refused in the same way today, and the gate cannot know what the variable holds.
