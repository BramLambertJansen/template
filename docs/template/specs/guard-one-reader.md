---
status: approved
namespace: guard-one-reader
---

# Both guards read a command with the same reader

## Goal

The guard of an app finds the words, operators, redirects, comments and here-documents of a command with the exact reader of the kit, so a fault in that reading is repaired once and an app gets the repair with an update. No verdict gets looser in the app or the kit, and one form gets stricter in the kit: a quoted target of `>&` (addition 3).

Route: ultra (safeguards, an owner path). Piece 2b of ticket 94 (`docs/plans/backlog/framework-refactor-tickets/94-shared-guard-core.md`, D54); the owner agreed to it, in this smaller form, on 27 December 2026. The tester writes the tests first; the owner lands the PR. Both guards stay a first line, no boundary.

"Kit" is the role gate (`rails/hooks/lib/role-gate.mjs`), "app" the guard of an app (`starter/hooks/guard.mjs`), "reader" is `readExactly` in `rails/hooks/lib/shell-exact.mjs`. `⏎` stands for a newline.

## Roles and who sees what

Every role in an app, also the main session, gets the verdict it has now, or a refusal from "What gets stricter". The kit gives every role the verdict and the refusal ids it gives now, except for the form of addition 3 under "The reader gets three additions".

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route. The app keeps its rule numbers: what cannot be read is refused under #12.

## Integration

n/a — no external service. The guards only read text; they run none.

## Copy the shape of

- `scripts/kit/starter-overlays.mjs`: a file of the starter that is derived from the file of the template, with `--write` and a test on equality.
- `test/hooks/shell-exact.test.ts`: literal results of the reader, and the real bash in the cage.
- `test/starter/guard-schema-from-ci.test.ts`: the guard as a process in a throwaway app.

## Reuse and UX

No dependency, no screen, no new rule number.

### What is shared, and what the app keeps

The reader finds where each word, operator and here-document starts and ends. It does not say which characters inside a word were quoted, escaped or filled in, and the app needs that for every glob, brace, bracket and variable. So the app gets its borders from the reader and reads the inside of each word itself.

| Now in the app | After this piece |
|---|---|
| `segmentsOf`, `scanAt`, `scanOperator`, `scanWord`, `readRedirect`, `skipHeredocs`, `skipTrivia`, `REDIRECT`, `OPERATOR` | go; one walk over the tokens of the reader takes their place |
| `lexWord`, `readPart`, `readDouble`, `readParameter`, `masked`, `asPassed`, `quotedInAnyWord`, `quotedAroundBracket`, the brace lists | stay; `lexWord` gets the text of one word (`raw`) |
| `commandOf` and the launcher tables, the shape that `parseBash` returns, every rule | stay |

A throwaway build took 93 lines out and put 78 in, of a file of 4,923; about 20 of those 78 are for a missing file. The gain is one place for the borders, not a smaller file. See "Decisions" for the full replacement.

### The reader gets three additions

1. Each token has `at` and `end`, its place in the text: `text.slice(at, end)` is the word as typed, or the operator with its descriptor (`2>`). For `(( … ))` the reader gives four brackets as now; what stands in it is the gap between the second and the third. `end` never passes the end of the text, also behind a last backslash.
2. Right behind the operator `>&` or `<&`, not behind a quoted word `'>&'`, a number is the target, also when a `<` or `>` follows: `ls 2>&1<a.txt` has the tokens `ls`, `>&`, `1`, `<`, `a.txt`. That is what bash does.
3. A new reason, `` a target of `>&` that bash reads twice ``: behind `>&` bash 5.2 takes the quotes away and then expands the word once more; bash 5.3 does not (tried with 5.2.21 and 5.3.9), and a guard does not know which one runs. So a target with a quote or an escape may hold only plain characters of a file name (letters, digits and `_ . / : @ % + = , -`). Both guards refuse any other one, the kit for every role with the text of spec `gate-launchers` (its table of reasons has the row).

The file imports nothing, also no type: `Token` and what it needs move into it, and `shell.mjs` takes them from there. It stays where it is, because the kit unpacks only `rails/hooks/` of `main`.

### What the app does with the tokens

