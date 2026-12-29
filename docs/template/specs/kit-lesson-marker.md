---
status: approved
namespace: kit-lesson-marker
---

# A workaround for the kit carries a marker

Ticket 61 of the plan `framework-refactor`, piece 2 (D27, D30). Decision: [ADR 0127](../adr/0127-stricter-learning-loop.md) point 5; no new ADR. Piece 1, how an app files a lesson, is [app-lessons](app-lessons.md).
Ultra: a check that every app must pass. The tester writes the tests of the ACs marked **risk** first; the owner lands the PR.

Revised 2026-12-29 (trial build, ticket 42): a run that stops on one file names that file (AC-20 to AC-24, "The file it could not read").

Words: **kit**, **starter**, **app** and **birth card** as in [app-lessons](app-lessons.md). The **class file** is `.kit/classes.json`: whose each file of the release is (`kit`, `seed`, `merged`, `generated`). A **marker** is `kit-lesson: #<nr>` or `kit-lesson: to-file`. An **attempt** is a text that is meant as a marker, right or wrong.

## Goal

A workaround in app code for a problem of the kit carries a marker in one fixed form, so that a later kit update can list which workarounds may go.

## Roles and who sees what

| Who | What |
|---|---|
| Main session and developer in an app | place the marker, put the number in it once the lesson is filed, and take it away with the workaround |
| Anyone with a PR in an app | sees in the check `lint` each place with a wrong marker and the right form |
| Owner of the kit | lands this PR |

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route or permission; the lines and exit codes are under Edge cases.

## Integration

n/a — no network: the check never asks GitHub whether a lesson exists or is open.

## Copy the shape of

- `scripts/kit/conflictmarkers.mjs` — tracked files from git, read from the worktree, binary by a NUL in the first 8,000 bytes, a pure function per text
- `scripts/kit/app-lesson.mjs` — a kit script that ships, with `gitBytes()` and `objectIn()` of `scripts/kit/kit-card.mjs` and one `main()` that turns every failure into one line
- `scripts/kit/kit-names.mjs` — `shown()` around every name from the PR, in a line `<path>:<line>: …`
- `test/scripts/app-lesson-starter.test.ts` — the proof on an assembled starter, with `assembleApp()` and `runInApp()`

## Reuse and UX

Command line and CI, no screen. Reuses `gitBytes()`, `objectIn()`, `shown()` and `CLASSES_FILE` of `scripts/kit/kit-card.mjs`; no dependency.

### Where it runs

One new file, `scripts/kit/lesson-marker.mjs`, class `kit`. The script `lint` in `starter/package.json` becomes:

```text
node scripts/kit/lesson-marker.mjs && node --max-old-space-size=4096 node_modules/eslint/bin/eslint.js . --max-warnings 0
```

- `lint` is a required check and the pre-push hook runs `pnpm lint`, so the marker is judged in both without a new check name, workflow step or hook. The ruleset stays as it is.
- `lint` is a tied script already ([check-kit-shared](check-kit-shared.md), AC-40), so `check:kit` keeps the new command in place. The number of tied scripts does not change.
- The marker goes first: it is quick, and extra words (`pnpm lint --fix`) still reach ESLint, the last command (tried). When it is red, ESLint does not run in that round.
- The pre-commit hook starts ESLint itself on the staged files and does not judge the marker.

### What is read

Every file that git tracks in the repository of the script, as it stands in the worktree, in every language. The list is `git ls-files --stage -z`, for the modes. A path that stands there more than once, during a merge, is read once; the script sees to that, because `--deduplicate` does nothing beside `--stage` (tried).
Git starts with the `PATH` of `cleanEnvironment()` in `scripts/kit/app-lesson.mjs`: only absolute folders outside `node_modules`. `gitBytes()` takes no environment but reads `process.env`, so the script sets `PATH` before its first call, in a few lines of its own. Not read:

- a file with class `kit` or `generated` in the class file. Those explain the marker, or are made again. A file without a class is the app's; `seed` and `merged` are read;
- Markdown (`.md`, in any case): it is prose, and the marker belongs in code;
- a binary file;
- a submodule (mode 160000 in the index) and a symbolic link (mode 120000 in the index, or a link in the worktree). Neither is followed. Only the path itself is judged: a folder above it that someone replaced by a link in the worktree is read through; git shows that change, and a checkout in CI cannot have it.

