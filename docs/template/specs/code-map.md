---
status: approved
namespace: code-map
---

# Code map

## Goal

One command tells an agent in a large app where something is in the code and which areas the app has, computed from the
files at every call, so there is nothing to keep up to date (ticket
`docs/plans/backlog/framework-refactor-tickets/73-code-map.md`). Route: full. The owner merges (`scripts/**`, `starter/**`).

## Roles and who sees what

- Template: `node scripts/kit/facts.mjs where <word...>`. The role gate already lets the reviewer run it with free words and
  `--alle`, `--all` or `--json` (`rails/hooks/lib/role-gate.mjs:1537`); gate and settings do not change.
- App: `node scripts/kit/code-map.mjs <word...>`. The starter's guard keeps the reviewer on a read list without `node`; that
  stays, the reviewer there uses Grep.

## Data changes (with grants)

n/a — no database; the script only reads `db/schema.snapshot.sql`.

## Routes and error codes

n/a — no route. The exit codes are under "Edge cases".

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/tokens.mjs` — a shipping script with exported functions and a small CLI at the bottom, on which `scripts/kit/facts.mjs` is a view
- `test/scripts/tokens-module.test.ts` — the test that both entries give the same answer
- `scripts/kit/facts.mjs` — the subcommands for a path and a chapter: a subcommand whose next words stay literal, output written before the exit

## Reuse and UX

**Module.** `scripts/kit/code-map.mjs` imports `node:` modules, `./postgres-tokens.mjs` (already ships) and, only for
a search, `typescript` through a dynamic import. The limits are exported constants. `facts.mjs` calls its functions.
With `--components` it answers from `./component-search.mjs`, also loaded through a dynamic import
([component-search](component-search.md)); the usage line of an unknown option is
`Usage: node scripts/kit/code-map.mjs [--components] [word...] [--all] [--json]`.

**Files.** `git ls-files -co --exclude-standard -z` from the root of the repo around the working directory, without duplicates.
A listed file that is gone is skipped. Every file counts by path; text is read only of `.ts`, `.tsx`, `.mjs`, `.js`, `.md` and
`.sql`. `*.gen.ts` files are left out, as hit and as user. Nothing is written.

**Keys** (what is compared). Words, path segments and names split at case changes, digits and every character that is no letter or digit
(`maxFileSize`, `max-file-size` and `MAX_FILE_SIZE` give the same three tokens). One function makes the key, for both sides:
lower case; longer than two characters and ending in `s` but not `ss`: drop it; then a final `ie` becomes `y`; then a final `e`
after `s`, `x`, `z`, `ch` or `sh` goes; then, longer than
three characters, a final `s` that is not `ss` goes once more (`statuses` and `status` both give `statu`). So `companies` equals `company` and `boxes` equals `box`. Keys match when equal, not by prefix.
Every argument is split the same way, so `max-file-size` and `"max file size"` are three words.

**Names**, each with its line:

| Source | Names |
|---|---|
| Code files, TypeScript AST, top level only | every export (also destructured, `export { a as b }` and re-exports by name; `export *` gives none) |
| Same | `defineContract({…})`: `METHOD /path` and the permission; keys of the table in `definePermissions(…)`; strings in `defineErrorCodes([…])` and in the array `coreErrorCodes` |
| `db/schema.snapshot.sql`, with `lexPostgres` | tables, views and functions, as `schema.name` |
| `.md` | the first `# ` heading |

`lexPostgres` refuses every text that names `standard_conforming_strings` (`scripts/kit/postgres-tokens.mjs:23`) and the
snapshot does (`db/schema.snapshot.sql:14`). The script therefore blanks exactly the line `SET standard_conforming_strings = on;`
(the default, so the reading stays right) and keeps the line numbers. `postgres-tokens.mjs` does not change.

**Search**, first step with a hit wins:

1. Files in which every word matches the path or a name.
2. Files in which at least one word does. First line: `No file matches all words; these match at least one:`

Nothing found is an answer too: the map does not search text, the message sends the agent to Grep. A file is parsed only when its text
holds a word (case-insensitive, on the key; without the final `y` when a consonant stands before it, so `category` finds `categories`).
Reading imports (`ts.preProcessFile`) is no parse. Every search loads `typescript`, the overview does not.