1. **The reader cannot follow the text** (`unsure`): refused as `unparsable command, refused: <reason> (#12)`. A carriage return is refused before that, as now.
2. **Word**: `lexWord` on `raw`, then the brace lists, as now. So every substitution, backtick, `$'…'` and `$"…"` stays refused. When `lexWord` stops before the end of `raw`, the command is refused; that is a safety line without a test, because no text is known that reaches it.
3. **Operator**: closes the segment; `sep`, `depth` and the mark `((` as now. A line continuation behind an operator that another operator follows, or behind a redirect, stays refused.
4. **`(( … ))`**: what stands in it is read as commands, through the reader again, so every rule still sees it. `<<` behind a `((` stays refused. New refusals, verbatim: `` a line break in `(( ))` with a here-document open ``, because the two readers start the body at another line, `` a `#` at the start of a word in `(( ))` ``, and `` more than 20 times `((` in each other ``.
5. **Redirect**: `outs`, `ins` and `redirects` as now; one without a target keeps its verdict. `<(` and `>(` stay refused.
6. **Here-document**: only the delimiters of now; the app keeps its three refusals on a body without quotes around the delimiter, also on a last line without a newline: the reader adds none, so the app does.
7. **Nothing gets looser by a difference between the two readers.** Two forms that the old one read in another way than bash are refused, with these reasons, verbatim: `a quoted number in front of a redirect` (a word of the command, not the target of a redirect, whose value is only digits, right against a `<` or `>`) and `a comment where a redirect needs its target`.

### What gets stricter

One of these can occur in ordinary work, a quoted variable or a name with a space behind `>&` (`make >&"$LOG"`): write `make >out.txt 2>&1`, with the file name written out. For some of the others bash itself gives a syntax error. A stricter verdict that is not in the table and has none of the three causes below it is a fault, except the refusal of more than 20 times `((` in each other.

| Reason | Commands that are refused from now on |
|---|---|
| `` `#` or `<<` in a pattern with brackets `` | `[[ a =~ (#) ]]`, `[[ a == @(<<E) ]]`, `echo @(b)#c` |
| `` `{` inside `${ }` `` | `cat <<EOF⏎${X:-{}⏎EOF` |
| `` a quote inside `${ }` in a quoted text `` | `echo "${X:-'a}'}"`, `cat <<EOF⏎${X:-"a"}⏎EOF` |
| `` `name[` without its `]` in the same word `` | `echo A=1 a[1 2]=3` |
| `` a redirect inside `name=( )` `` | `a=(b >c)` |
| `` a quote, backslash or backtick inside `((` `` | `((x = "1"))` |
| `a quote or bracket that does not close` | `((i++`, `ls )(( x` |
| `a comment where a redirect needs its target` | `ls >#x`, `ls > # x` |
| `a quoted number in front of a redirect` | `echo "2">out.txt b`, `echo \2>out.txt`, `echo 2\⏎>out.txt`, `echo 123456789012>out.txt`, `echo "2"<a.txt` |
| `` a line break in `(( ))` with a here-document open `` | `cat <<'E'; ((1⏎))⏎x⏎E` |
| `a heredoc delimiter that is no plain name` | `cat <<2>out.txt⏎x⏎2` |
| `` a `#` at the start of a word in `(( ))` `` | `(( #))`, `((1 # $(ls)))`, `((1 # 2⏎+1))` |
| `` a target of `>&` that bash reads twice `` | `echo x >&'a\b'`, `echo x >&"a'b"`, `echo x >& 'a$b'`, `echo x >&'a*'`, `echo x >&\~/a` |

A `#` is no comment for bash inside `(( ))`, and the guard reads what stands there as commands. The last row is addition 3.

Three causes can also give a reason that is not in the table, because the rest of the line is read as bash reads it:

- a `#` right behind a redirect starts a comment;
- a number right against a `<` or `>` belongs to that redirect, except behind `>&` and `<&`: `rm >2> x` has a `>` without a target;
- a here-document starts behind the line that closes a `((`.

For every other reason of the reader the app refuses the command already, and only the text of the refusal changes (`a[1 2]=3`).

### The file in the app