A file is judged and read through one descriptor. One that is gone from the worktree is passed over. A folder, or anything else that is no regular file, in the place of a tracked file ends the run as could not finish, and so does one that cannot be opened or read.

There is no list of exceptions.

### The file it could not read

In a sandbox a tracked file such as `.env.example` can be hidden: it is there, but as a device or without the right to read it. The run then stops, as before, and now says on which file. It stays red: a file that was not read proves nothing.

The pre-push hook of the starter runs `pnpm lint` (`starter/lefthook.yml:22`), so where the push itself runs in such a sandbox it stays blocked as well, also when CI could read the file. By the settings of the starter `git push origin HEAD` runs outside the sandbox (`excludedCommands`) and `pnpm lint` inside it, so there the agent's own push should still work (read in the settings, not tried). The line therefore sends the reader to the user for `pnpm lint` only, not to CI, and says that the hook is never skipped. It does not ask the user to push: a push of the agent goes through the guard, one from the user's terminal skips it. An agent does not leave its sandbox by itself. The name stands last, so that a name that reads like a sentence is not taken for advice.

- One place, where a tracked file is opened, judged and read, knows the path. It covers the files of the app and the class file. A failure there is thrown again as an error of the script's own that holds only the tracked path; what the system or git said is dropped.
- `main()` prints the line with the name for that error only, with the path through `shown()`. Every other failure keeps the old line: git, a name that is not UTF-8, a class file that is missing, not tracked or has the wrong content.
- A tracked file that is gone or a link stays passed over (AC-17, AC-8).
- The class file is read first, then the other files in the order of git. The run stops at the first one that cannot be read. Wrong markers found before it are not printed.
- A file that is not read ("What is read": class `kit` or `generated`, Markdown) does not stop the run, whatever stands in its place.
- No list of files that may be hidden, and no setting to pass one over: that would be a way to keep a marker out of sight.

### The form

Right is exactly `kit-lesson: #<nr>` or `kit-lesson: to-file`: small letters, one space, and `<nr>` of 1 to 10 digits without a leading zero. Behind it comes the end of the line, white space, `*/`, `-->`, `"`, `'`, `` ` `` or `)`. So a reason may follow after a space. One marker per line; two lessons take two lines.

An **attempt** is a word, a separator and a value, in any case of letters. The word stands on its own: no letter, digit, `_` or `.` directly before it, and no `-` or `--` that hangs on a letter, digit or `_`. A comment mark directly before it (`//`, `#`, `--`, `/*`) is fine. "Spaces" is any number of ASCII spaces, also none.

| Word | Separator | Value |
|---|---|---|
| strict: `kit-lesson` | spaces, `:` | anything, also nothing |
| strict: `kit-lesson` | one or more spaces; or spaces, one `=`, spaces; or nothing when the value starts with `#` | `<digit>`, `#<digit>`, `to-file`, `to file`, `to_file`, `tofile`, `http:`, `https:`, `<owner>/<repo>#<digit>` |
| loose: `kit lesson`, `kit_lesson`, `kitlesson`, and each of the four with `lessons` | spaces, one `:` or `=`, spaces | `#<digit>`, `to-file`, `to_file`, `tofile`, `http:`, `https:`, `<owner>/<repo>#<digit>` |

A spelling of `to-file` counts only when no letter, digit, `_` or `-` follows. Every attempt that is not right is refused, and so is a second attempt on a line, also a right one.