**Groups**, in golden-path order; a file is in the first row of this rule list that fits, and is shown in the order given:

- Rules: tests (`*.test.*`, `*.test-helper.*`, `test/`, `e2e/`, `db/tests/`), documents (`.md`), core (`src/core/`), database
  (`db/`, `src/api/db/`), shared (`src/shared/`), API (`src/api/`), screen (`src/web/`), other.
- Order: `documents`, `database`, `shared`, `API`, `screen`, `core`, `other`, `tests`. An empty group is not shown.

**Order in a group:** more matching words; then a file with a name that has exactly the words (`startFileContract`; of a database name without its schema, so `accounts` puts the snapshot with `app.accounts` first; within a file the name written as typed goes first), then the best place of the match (whole base name: the part before the first dot,
part of the base name, folder, name only; with several words the weakest place counts); then a file that declares the name before one that re-exports it;
then more users; then path.

**Users.** `used by N` counts the code files that import the file (static, type, re-export, dynamic with a literal path; relative
or through `imports` in the root `package.json`), per file and not per name; files that are no test are listed first. Other
kinds of files get no `used by`.

**Text answer.** One line per file; a file that matches by path alone has line 1 and no names. The shape, with made-up counts:

```text
shared (2)
- src/shared/contracts/files.ts:46 · startFileContract, POST /files, files:write, +9 · used by 3 (src/shared/contracts/index.ts, src/web/features/files/queries.ts, +1)
… 31 more in shared: --all
```

Limits: 6 files per group, 4 names (each cut at 80 characters) and 2 users per file, 6144 bytes for the whole answer. Above the bytes the last line of the
group with the most lines goes (on a tie the later group) until it fits; the count line counts it. A group without lines left keeps its
header and count line. `--all` lifts every limit.
The count line names `--alle` when the call came through `facts.mjs`. Words repeated in a message are cut at 80 characters.

**Without a word:** the areas. An app area is the name of a folder in `src/web/features` or of a file or folder in
`src/shared/contracts`, `src/api/{routes,domain,jobs,integrations}`; a core area is a folder in `src/core/{api,web}`. Tests,
`index` and `kit` are no area. The size is the number of listed files with a folder of that exact name, or a base name
that is it or starts with it and a `-`; app areas count files outside `src/core`, core areas only inside. Two lines,
`App areas (n): accounts 14, files 9, …` and `Core areas (n): …`, by name, plus a usage line. Same 6144 bytes: above it the
smallest areas go, from both lines together, on a tie the last by name, with `… 40 smaller areas: --all` as the line after the two.

**`--json`:** `{ "where": { words, step, read, parsed, groups } }`, or `{ "where": { read, parsed, areas } }` without a word. `read` and `parsed`
are numbers of files. The limits per group and file apply unless `--all`; the byte limit is for text only.

**In `facts.mjs`:** `where` is a first word like the section names. It comes after the
toolchain check, refuses an unknown option like the standalone script (usage line, exit 2), is not in `ORDER` and is no section, so the output without a section stays as it is.

**Instructions, verbatim.** (Of the two starter agents the pointer now stands in their section `## In this repository`, in other words: spec shared-agents.) Each is one clause; the edits stay this small because PR #1669 changes the same files.

- `AGENTS.md`, bullet "Start with task-relevant facts", after "for git, gh and CI": `` ; `where <word>` for where something is in the code `` (inside the parentheses)
- `starter/AGENTS.md`, first paragraph, after "build order `docs/golden-path.md`": `` ; find code with `node scripts/kit/code-map.mjs <word>` (reviewer: Grep) ``
- `starter/.claude/agents/developer.md`, step 1, after "existing code to copy": `` (find it with `node scripts/kit/code-map.mjs <word>`) ``
- `starter/.claude/agents/architect.md`, end of step 1: `` Find the code the task touches with `node scripts/kit/code-map.mjs <word>`. ``

## Acceptance criteria