- **Place:** `lib/shell-exact.mjs` in `.claude/hooks/`, from `starter/hooks/lib/shell-exact.mjs`. That one is derived from the reader, byte for byte, by `scripts/kit/starter-overlays.mjs`; nobody edits it. The guard imports `./lib/shell-exact.mjs`, which holds in this repository and in an app.
- **Known already, by folder:** the assembly (`hooks/` becomes `.claude/hooks/`), the class `kit` (`.claude/**`), the folders of `check:kit`, `/**/.claude/` in `CODEOWNERS`, `Edit(.claude/hooks/**)` in the settings, the question of the guard about a write there, and what the `tester` may not write. None of them changes; AC-4 and AC-12 prove the class and the guard for this path, the rest goes by folder.
- **#35** (what a commit or push starts) does not get the file: no git hook runs it, as with `guard.mjs`.

### When the file is missing or does not work

The hook is started as `node …/guard.mjs`. A static import that fails ends with exit 1, which stops a tool call only through `"onFailure": "block"`, and Claude Code before 2.1.295 does not know that field. So the guard decides itself:

1. It loads the file with a dynamic import and catches a failure. Then the reader has to read one fixed text, `a "b c" 2>&1<d <<E⏎f⏎E⏎`, exactly as the guard has it: `kind`, `value`, `raw`, `at`, `end` and the body of the here-document. So a file of another release that lacks one of these counts as broken.
2. Without a working reader **every Bash command is refused**, before any other rule on commands and also for the exact lesson command: exit 2, with this text, verbatim:

   `` the reader of the guard (.claude/hooks/lib/shell-exact.mjs) is missing or does not work, so no command is read: every command is refused. Route: the owner runs git restore --staged --worktree .claude/hooks in a terminal of their own (#12) ``
3. The other tools keep their rules: they do not use the reader. So the agent can still read, and a write to the file asks, as now.
4. Loading the guard itself never fails on this, so a test or script that imports it gets the refusal too.
5. As a hook the guard sets its exit code to 2 before the import and takes that back after it. So a file whose loading stays waiting refuses the call too (Node would end with 13), then for every tool and without a text. One that keeps computing ends at the time limit of the hook. A file that somebody changed on purpose is not covered: who can write it can write the guard itself.
6. The guard knows that it runs as the hook by its real path: it follows links in `process.argv[1]` before it compares that with its own file. So a project folder that is a link gets the same verdicts. A first argument that is no path (`node -`) counts as the hook: it then judges or refuses, and never ends unjudged.

An update writes both files in one commit. Git normally writes `guard.mjs` first, so a switch that stops halfway can leave the new guard without the file: point 2. The old guard with the new file works as before, because it does not know the file.

### Decisions

- **No full replacement.** The reader would have to give a mask per character, for the text as typed, with empty variables and as git gets it. Those three masks carry the rules of three specs (`starter-guard-brackets`, `starter-guard-gaps`, `starter-guard-commands`), and the kit has no use for them. That is a larger change with more risk, for no refusal more.
- **Not the reader beside the old one.** Refusing where the two differ is safe too, but then every fault still has to be repaired twice.
- **`.claude/hooks/lib/`, not `rails/hooks/lib/`.** The second needs no derived file, because `../../rails/hooks/lib/` holds in both repositories. But the sandbox of Claude Code refuses a write to `.claude/hooks/`, also by a script, and not one to `rails/`.
- **A derived file, not a second source.** A symlink stops the assembly, and `rails/hooks/` does not ship.

## Acceptance criteria

- **guard-one-reader/AC-1** — For each of these texts every token that `readExactly` returns has `at` and `end`; for a word `text.slice(at, end)` is `raw`, for an operator it ends in `value`; and no token starts before the end of the one before it: `git push 2>&1 origin "a b"*`, `cat <<'E' >o⏎x⏎E⏎ls`, `((i>3)) && ls`, `cat <(ls "a b") c`, `a=(b c); ls`, `ls a\⏎b # c` and `echo a\`. For the last one the last `end` is the length of the text. For `((i>3))` the gap between the second and the third bracket is `i>3`. Test: `test/hooks/shell-exact-positions.test.ts`
- **guard-one-reader/AC-2** — `ls 2>&1<a.txt` and `ls >& 1<a.txt` give the values `ls`, `>&`, `1`, `<`, `a.txt`; `ls 2>b 1<a.txt` gives `ls`, `>`, `b`, `<`, `a.txt`; `echo '>&' 2>out.txt` gives `echo`, `>&`, `>`, `out.txt`, with `2>` as the text of the third. Test: `test/hooks/shell-exact-positions.test.ts`
- **guard-one-reader/AC-3** — `rails/hooks/lib/shell-exact.mjs` has no import, static, dynamic or in a type comment, and `starter/hooks/lib/shell-exact.mjs` holds the same bytes. Test: `test/scripts/guard-reader-ships.test.ts`
- **guard-one-reader/AC-4** — The plan of the assembly, on this repository, has `lib/shell-exact.mjs` in `.claude/hooks/` with class `kit`, and every relative import of the guard there is in that plan; there is exactly one. Test: `test/scripts/guard-reader-ships.test.ts`
- **guard-one-reader/AC-5** — `parseBash` returns, with literal expected values, per command `program`, `args`, `assigns`, `outs`, `ins`, `redirects`, `sep` and `depth`, and `opaque`, of: `FOO=1 cat "a b" $X >o 2>&1 <i`, `a && (b | c); d &`, `cat <<'E'⏎it's $(x)⏎E⏎ls`, `cat <<-E⏎⇥x⏎⇥E`, `ls # it's`, `((i>3))`, `echo {a,b}"{c,d}"`, `ls "" ''`, `ls 2>&1<a.txt`, `cat <&x`, `ls 2>&-` (no file) and `rm >2> x` (an empty word and `x` in `outs`); `⇥` is a tab. Test: `test/starter/guard-one-reader.test.ts`
- **guard-one-reader/AC-6** — Each command in the table "What gets stricter" is refused, with the reason of its row and `(#12)`; the test reads the table from this file. `(( #)); git status` is refused, and so is 21 times `((` around `x`, with its reason; 20 times asks. These neighbours keep the verdict of now: `[[ a =~ (b) ]]`, `((i++))`, `((16#ff))`, `((1⏎))`, `cat <<'E'⏎x⏎E⏎((1⏎))`, `case a in a) ls;; esac` and `a=(b c)` ask; `echo x >&out.txt`, `echo x >&'out.txt'`, `echo a#b`, `echo "${X:-a}"`, `ls 2>out.txt`, `ls 2>&1<a.txt`, `echo '>&' 2>out.txt`, `echo "2" >out.txt`, `ls >` and `` cat <<'EOF'⏎$(x) `y` it's⏎EOF `` are allowed. Test: `test/starter/guard-one-reader.test.ts`
- **guard-one-reader/AC-7** — The app still refuses what it does not read, for the main session: `` echo `ls` ``, `echo "$(ls)"`, `echo $((1+2))`, `echo $'a'`, `echo $"a"`, `cat <(ls)`, `ls >(cat)`, `echo ${X:-a b}`, `cat <<EOF⏎$(x)⏎EOF`, `` cat <<EOF⏎`x`⏎EOF ``, `cat <<-'E'; ((1⏎E⏎))⏎git push origin main⏎E`, `cat <<EOF⏎${X:=a}⏎EOF`, `cat <<EOF⏎a\⏎b⏎EOF`, `cat <<EOF⏎a\` without a last newline, `a[1 2]=3`, `cat <<'E'; ((1⏎E⏎))⏎git push origin main⏎E`, `cat <<E"O"F⏎x⏎EOF`, `echo a |\⏎| b`, `echo a >\⏎b`, `((1<<2))` and `ls` with a carriage return behind it. Test: `test/starter/guard-one-reader.test.ts`
- **guard-one-reader/AC-8** — What stands in `(( … ))` is still judged: `((git push origin main))` and `((x > .env))` are refused, each with every reason that the command inside gives by itself (`git push origin main`, `x > .env`). Test: `test/starter/guard-one-reader.test.ts`
- **guard-one-reader/AC-9** — Against the real bash, in the cage (`inKooi`): for a fixed list of at least 20 texts whose command is `printf '[%s]'`, the words that `parseBash` returns are the arguments that bash hands over, and the files that bash makes are those in `outs`. In the list: quotes in each other, an escaped space, a line continuation in and between words, `a#b`, a comment, `{a,b}`, `2>&1<in`, `>& 1<in b`, `'>&' 2>o`, a here-document with a quote in it, and a here-document with tabs. A row for which bash itself gives a syntax error is invalid. And `x >&'a\b'` makes the file `ab` or `a\b`, by the version of bash. Test: `test/starter/guard-one-reader-bash.test.ts`
- **guard-one-reader/AC-10** — As a process in a throwaway app, `ls` is allowed with the file in place, and refused with exit 2 and the verbatim text when the file is missing, is empty, has a syntax error, throws while it loads, has no `readExactly`, gives tokens without `at` and `end`, or gives a delimiter without its body; `pnpm issue:lesson create .pr-text/a .pr-text/b --opens-app=no` is refused with that text too. A file that never finishes loading gives exit 2. Test: `test/starter/guard-reader-missing.test.ts`
- **guard-one-reader/AC-11** — In that app, without the file, a `Read` of `README.md` is allowed, a `Read` of `.env` is refused, and an `Edit` and a `Write` of the reader file ask. With the file put back, `ls` is allowed. Test: `test/starter/guard-reader-missing.test.ts`
- **guard-one-reader/AC-12** — A write to the file is held as one to the guard: `Edit` of it, `echo x > .claude/hooks/lib/shell-exact.mjs` and `rm -rf .claude/hooks/lib` get the verdict that the same command gets for the guard, or for the folder `.claude/hooks`, for the main session, `developer`, `tester` and `reviewer`, none is allowed, and each holds the question about the agent's hooks. Test: `test/starter/guard-one-reader.test.ts`
- **guard-one-reader/AC-13** — `parseBash` answers within five seconds, the bound of `starter-guard-brackets`, on each of: 50,000 words, 20,000 times `ls;`, 20,000 redirects, 20,000 quoted words, 5,000 times `((1));`, 20,000 line continuations, 2,000 times `((` around `x` with every bracket closed, 500 times such a one of 20 deep, a here-document of 50,000 lines, `echo a` with 50,000 times a line continuation and `]` in one word, and 50,000 times `(` around `x` with every bracket closed by itself (` )`). Test: `test/starter/guard-one-reader.test.ts`
- **guard-one-reader/AC-14** — As a process, started through a folder that is a link to the throwaway app, and through a link to `guard.mjs` itself, `git push origin main` is refused with exit 2 and `ls` is allowed; without the reader file `ls` is refused there too. Test: `test/starter/guard-reader-missing.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A redirect without a target (`ls >`, `vitest run <path>`) | As now; bash gives a syntax error and runs nothing | n/a |
| The switch to a kit update stops halfway | Every command is refused until the owner restores the folder (AC-10) | n/a |
| `guard.mjs` itself is missing | As now: `"onFailure": "block"` | n/a |
| The reader throws on a command, or does not end | As now: exit 2 for an error, and the time limit of the hook with `"onFailure": "block"` | n/a |
| An app that does not update | Nothing changes | n/a |

## Also affects

- **Code, kit:** `rails/hooks/lib/shell-exact.mjs` (the three additions, the types), `rails/hooks/lib/shell.mjs` (takes the types from there), `scripts/kit/starter-overlays.mjs` (one row that copies the text, and the header), `.prettierignore` (the line `starter/hooks/lib/`).
- **Why that line:** `rails/hooks/` is not formatted, so its copy would turn `pnpm format:check` red. Formatting the source instead changes some 20 places in a file that the kit trusts, and nothing keeps it formatted. The line ships with the file and does nothing in an app, where `.claude/` is ignored already.
- **Code, app:** `starter/hooks/guard.mjs` (section 1, `decideBash`, the import), `starter/hooks/lib/shell-exact.mjs` (derived).
- **Tests that change**, with this spec as the reason (R-TEST-02); any other red test is a stop. `test/starter/guard-kit-update.test.ts`, `test/starter/guard-schema-from-ci.test.ts` and `test/starter/guard-lesson.test.ts` copy the guard into a throwaway app as one file; they now copy `lib/` too. No expectation changes. `test/hooks/gate-launchers.test.ts` gets rows for addition 3, and `test/scripts/kit-update-ships.test.ts` holds the new text of step 5 of "Updating the kit" (see the docs below).
- **Specs, by the main session:** `gate-launchers` ("The table is not shared with the starter guard", "The starter guard gets no exact reader", the line on `.kit/starter.json` and, under "Reuse and UX", that `shell-exact.mjs` imports a type from `shell.mjs` say what holds now; the table of tokens gets `at` and `end`), `starter-guard-brackets` ("an app gets the hook as one file").
- **Docs in the same PR:** `docs/how-it-works.md` (the row "Guard"), `docs/operations/gate-limits.md` (the app uses the reader too), `starter/docs/landing-boundary.md` (step 5 of "Updating the kit": what to do when every command is refused after a switch that stopped halfway), ticket 94 (the first box of piece 2b without "and launchers", a new box in piece 3 as in OV-2, and the three boxes of 2b checked; for "The kit still runs its guard" the proof is AC-3 and `test/rails/guard-imports.test.ts`), and a fragment in `docs/template-changelog.d/`, `kind: changed`, with `### When updating`: the file comes with the kit, nothing to do.
- **Not changed:** `starter/CLAUDE.kit.md`, `starter/AGENTS.md`, `starter/.claude/settings.json`, `starter/github/CODEOWNERS`, `.kit/starter.json`.
- **Checks:** `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm ratchet`, `test/scripts/starter-overlays.test.ts`, `test/scripts/starter-assemble.test.ts`, `test/scripts/starter-classes.test.ts`, `test/scripts/parser-keywords.test.ts` (withdrawn), `test/rails/guard-imports.test.ts`. No database check and no permission is touched.

## Out of scope

The launcher tables of both guards (OV-2); the rules on git and GitHub (piece 3); secrets and writes outside the worktree (piece 4); the masks per character; a wider list of delimiters in the app.

## Test plan

1. Before the build, done on 27 December 2026 with a throwaway build that judged texts and ran none:

   | Old against new | Cases | Looser | Stricter |
   |---|---|---|---|
   | App: 111,563 texts from this repository, four roles | 446,252 | 0 | 40 (18 texts) |
   | App: random pieces of shell, main session | 1,079,363 | 0 | 28,044 |
   | App: random command lines, main session | 822,215 | 0 | 10,420 |
   | Kit: 53,797 texts from this repository, and 13,660 made from them, four roles | 269,808 | 0 | 0; every verdict and refusal id equal |

   The random texts hold here-documents with more behind the delimiter, two on one line, and a `((` over more lines. Where both builds read the text (1,069,047 times), `parseBash` gave the same result, except for the number between two redirects and the number of `((` marks. Each stricter verdict was sorted by its reason: all are in the table of that build or have a cause named below it. In the cage, bash confirmed addition 2, the quoted number, the comment behind a redirect, the number between two redirects and where a here-document behind a `((` starts. The rest of AC-9 has not run against bash yet. The ways to break the file in AC-10 and the time of AC-13 (at most 0.1 second) were tried too. The tests of `test/starter` and 14 other files that touch a guard or the assembly gave 23 red tests, all in the three files that copy the guard as one file; with the copy repaired all 6,656 pass.
2. The developer adds stubs: `at` and `end` as `-1`, a reader file in `starter/hooks/lib/` that gives no tokens, and no import of it yet. The tester writes the tests from this spec. What a table gets wrong goes to the main session.
3. Red before the build, each on an `expect`: AC-1, AC-2, "the same bytes" of AC-3 and "exactly one" of AC-4 (the stubs meet the rest of those two), `rm >2> x` of AC-5, the refusals of AC-6, AC-10, and AC-14. Green from the start, as a guard against loss: the rest of AC-5, AC-7, AC-8, AC-9, AC-11, AC-12, AC-13 and the neighbours of AC-6.
4. After the build the comparison of step 1 again, with the real files, and for the kit with every verdict and id equal, the made texts included, except a refusal for addition 3. A looser verdict is a stop. A stricter one is right only when it is in the table or has one of the three causes. The script also compares what `parseBash` returns, not only the verdict. The PR says that it ran, and the numbers.
5. An assembled app in a throwaway folder: the guard runs there as a process, with `ls` and with `git push origin main`. Then a switch from a commit with the guard of now to one with both files, and back.
6. Two extra readers, the `reviewer` and the skill `security-review` look at the exact head; the owner lands the PR.

## Open questions

- **OV-1** — The file with the reader is missing or broken in an app. Does the guard refuse only commands, and not every tool? Decided: yes (owner, 27 December 2026). Reading and editing do not use the reader and keep their rules, and the agent can still say what is wrong.
- **OV-2** — Do the launchers (`timeout`, `env`, `npx`) move to piece 3? Decided: yes (owner, 27 December 2026). Each guard has its own table for them, and they differ on purpose. "And launchers" goes out of the box of piece 2b, and piece 3 gets a box for it: the rules on git are the first that need the command behind a launcher in both guards.
