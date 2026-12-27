---
status: approved
namespace: starter-guard-brackets
---

# The guard of an app: a bracket in a pattern

## Goal

The guard of an app (`starter/hooks/guard.mjs`) reads a bracket expression (`[abc]`, `[!x]`, `[[:alpha:]]`) in a word of a command at least as broadly as the shell: it ends where the shell ends it, and a bracket that the guard does not read exactly counts as anything. Git pathspecs, the tools Grep and Glob, and the text for an MCP tool go through the same reader, for where a bracket ends and which characters it holds.

Route: ultra (a safeguard, an owner path). The tester writes the tests first; the owner lands the PR. The hook stays a first line, not a boundary (`docs/plans/backlog/starter-design.md` §1).

## Roles and who sees what

Every agent in an app, also the main session, gets the same verdicts. What the `tester` (#17) and the `reviewer` (#20) are refused stays refused.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route.

## Integration

n/a — no external service. The hook reads the text of a command or tool call.

## Copy the shape of

n/a for `docs/gouden-pad.md` — no app code. Shapes in this repository:

- `starter/hooks/guard.mjs` — `bracketClass`, `globSource`, `pathspecRegex`, `relReason`, `globHitsSecret` and `braceWords`, which change; the refusal in `listWords` for braces that the guard does not read
- `test/starter/guard-lost-refusals.test.ts` — rows of commands per verdict, with a fake environment
- `test/hooks/shell-glob-klasse-bash.test.ts` — a comparison with real bash

## Reuse and UX

The only code file is `starter/hooks/guard.mjs`. No new dependency, export, role or rule number; `decide(payload, base)` keeps its signature. Functions: at most 60 lines, 3 parameters, depth 3. The reader of the kit (`globTekstRegex` in `rails/hooks/lib/shell.mjs`) is not imported: an app gets only the exact reader of the kit (spec `guard-one-reader`).

### How a bracket is read

One reader serves every caller of `globSource`: secret names in a command and in the text behind an operator of `${…}` (`printsUnsafe`), protected and generated paths, `gh` as a word, git pathspecs, the tools Grep and Glob (`checkReadTool`), and the strings that an MCP tool gets (`checkMcp`).

| Bracket | Counts as |
|---|---|
| Plain (`[abc]`, `[a-z]`): ends at the first `]` that is not in first place (after a `!` or `^`); a `[` in it is a character | exactly its characters, without regard to case |
| Negated (`[!x]`, `[^x]`) | any one character; with a range that runs backwards, also counted with the `/` it leaves out in front (`[!z-a]`, `[!-*]`), the whole pattern is anything |
| With a named class `[:name:]` (letters `a` to `z`), whose own `]` does not end the bracket | any one character |
| Unreadable: it holds `[=`, `[.` or a `[:` that is no named class behind the opening `[` (`[[.x]`, not `[...x]`), a backslash, a named class right behind a `-`, or a named class and a loose `[`; or it has no end but does hold a named class or is `[!]` or `[^]` | anything, from the `[` to the end of the pattern |
| Any other `[` without an end (`[ab`, `x[]`) | the character `[` |

- "Any one character" is no slash, except in a git pathspec, for a negated bracket too.
- In a git pathspec a backslash inside a bracket makes it unreadable. Outside a bracket `\[` and `\\` are that character, so `\[` opens no bracket; behind any other backslash the next character is read as without it, so `\*` stays a wildcard.
- In a list `{a,b}` of Grep, Glob or an MCP tool, a comma or a brace inside a bracket makes the list and all that follows it count as anything together, also as a name with a dot in front.
- In the text for an MCP tool, which is often JSON or a regular expression, and in a literal name (`file_path` of Read, `path` of Grep and Glob), "anything" applies only when the literal text directly in front of the bracket, back to the last `/`, `{` or `,`, is not empty and is the start of a secret name (`.e`, `id_`). Otherwise such a bracket ends at its first `]` that is not in first place and counts as exactly its characters, or, when negated, as any one character; such a list counts as its parts.
- A pattern of wildcards only (`*`, `*.*`) stays allowed.
- `gh` as a word: a word with a named class is always tried against `gh`; the letters in the name of the class do not count.
- More lists in one word than the guard expands is a refusal with the text on braces, never an error.

**A quote or backslash in an unquoted bracket.** The guard refuses every word, also the target of a redirect, in which a quoted or escaped `]`, `-` or `:` stands inside an unquoted bracket (`[a"]"b]`, `[a\-z]`). It looks at every word that a list `{a,b}` makes. The same reader finds that bracket, with the quoted characters blanked out; a `[` that it reads as a character refuses nothing. A `-` right before the closing `]` passes (`[a-c\-]`), and so do other quoted characters (`[\"\']`), a bracket that is quoted as a whole, and quotes outside the bracket. In a word that also holds a variable, any quoted or escaped character behind an unquoted `[` refuses it, because the value of the variable decides where the bracket ends. A variable in double quotes is no such character (`["${X:-none}"]`), and a bracket of plain characters does not count, because it surely ends at its `]` (`app/[id]/"$X-b"`).

**A git path in double quotes.** Bash keeps the backslash in `"[x\]l]"`, and git reads it. `readDouble` stays as it is; the guard refuses a path of a git command that writes paths (`GIT_PATH_WRITERS`) when a `\]` or `\-` in double quotes stands inside a bracket, wherever that bracket opened.

### Verdicts

| Verdict | Commands |
|---|---|
| Deny with `(#1)`: named class | `cat .[[:alpha:]]nv`, `head .[[:lower:]]*`, `cat .e[[:alpha:]]v`, `cat .[![:digit:]]nv`, `cat .[^[:digit:]]nv`, `cat .[[:alpha:][:digit:]]nv`, `cat .[x[:alpha:]]nv`, `cat id_[[:alpha:]]sa`, `cat < .[[:alpha:]]nv`, `find . -name .[[:alpha:]]nv` |
| Deny with `(#1)`: end and negation | `cat .e[n[]v`, `cat .e[[n]v`, `cat .e[]n]v`, `cat .e[!]]v`, `cat .[!E]nv`, `cat .[^A-Z]nv`, `cat .e[\!n]v`, `cat .e['^'n]v`, `cat .e[z-an]v` |
| Deny with `(#1)`: unreadable | `cat .[[=e=]]nv`, `cat .[[.e.]]nv`, `cat .e[[:n]v`, `cat .e[n[:alpha:]v`, `cat .[[:e:]n[v]`, `cat .e[a-[:alpha:]]v`, `cat .e[!]v`, `cat .e[[::]a[:alpha:][:alpha:]]v` |
| Deny with `(#12)`: quoted | `cat .e[n\]]v`, `cat .e[n"]"]v`, `cat .e[n"]["x]v`, `cat .git[a\-z]credentials`, `cat .git[a"-"z]credentials`, `ls src/x[a"-"c].ts`, `cat .e[[:digit:]"]"n]v`, `cat < .e[n"]"x]v`, `cat < .git[a"-"z]credentials`, `cat .e[[":"alpha:]]v`, `cat .e["$X\${n[0]}"]v`, `cat .git[a"$X\${-}"z]credentials`, `cat .e[$X]"]"n]v`, `cat .git[$X]a"-"z]credentials`, `cat .e[$X]"\${n[0]}"]v`, `cat .e[$X]"\$n"]v`; behind a list: `cat .e{[n,a]}"]"]v`, `cat .git{[a,b]}"-"z]credentials`, `cat .e{[n,a]}\]]v`, `rm db/schema.snapshot.sq{[l,a]}"]"]`, `cat < .e{[n,a]}"]"]v` |
| Deny with `(#12)`: git path in double quotes | `git rm "db/schema.snapshot.sq[x\]l]"`, `git rm "db/schema.snapshot.sq[[:digit:]\]l]"`, `git rm 'db/schema.snapshot.sq[x'"\]l]"`, `git rm "db/migrations/2026010100000[a\-z]_init.sql"`, and the first of these paths behind `git restore`, `git checkout --`, `git checkout-index -f --`, `git clean -f`, `git apply` and `git mv` |
| Deny with `can match`: paths | `cp x .gi[[:alpha:]]/hooks/pre-commit`, `rm -rf .gi[[:lower:]]`, `rm .gi[t[]`, `rm db/schema.snapshot.sq[[:alpha:]]`, `rm db/migrations/2026010[[:digit:]]000000_init.sql`, `cp x src/web/routeTree.ge[[:alpha:]].ts` |
| Deny with `can match`: git | `git rm 'db/schema.snapshot.sq[[:alpha:]]'`, `git rm 'db/schema.snapshot.sq[l[]'`, `git rm 'db[!x]schema.snapshot.sql'`, `git rm 'db[[:punct:]]schema.snapshot.sql'`, `git rm 'db/schema.snapshot.sq[x\]l]'`, `git rm 'db/schema.snapshot.sq[\!l]'`, `git rm 'db/s\chema.snapshot.sq[x\]l]'`, `git checkout origin/main -- 'db/migration[[:alpha:]]'`, `git rm '.g\i[t]/config'` |
| Deny with `(#15)`: a backslash without a bracket | `git rm 'db/schema.snapshot.s\ql'` |
| Deny with `can be gh` | `cp g[[:alpha:]] x`, `cp [[:lower:]][[:lower:]] x`, `pnpm exec g[h[] pr view 5` |
| Tools: Glob `pattern` and Grep `glob`, deny with `(#1)` | `.[[:alpha:]]nv`, `**/.[[:alpha:]]nv`, `.e[n[]v`, `.[!E]nv`, `.e[n\]]v`, `.e[n\]v`, `{.e[n,x]v,b}`, `{.e[n,x],b}v`, `{.e[n{],b}v`, `{.e[n}],b}v`, `?en[!-*]`, `{}.en[!-*]` |
| MCP: a string for `mcp__x__get`, deny with `(#1)` | `.[[:alpha:]]nv`, `/repo/.[[:alpha:]]nv`, `.e[n[]v`, `.e[n\]]v`, `{.e[n,x],b}v`, `.[e][!\x]v`, `.E[n\]]v`, `[]i\]d_rsa` |
| Allowed: commands | `cat [0-9]*`, `cat [[:alpha:]]*.md`, `cat src/[[:alpha:]]*.ts`, `cat *[[:digit:]].md`, `cat src/[!_]*.ts`, `ls docs/[a-z]*-[0-9]*.md`, `ls .[c-d]*`, `cat .git[a-z]*`, `cat app/[id]/page.tsx`, `cat src/\[id\].tsx`, `cat "src/[id].tsx"`, `cat app/[id]/$X`, `cat app/[id]/"$X"`, `cat app/[id]/"$X-b.ts"`, `ls x[$X].ts`, `ls x[]`, `ls src/[a-c\-].ts`, `ls src/[a-z]*"-x"[0-9].ts`, `ls x["a-b"`, `cat < src/[a]b.ts`, `git rm "src/\[id\].tsx"`, `echo ${X:-[a-z]}`, `echo ["${X:-none}"]`, `grep '[^\]]*' src/a.ts`, `grep '[[:space:]]' src/a.ts`, `grep [\"\'] src/a.ts`, `rg '.[[:alpha:]]nv' src`, `git rm 'src/[!a]b.ts'`, `git log --grep '[a-z]'`, `git log --grep "[a\-z]"`, `git grep "[^\]]" src`, `git commit -m "x [a\-b]"`, `git rm "src/\[a\-z].ts"`, `git rm '\\*'`, `git rm "db/schema.snapshot.sq[[\"]\-["`, `ls x[[]"-"a]`; with a list: `ls src/{a,b}"-"c.ts`, `ls src/{a,b}"]"c.ts`, `ls "src/{[a,b]}-c.ts"`, `ls src/{a,b}/[c-d]"-x".ts`, `ls {a,[id]}/"a-b".ts`, `ls src/{a,b}[a-c\-].ts` |
| Allowed: Glob `pattern` and Grep `glob` | `**/*`, `**/*.[jt]s`, `**/*.{ts,tsx}`, `src/[[:alpha:]]*.ts`, `src/{a,[id]}/x.ts`, `**/[id].tsx`, `**/\[id\].tsx`, `{[a-z]*,b}.ts`, `{ts,tsx}[a,b]`, `**/[!_]*.ts` |
| Allowed: MCP, a string for `mcp__x__get` | `{"ids":["a","b"]}`, `[["a","b"]]`, `{"a":[{"b":[1,2]}]}`, `[\w-]+`, `[\w.-]*`, `.*[\w-]+`, `\.[\w-]+$`, `.items[].id`, `src/[id]/page.tsx`, `{[!],b}` |
| Allowed: `file_path` of Read, `path` of Grep and Glob | `app/[[...slug]]/page.tsx`, `app/[...slug]/page.tsx` |
| Allowed: read exactly | `cat .e[[]n]v`, `git rm 'db/schema.snapshot.sq\[l]'` |
| Asks | `rm -f src/x[0-9].ts`, `rm dist/[!a]*.js`, `cp * x` |
| Deny, the price of reading broadly | `cat [[:upper:]]*`, `cat [[:digit:]]*`, `cat [!is]*`, `ls [!]h`, `ls x[!z-a]`, `grep [\[\]] src/a.ts`, `grep [a-z\-_] src/a.ts`, `git restore 'src/[[:alpha:]]*.ts'`, `cat app/[[...slug]]/page.tsx`, `cp [[:digit:]]* out/`, `mv [[:alpha:]]* dist/` |
| Deny, the price for Glob `pattern` and Grep `glob` | `app/[[...slug]]/*`, `{[a,b]*,c}.ts` |
| Deny, the price for MCP, a string for `mcp__x__get` | `s[\w-]+`, `id_[\w-]+` |

The row "read exactly" holds commands for which the new reading is narrower, because no reader matches a protected name with them: the shell ends `[[]` at its first `]`, so the first names a file `.e[n]v`, and `\[` is a character for git, so the second names a file with a `[`. In the text for an MCP tool and in a literal name `[[=]` counts as its two characters.

### Messages (verbatim)

| Refusal | Text |
|---|---|
| A quoted or escaped character inside a bracket (both #12 rows) | names as its reason ``a quoted or escaped `]`, `-` or `:` inside brackets: write a range such as `[0-9]` or the literal name, or put a search pattern in single quotes`` |
| `(#1)` in a command or a tool that reads, `can match` and `can be gh`, when the word holds a `[` and is refused for what its pattern can match, not for an exact name in it | the text of the refusal, then ``: write a range such as `[0-9]` or the literal name`` |

The other refusals, and those of an MCP tool, keep their texts.

## Acceptance criteria

- **starter-guard-brackets/AC-1** (risk) — Every command in the row "named class" is a deny with `(#1)`. Test: `test/starter/guard-brackets.test.ts`
- **starter-guard-brackets/AC-2** (risk) — Every command in the row "end and negation" is a deny with `(#1)`. Test: `test/starter/guard-brackets.test.ts`
- **starter-guard-brackets/AC-3** (risk) — Every command in the row "unreadable" is a deny with `(#1)`. Test: `test/starter/guard-brackets.test.ts`
- **starter-guard-brackets/AC-4** (risk) — Every command in the row "quoted" is a deny with `(#12)` and the literal message. Test: `test/starter/guard-brackets.test.ts`
- **starter-guard-brackets/AC-5** (risk) — Every command in the row "paths" is a deny whose text holds `can match`. Test: `test/starter/guard-brackets.test.ts`
- **starter-guard-brackets/AC-6** (risk) — Every command in the row "git" is a deny whose text holds `can match`. Test: `test/starter/guard-brackets.test.ts`
- **starter-guard-brackets/AC-7** (risk) — Every command in the row "can be gh" is a deny with `(#11)`. Test: `test/starter/guard-brackets.test.ts`
- **starter-guard-brackets/AC-8** (risk) — Every pattern in the row "Tools" is a deny with `(#1)` as `pattern` of Glob and as `glob` of Grep. Test: `test/starter/guard-brackets.test.ts`
- **starter-guard-brackets/AC-9** — Every command in the row "Allowed: commands" passes without a question. Test: `test/starter/guard-brackets.test.ts`
- **starter-guard-brackets/AC-10** — Every pattern in the row "Allowed: Glob `pattern` and Grep `glob`" passes without a question for both tools. Test: `test/starter/guard-brackets.test.ts`
- **starter-guard-brackets/AC-11** — Every command in the row "Asks" is an ask without a deny. Test: `test/starter/guard-brackets.test.ts`
- **starter-guard-brackets/AC-12** — Every command, pattern and string in the three rows that name a price is a deny. Test: `test/starter/guard-brackets.test.ts`
- **starter-guard-brackets/AC-13** (risk) — Given at least 2,000 generated words `cat .e<bracket>v`, from a fixed seed, whose bracket has one to five parts (plain characters, `-`, `!`, `^`, `[`, `]`, named classes, malformed ones such as `[::]`, `[=n=]`, `[.n.]`, and quoted or escaped characters) and which end in some cases in a second bracket, `*` or `?`, when bash matches the same word with `.k` for `.e` and `q` for `v` against real files with harmless names in a temp folder, then the guard denies the command for every word for which bash finds `.knq`, with every other word behind `<` (`cat < .e<bracket>v`); the test also requires that bash finds it for at least 500 of them. The same holds for as many words behind `cat` in which a list `{a,b}` cuts through the bracket. Test: `test/starter/guard-brackets.test.ts`
- **starter-guard-brackets/AC-14** — Given a word of 20,000 times `[`, alone, with a letter in front and with a quoted character in front, and a Glob `pattern` and an unquoted word of `cat` with 3,000 times `{[,],a}` between an `s` and a `q`, then `decide` answers each within 5 seconds and without an error, the last two with a deny. The same holds for many stars side by side or with an empty list between them, and for thousands of braces with a bracket behind them. Test: `test/starter/guard-brackets.test.ts`
- **starter-guard-brackets/AC-15** (risk) — Every command in the row "git path in double quotes" is a deny with `(#12)` and the literal message. Test: `test/starter/guard-brackets.test.ts`
- **starter-guard-brackets/AC-16** (risk) — The command in the row "a backslash without a bracket" is a deny with `(#15)`. Test: `test/starter/guard-brackets.test.ts`
- **starter-guard-brackets/AC-17** (risk) — Every string in the row "MCP: a string for `mcp__x__get`", at the top of the input and inside a list in it, is a deny with `(#1)`. Test: `test/starter/guard-brackets.test.ts`
- **starter-guard-brackets/AC-18** — Every string in the row "Allowed: MCP" passes without a question. Test: `test/starter/guard-brackets.test.ts`
- **starter-guard-brackets/AC-19** — Every command in the row "read exactly" passes without a question. Test: `test/starter/guard-brackets.test.ts`
- **starter-guard-brackets/AC-20** — The refusals of `cat [[:digit:]]*`, both of `cp [[:digit:]]* out/`, of the Glob `pattern` `.[[:alpha:]]nv` and of `rm db/schema.snapshot.sq[[:alpha:]]` end in the literal way out of the table; those for an exact name (`cat .env`, `app/[id]/.env` in a command, Read and Glob) and for a pattern without a `[` (`cat .env*`, `rm .gi*`, `cp g* x`) have no way out. Test: `test/starter/guard-brackets.test.ts`
- **starter-guard-brackets/AC-21** — Every name in the row "Allowed: `file_path` of Read" passes without a question in all three tools; `.e[n]v` in the same place is a deny with `(#1)`. Test: `test/starter/guard-brackets.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A range that runs backwards (`[z-a]`), negated too | The pattern counts as anything (AC-2, `cat .e[z-an]v`; AC-8, `?en[!-*]`) | n/a |
| A `$` inside a bracket, or a `${…}` around one, and nothing quoted behind the `[` | No change: the rules on `$` decide | n/a |
| Extended patterns (`.@(x)`, `!(x)`) | No change: the parentheses end the word and the command asks | n/a |
| Shell and git or ripgrep end a bracket at another place | The unreadable forms cover both readings (AC-3, AC-6, AC-8) | n/a |
| JSON or a regular expression as text for an MCP tool | Passes, unless the text in front of a bracket starts a secret name (AC-17, AC-18) | n/a |
| An unquoted regular expression with brackets behind `grep` | Can be refused (AC-12); in quotes it passes (AC-9) | n/a |

## Also affects

- `test/starter/guard-brackets.test.ts`. No existing test row changes its verdict.
- `docs/plans/backlog/starter-design.md`: the bullet on `git`, `gh` and redirect targets gets one sentence on how a bracket is read, with the name of this spec.
- A changelog fragment in `docs/template-changelog.d/` with `kind: changed`, without `### Bij een update`: the hook is a kit file and an app has nothing to do.
- No change in `rails/hooks/`: the reader of the kit has its own rule for these forms (`test/hooks/shell-glob-klasse-bash.test.ts`), and the role gate refuses an unquoted named class. No change in `starter/scripts/kit/pr-merge.mjs` either: a CODEOWNERS pattern has no brackets.

## Out of scope

- Which words the guard tries as a pattern, how it cuts a pattern into names, and the list of names it tries them against.
- One shared reader for the kit and the app: that is stage G of `docs/plans/backlog/framework-refactor.md`.

## Test plan

1. The tester writes AC-1 to AC-21 and reports the first run to the main session.
2. The developer builds until `pnpm exec vitest run test/starter` is green, and updates the design and the changelog fragment.
3. AC-13 needs bash 4 or later and skips on an older one, as `test/hooks/shell-glob-klasse-bash.test.ts` does; CI has it.
4. Two extra readers, the `reviewer` and the skill `security-review` look at the exact head; the owner lands the PR.

## Open questions

- **OV-1** — A named class counts as any one character, so `cat [[:digit:]]*` is refused where `cat [0-9]*` passes; the other choice is a table with the characters of each class. Recommendation: any one character; the refusal is rare, the other spelling passes, and a table depends on the language settings of the shell.
- **OV-2** — A quoted or escaped `]`, `-` or `:` inside an unquoted bracket is refused, which also hits an unquoted regular expression such as `grep [a-z\-_] src/a.ts`; the other choice is to pass the place of every quote to all rules. Recommendation: refuse; quoting the pattern solves it, and the change stays small.
- **OV-3** — A negated bracket counts as any one character, so `cat [!is]*` is refused; the other choice is to exclude its characters with regard to case. Recommendation: any one character; one rule then also covers a quoted `!` and the slash in a pathspec.
