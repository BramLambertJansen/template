---
status: approved
namespace: kit-script-input
---

# Programs, origin and file names in kit scripts

Ultra: a landing safeguard. The tester writes the tests first, `security-review` runs next to the reviewer, the owner lands the PR. One PR. No ADR: no new provider, dependency or auth model.

## Goal

The landing script and the ruleset script of an app start `gh` and `git` only from the ordinary absolute folders of PATH, the landing script accepts only github.com, and the migration checks print every finding on one safe line.

## Roles and who sees what

| Who | Notices |
|---|---|
| Agent or owner who runs `pnpm pr:merge` in an app | nothing with a usual origin; any other origin is refused before GitHub is asked |
| Owner who runs `starter/scripts/github-ruleset.mjs` | nothing |
| Whoever reads `check:migrations` or `check:secdef` | the same lines; an unusual character in a file name, or a control character in a name from the SQL, is shown as `\u{…}` |

## Data changes (with grants)

n/a — no database change.

## Routes and error codes

n/a — no API route or permission.

## Integration

n/a — no new service or call. The existing `gh` calls keep their arguments.

## Copy the shape of

- `scripts/kit/github-evidence.mjs` — `SAFE_PATH` and `ZONDER_BIN`: which PATH entries count, and leaving PATH out when none is left
- `rails/hooks/lib/authority-context.mjs` — `repositoryName`: the forms of an origin and their characters; here read as text, without a URL parser
- `scripts/kit/kit-names.mjs` — a file name goes through `shown` where the line is made
- `test/scripts/github-evidence-helpers.test.ts` — two `gh` programs on PATH, and a run that shows which one answers
- `test/rails/kit-names-check.test.ts` — fixture repositories and a run of the CLI

## Reuse and UX

- Existing components: `shown` of `scripts/kit/kit-card.mjs`, unchanged, with `oneLine` beside it (below). `check-secdef.mjs` imports both; `kit-card.mjs` imports only `node:` modules, so there is no cycle, and the starter already has it.
- States, focus order and keyboard: n/a, no screen. No new message, except the form in "Text in the migration checks" for a run that stops on an error.

### Programs and origin

Two exported pure functions in `starter/scripts/kit/pr-merge.mjs`. `starter/scripts/github-ruleset.mjs` imports the first. No new module: both files are already owner paths.

- `programEnv(env)` returns a copy of `env`:
  - PATH keeps, in order, only the absolute entries that are not a `node_modules/.bin` folder, judged after `path.normalize` and with or without a slash at the end. When none is left, PATH is absent, never empty.
  - `GH_HOST` is `github.com`. The origin is judged as github.com, so the answers come from there too.
  - Every other variable stays, and `env` itself does not change.
- `originRepository(url)` returns `<owner>/<repo>` for `git@github.com:<owner>/<repo>`, for `https://github.com/<owner>/<repo>` and for `ssh://github.com/<owner>/<repo>`, the last two also with `<user>@` or `<user>:<password>@` before the host, each with or without `.git`. The whole text has to have this form: no port, query, fragment or white space. `<owner>` holds only letters, digits, `_` and `-`; `<repo>` these and `.`, but is not `.` or `..`. Anything else gives `null`.

Every `gh` and `git` call of both scripts gets `programEnv(process.env)`, the merge call too. `main()` of the landing script stops on `null` with the existing text `origin is not a GitHub repository`, without the URL and before any `gh` call. It judges what `git remote get-url` prints, without white space at the ends.

### Text in the migration checks

Every path below `db/migrations` that `check:migrations` or `check:secdef` prints goes through `shown` as a whole (`db/migrations/<name>`); the line number comes after it. Comparing, reading and sorting use the real path.

| File | Lines |
|---|---|
| `scripts/kit/check-migrations.mjs` | changed or deleted (`migratieRegels`); name (`migratieRegels`); order (`volgorde`); order without a readable template ref (`volgorde`); order without a readable birth card, and not as on the card (`cardOrderLines`); form (`migratieVormRegels`) |
| `scripts/kit/migration-safety.mjs` | safety (`migrationSafetyLines`) |
| `scripts/kit/check-secdef.mjs` | functions (`secdefRegels`); views (`viewRegels`) |

The lines of `kit-names.mjs` and the closing line already do this. "Version … occurs more than once" holds only digits.

`oneLine(text)`, a new export of `kit-card.mjs`, is for text that is longer or holds more than a path: it writes each control character and U+2028 and U+2029 as `\u{…}` and `##[` as `#\u{23}[`, and changes nothing else; it does not cut. The part after `<path>:<line>: ` of every line of `secdefRegels` and `viewRegels` that holds text from the SQL goes through it: names, `search_path` values and argument lists from the SQL. The other checks print only fixed text there.

When a check stops on an error, such as a file that cannot be read, its CLI prints to stderr `✗ check:migrations` or `✗ check:secdef`, then `  - <oneLine(message of the error)>`, and exits 1.

## Acceptance criteria