| Refused | Passes as ordinary text |
|---|---|
| `Kit-Lesson: #12`, `kit-lesson: TO-FILE` | `report it as a kit lesson.`, `see kit lesson #12` |
| `kit-lesson:#12`, `kit-lesson:  #12`, `kit-lesson : #12`, `kit-lesson:` | `the kit-lesson marker` |
| `kit-lesson #12`, `kit-lesson#12`, `kit-lesson=#12`, `kit-lesson = #12`, `kit-lesson 12`, `kit-lesson=12` | `scripts/kit/kit-lesson.mjs` (example), `/kit-lesson/12`, `kit-lesson-12`, `kit-lesson2.png` |
| `kit-lesson to-file`, `kit-lesson to file`, `kit-lesson: to file`, `kit-lesson: to-files` | `a kit lesson: to file it, run` |
| `kit-lesson: 12`, `kit-lesson: #0`, `kit-lesson: #012`, `kit-lesson: #12345678901` | `const kitLesson: string`, `kitLesson: 5`, `a kit lesson: 3 parts` |
| `kit-lesson: https://github.com/o/r/issues/12`, `kit-lesson https://github.com/o/r/issues/12`, `kit-lesson: o/r#12`, `kit-lesson o/r#12` | `.kit-lesson:hover {`, `<div class="kit-lesson">` |
| `kit-lesson: #12a`, `kit-lesson: #12,` | `my-kit-lesson: #12`, `toolkit lesson: #12` |
| `kit lesson: #12`, `kit lesson = #12`, `kit_lesson: to-file`, `kit lesson: to_file`, `kitlesson:#3`, `kit-lessons: #3`, `kit lesson: https://github.com/o/r/issues/12`, `kit lesson: o/r#12` | `"kit-lesson": "#12"` |
| `--kit-lesson: 12px`, `#kit-lesson:hover {` | |

**Accepted false alarms**: the last row, a CSS property or id with that name, and a YAML key `kit-lesson:`. The app picks another name.

**Knowingly not seen**, to keep ordinary text green: a workaround without a marker (owner); an attempt in Markdown; the loose word without `:` or `=`, or with `to file` or a bare number behind it; the loose word with its value in quotes; a tab between the word and what follows, also before a `:`; the word as a JSON key; another hyphen or colon than the ASCII one; a second number behind a right marker (`kit-lesson: #12 and #13` counts as 12); and whether lesson `<nr>` exists.

**Where it stands in a shared file**, given what `check:kit` lets an app change ([check-kit-shared](check-kit-shared.md)):

- `pnpm-workspace.yaml` and `osv-scanner.toml`: a comment line above the own entry.
- `package.json`: JSON has no comments and a new key is refused, so as an entry of the free key `keywords`: `"kit-lesson: #12"`. That is not beside the workaround; the update still finds it.
- `.github/ruleset.json` (example): no place. An own entry is only a check name and an id. The marker goes in the workflow of the app that gives that check.

### The reader for the update

`markersIn(text)` in the same file is pure and exported, for the list that ticket 59 piece 3 makes. It gives every attempt in the order of the text:

| Field | Value |
|---|---|
| `line` | from 1; a line ends at LF, CRLF or CR |
| `lesson` | the number, `'to-file'`, or `null` when the form is wrong |
| `problem` | `null`, `'form'`, or `'second'` for a right one that is not the first attempt on its line |

### The texts of the app (binding)

`starter/AGENTS.md`, "Hard rules", which every session and agent of an app loads, gets this directly under the rule on `src/core` (not `starter/.claude/repo.md`: that file is at its limit of 2,048 bytes, shared-skills/AC-5). The form in full is in the line that `lint` prints. To stay within the 10,900 bytes of the loaded files (app-extensions/AC-4), `starter/CLAUDE.kit.md` points to `starter/AGENTS.md` for the text that GitHub does not enforce the owner boundary; no rule goes:

```text
- A workaround for a problem of the kit carries the comment `kit-lesson: #<nr>` above it, or `kit-lesson: to-file` while unfiled, and leaves with it (`package.json`: in `keywords`).
```

`starter/.claude/skills/deliver/lessons.md`, at the end of point 6, behind "In doubt `yes`: tell the owner.":

```text
Filed: `kit-lesson: to-file` in code becomes `kit-lesson: #<nr>`.
```

That makes 619 words (counted; 611 now), so its limit of 620 stays.

### The template itself

It gets no check. A fault of the kit is repaired in the kit, so there is no workaround to mark; it has no class file at its root; and its own source, tests and specs must hold wrong forms. Its script `lint` stays as it is.

## Acceptance criteria

The reader (`markersIn()`); the lines are typed in the test from the tables above, not made from the pattern:

- **kit-lesson-marker/AC-1** (risk) — Given each right form behind `//`, `/*`, `#`, `--`, `<!--`, `{/*`, `(` and in a JSON text, with and without a space after the comment mark, and with each allowed text behind it, then one marker with its line and lesson and no problem. Test: `test/scripts/lesson-marker.test.ts`
- **kit-lesson-marker/AC-2** (risk) — Given each text of the column "Refused", then one attempt with `lesson` `null` and problem `form`; also with a line end between the colon and the number. Test: `test/scripts/lesson-marker.test.ts`
- **kit-lesson-marker/AC-3** (risk) — Given each text of the column "Passes as ordinary text", then no attempt. Test: `test/scripts/lesson-marker.test.ts`
- **kit-lesson-marker/AC-4** (risk) — Given two right markers on one line, then the second has problem `second` and keeps its lesson; given a wrong one behind a right one, then that has problem `form`. Test: `test/scripts/lesson-marker.test.ts`
- **kit-lesson-marker/AC-5** — Given LF, CRLF, CR, a byte order mark and no line end at the end of the file, then the line numbers are those of an editor. Test: `test/scripts/lesson-marker.test.ts`
- **kit-lesson-marker/AC-6** (risk) — Given one line of 1 MB with the word and only spaces behind it, and one with the word repeated, then the reader is done within a second each. Test: `test/scripts/lesson-marker.test.ts`

The command, on a real git repository with a class file:

- **kit-lesson-marker/AC-7** (risk) — Given a wrong marker in a tracked `.ts`, `.tsx`, `.css`, `.sql`, `.yml`, `.json`, `.sh` and `.html` file and in one without an ending, with class `seed`, with class `merged` and without a class, then the form line for each place in the order of the paths, exit 1; given two on a line, then also the second line. Test: `test/scripts/lesson-marker-command.test.ts`
- **kit-lesson-marker/AC-8** (risk) — Given the same wrong marker only in a file of class `kit`, one of class `generated`, `.md` and `.MD`, a binary file, a symbolic link to a file outside the repository, a tracked file that is such a link only in the worktree, a submodule and an untracked file, then the green line, exit 0. Test: `test/scripts/lesson-marker-command.test.ts`
- **kit-lesson-marker/AC-9** — Given `kit-lesson: to-file` and `kit-lesson: #12` in files of the app, then the green line counts both, exit 0. Test: `test/scripts/lesson-marker-command.test.ts`
- **kit-lesson-marker/AC-10** — Given a wrong marker that is repaired in the worktree and not staged, then green. Test: `test/scripts/lesson-marker-command.test.ts`
- **kit-lesson-marker/AC-17** — Given a tracked file that is gone from the worktree, then it is passed over and the other files are still judged. Test: `test/scripts/lesson-marker-command.test.ts`
- **kit-lesson-marker/AC-18** (risk) — Given a `git` in `node_modules/.bin` that stands first in `PATH`, then the script starts the one in the next folder. Test: `test/scripts/lesson-marker-command.test.ts`
- **kit-lesson-marker/AC-19** — Given a file with a wrong marker during a merge conflict, then each place comes once. Test: `test/scripts/lesson-marker-command.test.ts`
- **kit-lesson-marker/AC-11** (risk) — Given, in a titled test per cause, no git repository, no `git` on `PATH` (an absolute, empty folder), a class file that is missing, not tracked, no JSON, without an object `classes` or with an unknown class, or a tracked name that is not UTF-8, then the could-not-finish line without a name and nothing else, exit 1. Test: `test/scripts/lesson-marker-command.test.ts`
- **kit-lesson-marker/AC-20** (risk) — Given, in a titled test per cause, a folder or a pipe in the place of a tracked file, or a folder in the place of the class file, then the could-not-finish line with the path of that file and nothing else, exit 1. Test: `test/scripts/lesson-marker-command.test.ts`
- **kit-lesson-marker/AC-21** (risk) — Given a tracked file that is there but cannot be opened (a listening socket in its place, which also fails for root: `ENXIO`, tried), then the same line with its path, and no word of the error of the system (`ENXIO`, `open`, the absolute path of the repository). Test: `test/scripts/lesson-marker-command.test.ts`
- **kit-lesson-marker/AC-22** (risk) — Given each name of AC-12 for a tracked file with a folder in its place, then exactly one line, with the name as in AC-12. Test: `test/scripts/lesson-marker-command.test.ts`
- **kit-lesson-marker/AC-23** — In a titled test per case: given a wrong marker in a file before the one that cannot be read, and a second one that cannot be read behind it, then only the line with the first of the two; given the class file and a file whose path comes before it, both not readable, then only the line with the class file; exit 1. Test: `test/scripts/lesson-marker-command.test.ts`
- **kit-lesson-marker/AC-24** — Given a folder in the place of a tracked file of class `kit` and of a tracked `.md` file, then green, exit 0. Test: `test/scripts/lesson-marker-command.test.ts`
- **kit-lesson-marker/AC-12** (risk) — Given a wrong marker in a file whose name holds a line end and then `::error::x`, `##[error]`, an escape character or U+202E, or has 300 characters, then every line of the output starts with `lesson-marker: `, none holds `##[` or a character outside space to `~` except the `…` of a name that was cut, and none repeats text of the refused line. Test: `test/scripts/lesson-marker-command.test.ts`