"The map" is the standalone script in a temporary git repo, unless the criterion says otherwise.

- **code-map/AC-1** — Given a repo with a committed, an uncommitted new, an ignored and a deleted but still tracked file that all match a word, when the map is asked twice with a rename in between, then each answer has exactly the files that exist and are not ignored at that moment, and `git status --porcelain --ignored` is the same before and after a call. Test: `test/scripts/code-map.test.ts`
- **code-map/AC-2** — Given names in camelCase, kebab-case, SCREAMING_SNAKE_CASE and as folder, when the word is typed in another case, as plural or as singular (`companies`/`company`, `boxes`/`box`, `ids`/`id`, `caches`/`cache`, `address`/`addresses`, `status`/`statuses`, `menu`/`menus`), then every one is found; `count` does not find `accounts` by name. Test: `test/scripts/code-map.test.ts`
- **code-map/AC-3** — Given a file with every export form of the names table, a contract, a permission table, app and core error codes, a snapshot with the `standard_conforming_strings` line, a quoted table name and a `CREATE TABLE` inside a function body, and a document, then every name is found with its own line; an export in a comment or string, a name that is not exported and the table in the function body are not reported as a name. Test: `test/scripts/code-map.test.ts`
- **code-map/AC-4** — Given two words, as two arguments, as one argument with a space and as one with a hyphen, then only files that match both are shown; when none does, files that match one, below the line of step 2, and that line is not there in the first case. Test: `test/scripts/code-map.test.ts`
- **code-map/AC-5** — Given no matching path or name, also when a text holds the word, then stdout is empty, stderr is the one line `No path or name matches "<words>"; search the text with Grep, or leave out the word for the areas` and the exit code is 1; with `--json` stdout is the object with empty `groups` and the exit code is 1 too. Test: `test/scripts/code-map.test.ts`
- **code-map/AC-6** — Given matches in all eight groups, then the groups come in the order above, and inside a group a file that has a name with exactly the words comes first, then a file with the word as base name, which comes before one with it in the base name, then folder, then name only; a declaring file before a barrel with more users; with equal places more users first, then path. Test: `test/scripts/code-map.test.ts`
- **code-map/AC-7** — Given a file that is imported by a relative path, a `#shared/` path, `import type`, a re-export and a dynamic import, and named in a comment, then `used by` counts the five importers, not the comment, and lists files that are no test first. Test: `test/scripts/code-map.test.ts`
- **code-map/AC-8** — Given a generated codebase of 300 areas and at least 3000 files, when a word that matches in every area is asked, then the text is at most 6144 bytes, no group has more than 6 files, and shown plus left out equals the total per group; the same bound holds with paths of 200 characters, also for a group without lines left; `--all` shows every file and no count line. Test: `test/scripts/code-map.test.ts`
- **code-map/AC-9** — Given that codebase, when a word that occurs in 10 files is asked, then `parsed` in `--json` is at most 10 while `read` is every readable file. Test: `test/scripts/code-map.test.ts`
- **code-map/AC-10** — Given that codebase, when no word is given, then all 300 app areas (names of at most 14 characters, sizes of at most two digits) are there with the right size in at most 6144 bytes, apart from the core areas, without `index`, `kit` or tests as area and with `parsed` 0; with names of 60 characters the bound holds and the count line gives the number left out. Test: `test/scripts/code-map.test.ts`
- **code-map/AC-11** — Given a copy of the script and `postgres-tokens.mjs` in a directory without `node_modules`, when a word is asked, then stderr is `✗ typescript is missing: run scripts/bootstrap.sh`, without a stack trace, and the exit code is 1; without a word the areas appear. Test: `test/scripts/code-map.test.ts`
- **code-map/AC-12** — Given a tracked file that cannot be read as text (a directory in its place, so that it also holds for root), a tracked symlink to a file outside the repo and a snapshot that `lexPostgres` cannot read, then the other files are answered as usual, the symlink is not followed, the first two count at most by path, and stderr names the snapshot with the line where reading stopped. Test: `test/scripts/code-map.test.ts`
- **code-map/AC-13** — Given this repo, then every export that the TypeScript program sees in a file under `src/` (except `*.gen.ts`, and names that arrive through `export *`, which count in their own file) is a name of that file, and every contract in `src/shared/contracts/index.ts` is found by method, path and permission. Test: `test/scripts/code-map-repo.test.ts`
- **code-map/AC-14** — Given this repo, then `facts.mjs where files --json` equals the output of the standalone script; `where phase` and `where path` search for that word; `where` alone gives the areas; `--alle` and `--all` give the same; `facts.mjs` without a section has no part `where`, and `facts.mjs specs where` ends with exit 2 as an unknown section. Test: `test/scripts/code-map-repo.test.ts`
- **code-map/AC-15** — Given the four instruction files, then each names the command once, `AGENTS.md` is at most 9216 bytes and 100 lines (`scripts/kit/reading-budget.mjs:25`), and `factsCalls` (`scripts/kit/reading-path-facts.mjs:51`) gives the same sections for `AGENTS.md` as before: `gates specs fase`. Test: `test/scripts/code-map-repo.test.ts`
- **code-map/AC-16** — Given `.kit/starter.json`, then `files` holds `scripts/kit/code-map.mjs` and `test/scripts/code-map.test.ts`, and not `test/scripts/code-map-repo.test.ts`; the existing manifest test proves that the first two reach no factory code. Test: `test/scripts/code-map-repo.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Not in a git repo | `✗ not a git repository` on stderr | exit 1 |
| Unknown option, also through `facts.mjs where` | usage line on stderr | exit 2 |
| Broken toolchain in the template | the existing message of `facts.mjs` | exit 1 |
| A word without a letter or digit (`"--"`, `"/"`) | as nothing found (AC-5) | exit 1 |
| `"file upload"` as one argument | two words | exit 0 |
| A word in nearly every file (`id`) | nearly every file is parsed, about 1.3 s on 1677 files; the answer stays within its limits | exit 0 |
| File list above 1 MB (the default buffer of `execFileSync`) | the call sets a larger buffer, no error | exit 0 |
| Path with `secret`, unreadable in the sandbox (`starter/.claude/settings.json`) | counts by path only (AC-12) | exit 0 |
| Route file used only by `routeTree.gen.ts` | `used by 0` | exit 0 |

## Also affects

- `.kit/starter.json`: two entries in `files`; `classes` already covers them (`scripts/**`, `test/scripts/**`).
- The header comment of `scripts/kit/facts.mjs` and the paragraph at `docs/operations/measurements.md`: one line on `where`.
- A fragment in `docs/template-changelog.d/` (`soort: toegevoegd`).
- Checks: `pnpm lint`, `pnpm typecheck`, `pnpm ratchet` (budget, docs), `test/scripts/starter-manifest.test.ts`. No migration, permission,
  policy or `test/security/resources.ts`. No skill gets other `allowed-tools`, and the role gate refuses nothing new.

## Out of scope

Graphify (tried and not adopted, `docs/plans/backlog/graphify-run.md`), embeddings or semantic search, synonyms and translation (a component names its other words in its own `@purpose` line, [component-search](component-search.md)), a call graph or users per name, a cache or index
file, a hook that forces use, and running the command as reviewer in an app.

## Test plan

- The developer stubs the exported functions first and then writes `test/scripts/code-map.test.ts` (fixtures in a temporary git repo,
  the large codebase generated once per file) and `test/scripts/code-map-repo.test.ts` (factory only). No test asserts milliseconds.
- In the PR: the time and the bytes of `where files`, `where id` and the overview on this repo, and the byte growth of `AGENTS.md`.
- In the PR: the twelve searches of `docs/plans/backlog/graphify-run.md` on the map, next to the graphify numbers.
- The effect (searches before the first edit) is counted from the retros of real PRs, ticket 73, not here.

## Open questions

- **OV-1** — How long may the default answer be? Recommendation: 6 files per group and 6144 bytes (about 1500 tokens), less than two
  ordinary Grep answers; the numbers are constants, so ticket 28 can change them on evidence. This is
  the upper bound; the average over the twelve searches must stay below the 4.4 KB
  of `graphify query` as it comes.