`<strange>` is a name with a line break followed by `::error::x`, and a line break followed by `##[error]y`. "Safe" means: the full expected line is there, with `\u{a}` for each line break and `#\u{23}[` for `##[`.

- **kit-script-input/AC-1** — Given a PATH with `node_modules/.bin` folders (also with a slash or `/.` at the end), empty and relative entries between ordinary absolute ones, then `programEnv` keeps only the ordinary ones in their order, keeps the other variables and does not change its input. Test: `test/starter/script-programs.test.ts`
- **kit-script-input/AC-2** — Given a PATH of which no entry is left, or no PATH, then the result of `programEnv` has no key `PATH`; a named test case for each. Test: `test/starter/script-programs.test.ts`
- **kit-script-input/AC-3** — Given `GH_HOST` with another host, or no `GH_HOST`, then `programEnv` gives `github.com`; a named test case for each. Test: `test/starter/script-programs.test.ts`
- **kit-script-input/AC-4** — Given a repository with a mergeable PR, one `gh` in `node_modules/.bin` first on PATH and another in an ordinary absolute folder, and `GH_HOST` with another host, when the landing script runs, then the ordinary one answers every read, each with `GH_HOST` `github.com`, and the other is never started. Test: `test/starter/script-programs.test.ts`
- **kit-script-input/AC-5** — Given the run of AC-4, then the merge call reaches the ordinary `gh`, once, with the arguments of `mergeArgs` and `GH_HOST` `github.com`. Test: `test/starter/script-programs.test.ts`
- **kit-script-input/AC-6** — Given an empty and a relative PATH entry before the ordinary folder, and a `gh` in the working directory and in that relative folder, when the landing script runs, then only the ordinary `gh` is started, for the reads and the merge call. Test: `test/starter/script-programs.test.ts`
- **kit-script-input/AC-7** — Given a `git` in `node_modules/.bin` first on PATH, when the landing script runs, then it is never started, and origin and HEAD are those of the repository. Test: `test/starter/script-programs.test.ts`
- **kit-script-input/AC-8** — Given both scripts and `ruleset.json` in the folders of an app and the two `gh` programs and `GH_HOST` of AC-4, when the ruleset script runs, then only the ordinary `gh` is started, for the search and for the write, each with `GH_HOST` `github.com`. Test: `test/starter/script-programs.test.ts`
- **kit-script-input/AC-9** — `originRepository` gives `acme/app` for each accepted form, with and without `.git`, and for an `https:` URL with a user name; a name that ends in `git` without a dot stays whole. Test: `test/starter/script-programs.test.ts`
- **kit-script-input/AC-10** — `originRepository` gives `null` for a host that is not exactly `github.com`, another protocol, a local path, an empty text, a path with more or fewer than two parts, a character outside the allowed set, white space, a port, a query, a fragment, a URL that a parser would first have to repair, and `.` or `..` as `<repo>`; a named test case for each. Test: `test/starter/script-programs.test.ts`
- **kit-script-input/AC-11** — Given an origin that `originRepository` refuses, when the landing script runs, then it exits 1 with exactly `origin is not a GitHub repository` and starts no `gh`. Test: `test/starter/script-programs.test.ts`
- **kit-script-input/AC-12** — Given a changed and a deleted migration `<strange>`, then each line is safe; a named test case for each. Test: `test/rails/migration-file-names.test.ts`
- **kit-script-input/AC-13** — Given a migration `<strange>.sql`, then the line about its name is safe. Test: `test/rails/migration-file-names.test.ts`
- **kit-script-input/AC-14** — Given an added, older migration in a folder `db/migrations/<strange>/`, then the order line is safe. Test: `test/rails/migration-file-names.test.ts`
- **kit-script-input/AC-15** — Given AC-14 in an app whose template ref cannot be read, then the line that names the migrations is safe. Test: `test/rails/migration-file-names.test.ts`
- **kit-script-input/AC-16** — Given AC-14 in an app from the starter whose birth card cannot be read, then the line that names the migrations is safe. Test: `test/rails/migration-file-names.test.ts`
- **kit-script-input/AC-17** — Given AC-14 in an app from the starter with a readable card, once without the migration and once with another value for it, then each line is safe; a named test case for each. Test: `test/rails/migration-file-names.test.ts`
- **kit-script-input/AC-18** — Given a migration `<strange>.sql` with SQL after the down marker, then the form line is safe and ends with the right line number. Test: `test/rails/migration-file-names.test.ts`
- **kit-script-input/AC-19** — Given an added migration `<strange>.sql` that breaks a safety rule, then the safety line is safe. Test: `test/rails/migration-file-names.test.ts`
- **kit-script-input/AC-20** — Given a migration `<strange>.sql` with a `security definer` function, then each line of `secdefRegels` is safe; a named test case for a wrong search path, one outside a create function, no owner and another owner. Test: `test/rails/migration-file-names.test.ts`
- **kit-script-input/AC-21** — Given a migration `<strange>.sql` with a view that reads with the rights of its owner, then each line of `viewRegels` is safe; a named test case for an error in the view and for the owner. Test: `test/rails/migration-file-names.test.ts`
- **kit-script-input/AC-22** — Given a migration `<strange>.sql` that is a symlink to nothing, when the CLI of `check:migrations` runs, then it exits 1 and prints the heading and one safe line with the error. Test: `test/rails/migration-file-names.test.ts`
- **kit-script-input/AC-23** — Given the file of AC-22, when the CLI of `check:secdef` runs, then it exits 1 and prints the heading and one safe line with the error. Test: `test/rails/migration-file-names.test.ts`
- **kit-script-input/AC-24** — Given an ordinary name (the fixed form, path of at most 200 characters), then the lines of AC-12 and AC-14 to AC-21 hold the path unchanged. A regression guard: green before the build too. Test: `test/rails/migration-file-names.test.ts`
- **kit-script-input/AC-25** — `oneLine` writes a line break, a carriage return, another control character, U+2028 and U+2029 as `\u{…}` and `##[` as `#\u{23}[`, and gives a text of more than 200 characters with `…` and `é` unchanged. Test: `test/rails/migration-file-names.test.ts`
- **kit-script-input/AC-26** — Given a `security definer` function whose quoted name is `<strange>`, and one whose quoted `search_path` value is `<strange>`, then each line of `secdefRegels` is safe; a named test case for each. Test: `test/rails/migration-file-names.test.ts`
- **kit-script-input/AC-27** — Given a view whose quoted name is `<strange>` and that reads with the rights of its owner, then each line of `viewRegels` is safe. Test: `test/rails/migration-file-names.test.ts`
- **kit-script-input/AC-30** — Given AC-14 in an app whose template holds the same file unchanged, then there is no line about it: the comparison uses the real path. Green before the build too. Test: `test/rails/migration-file-names.test.ts`
- **kit-script-input/AC-28** — Given a migration path of more than 200 characters, then its name line holds the first 200 and `…`, and stays one line. Test: `test/rails/migration-file-names.test.ts`
- **kit-script-input/AC-29** — Given no `gh` in an ordinary folder of PATH and one in `node_modules/.bin`, when the landing script runs, then it exits 1 with the existing refusal and starts no `gh`. Test: `test/starter/script-programs.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| No PATH entry is left | the system default folders are searched, never the working directory. AC-2 tests this on the function only: a real run would start the `gh` of the machine | n/a |
| No `gh` in an ordinary folder | the existing refusal: GitHub cannot be read (AC-29) | n/a |
| Origin in any other form, such as `github.com:<owner>/<repo>` without a user, another user than `git` before `@github.com:`, `http:` or `git:`, the host `www.github.com`, or a URL with a port | refused (AC-10, AC-11); `git remote set-url origin` with an accepted form solves it | n/a |
| `GIT_*` variables in the environment | kept: origin and HEAD are then those of the repository they name, and every condition holds for the PR found there | n/a |
| A programming error in a check | also one line and exit 1, without a stack trace; the check stays red | n/a |
| Path longer than 200 characters | cut, with `…`, as `shown` does everywhere (AC-28) | n/a |

## Also affects

- Template changelog: `docs/template-changelog.d/claude-project-thread-2jylo2.md`, `kind: changed`, with a note under `### When updating` that names the accepted origins and says that every other form is refused. The header comments of both starter scripts say which programs and origins count.
- `.kit/starter.json`: no change. No new file goes to an app, and the changed files are already placed there.
- Checks: `check:migrations`, `check:secdef`, `lint`, `typecheck`, `ratchet`. `pnpm test:db`, `test/security/app/resources.ts` and permission tests: n/a, no table or permission.
- Lint and CodeQL: the origin is matched from start to end, not searched; programs start with an argument list, without a shell; no lint or CodeQL exception.
- Existing tests stay unchanged, among them `test/starter/landing-boundary.test.ts` (it fixes `mergeArgs`), `test/rails/check-migrations.test.ts` and `test/rails/check-secdef.test.ts`.

## Out of scope

- `FLOOR`, `ownerFiles`, `namesOf`, `pathReasons`, `starter/github/CODEOWNERS` and `starter/docs/landing-boundary.md`: another PR changes them.
- The own scripts of the template, the guard hooks, any other check, and a kit release.

## Test plan

- Tester: both new test files, red before the build, except AC-24 and AC-30. The developer first adds `programEnv`, `originRepository` and `oneLine` with their final signatures.
- The runs of AC-4 to AC-8, AC-11 and AC-29 use a temporary repository and `gh` programs that only write down their arguments and `GH_HOST` and give fixed answers. Nothing reaches GitHub.
- While building: `pnpm exec vitest run test/starter test/rails/migration-file-names.test.ts`, then the existing tests of the three checks, `pnpm check:migrations`, `pnpm check:secdef`, `pnpm lint`, `pnpm typecheck` and `pnpm ratchet`.

## Open questions

- **OV-1** — The plan card asks github.com only of the landing script. Does the ruleset script get `GH_HOST` `github.com` too; yes, or only the PATH filter? Built as recommended. Recommendation: yes, one shared environment is simpler, and the ruleset holds the id of GitHub Actions on github.com.