The real starter and its texts:

- **kit-lesson-marker/AC-13** (risk) — Given the assembled starter as a fresh git repository, then the command is green; with one wrong marker added to `src/shared/app.ts`, then red with exactly that place. Test: `test/scripts/lesson-marker-starter.test.ts`
- **kit-lesson-marker/AC-14** (risk) — Given the assembled starter with the line `// kit-lesson:#12` added at the end of every text file but `.kit/classes.json`, which must stay JSON (the script still starts then, also with a `package.json` that is no JSON: tried), then the places are exactly the files that `plan()` gives class `seed` or `merged`, without `.md`, and `.kit/owned.json`, which has no class. Test: `test/scripts/lesson-marker-starter.test.ts`
- **kit-lesson-marker/AC-15** — Given the assembled starter, then `lint` is exactly the command under "Where it runs", and the script has class `kit` and imports only `node:` modules and `kit-card.mjs`. Test: `test/scripts/lesson-marker-starter.test.ts`
- **kit-lesson-marker/AC-16** — Given `AGENTS.md` and `lessons.md` of the starter, then each holds its text of "The texts of the app" at its place. Test: `test/rails/app-lesson-texts.test.ts`

## Edge cases

Every line starts with `lesson-marker: `. Green goes to stdout, red to stderr. `<path>` goes through `shown()`; no line repeats the text that was refused.

| Situation | Line after `lesson-marker: ` | Exit |
|---|---|---|
| All right, also with no marker at all | `<m> markers in <n> files, each in its form.` | 0 |
| Wrong form | `<path>:<line>: not a marker in its fixed form. Write "kit-lesson: #<nr>" with the number of the lesson in the kit, or "kit-lesson: to-file" while there is none: small letters, one space, and a space or the end of the line behind it.` | 1 |
| A second one on a line | `<path>:<line>: a second marker on one line. Give each lesson a line of its own.` | 1 |
| Git fails, a tracked name is not UTF-8, or the class file is missing, not tracked or has the wrong content | `the check could not finish, so nothing is proven: git, .kit/classes.json or a tracked file cannot be read. Run it in the checkout of the app; .kit/classes.json must be as it is on main.` | 1 |
| A tracked file that the check reads, also the class file, is there but cannot be opened or read, or is no regular file | `the check could not finish, so nothing is proven: a tracked file is there but cannot be read here as a regular file. When a sandbox hides it, ask the user to run "pnpm lint" outside that sandbox; when something else took its place, restore it. Never skip the hook. File: <path>` | 1 |

`<n>` counts the files that were read. An app folder without git, such as a trial that was just assembled, gives the last line until `git init` and `git add`. So does a checkout that belongs to another user, such as a mount in a container: git refuses it, and `gitBytes()` does not read the `safe.directory` of the user.

## Also affects

**Code.** New: `scripts/kit/lesson-marker.mjs`. Changed: `starter/package.json` (`lint`), `.kit/starter.json` (`files`; the class follows from `scripts/**`), `starter/AGENTS.md`, `starter/CLAUDE.kit.md`, `starter/.claude/skills/deliver/lessons.md`.
Not touched: `starter/github/ruleset.json`, `starter/github/workflows/ci.yml`, `starter/lefthook.yml`, `starter/hooks/guard.mjs` (it knows `pnpm lint` by name), the template's `package.json`, `.claude/gates.json`.

**Existing tests that change, with this spec as the reason** (searched: `eslint/bin/eslint.js`, `max-old-space-size`, `'lint'`, `lessons.md`, `repo.md` in `test/`).

- `test/scripts/starter-started-scripts.test.ts`, `starter-hollow-scripts/AC-6`: the row `lint` gets the new command.
- `test/rails/app-lesson-texts.test.ts`: gets AC-16; its present assertions stay.

For the revision of 2026-12-29 (searched: `could not finish, so nothing is proven`, `expectUnfinished` in `test/`), in `test/scripts/lesson-marker-command.test.ts`, by the main session: the case "a folder in the place of a tracked file" and the case "a FIFO ends the run as could not finish" expect the line with the name and move from AC-11 to AC-20. All other cases of AC-11 stay as they are.

These stay and must stay green: `check-kit-shared/AC-40` and `AC-43` (`lint` is tied already and still starts only `node`), `test/rails/lint-heap.test.ts` (the template's own `lint`), `app-lessons/AC-32` to `AC-35` and `deliver/AC-11` (620 words).

**Docs in the same PR.**

- `docs/template/specs/app-lessons.md`: line 9 and the first line of "Out of scope" point to this spec for piece 2.
- `docs/plans/backlog/framework-refactor-tickets/61-app-lesson-route.md`: piece 1 is on `main` (PR #1829); piece 2 names this spec; the box of the marker.
- `docs/plans/backlog/framework-refactor-tickets/59-kit-update.md`, piece 3: the list reads the markers with `markersIn()`.
- `docs/plans/backlog/app-updates.md` §11: `kit-lesson: to-file` beside the number, that `lint` refuses another form, and this spec.
- `docs/how-it-works.md`, the row **Lesson**: a workaround in an app carries the marker.
- A fragment in `docs/template-changelog.d/`.

**Checks touched:** `pnpm ratchet` (with check-docs), `check:budget`, `check:language`, the starter tests. Not touched: `check:migrations`, `check:secdef`, `test:db`, `test/security/app/resources.ts`, permissions.

## Out of scope

- The list of workarounds that may go, and of lessons that were never sent (ticket 59 piece 3).
- Finding a workaround without a marker; asking GitHub about a lesson; changing a marker automatically.
- A marker in Markdown, such as an addition to a kit skill.
- The template's own code.

## Test plan

1. The developer first puts `lesson-marker.mjs` there with its final signatures, so that the tests fail on what they assert. The tester writes the **risk** ACs before the build.
2. While building: `pnpm exec vitest run test/scripts/lesson-marker.test.ts test/scripts/lesson-marker-command.test.ts test/scripts/lesson-marker-starter.test.ts test/scripts/starter-started-scripts.test.ts test/scripts/check-kit-real.test.ts test/rails/app-lesson-texts.test.ts test/rails/deliver-moved-rules.test.ts test/rails/build-screen-skills.test.ts test/rails/app-extensions.test.ts test/rails/outside-text.test.ts test/rails/intake-skill.test.ts test/rails/plan-skill.test.ts test/rails/shared-skills.test.ts`, then `pnpm typecheck`, `pnpm lint`, `pnpm ratchet`.
3. In the PR: the whole `lint` command in an assembled starter with git, once green and once with a wrong marker, with both outputs. Never `pnpm` there: its `node_modules` is a link to that of the repository.

## Open questions

- **OV-1 ✅ decided** — A wrong marker turns the PR of the app red with the place and the right form; a workaround without a marker is not seen; `to-file` is green; the list comes with ticket 59; the owner lands this PR (owner, on the plan card).
- **OV-3 ✅ decided** — The line names the file it could not read (owner, 29 December 2026, on the plan card).
- **OV-2 ✅ decided** — Chosen by the architect, for the owner to accept by landing: the check is part of `lint`; Markdown is not read; a marker has one line of its own per lesson, with only white space or a closing mark behind it.
