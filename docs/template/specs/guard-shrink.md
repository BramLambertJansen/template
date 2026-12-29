---
status: approved
namespace: guard-shrink
---

# A guard PR shows what shrank

## Goal

The owner sees in the PR itself, without reading code, whether it weakens a protection: per touched floor file the number of
assertions and table rows before and after with every drop marked, and three opening lines that say what changes, what
proves it and how to undo it (ticket 48; the known limits of spec `floor-list`).

## Roles and who sees what

n/a — no app users. The script counts, the `reviewer` judges, the main session copies the counts into the PR, the owner
reads the PR and lands it (`pnpm pr:merge` refuses every floor file, agent-samenvoegen/AC-14). Nothing here blocks a PR
because of a drop (owner, 24 December 2026).

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no routes.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/lost-titles.mjs` — an own module for one signal line with rows; the caller passes the function that reads
- `scripts/kit/signals.mjs` — reading calls through the TypeScript AST, and the place of the line in the list
- `scripts/kit/check-policies.mjs` — which pgTAP statements are no assertion (`plan`, `finish`, `skip`, `todo`, `diag`)
- `test/scripts/signals.test.ts` — a real temporary git repo and the package that `scripts/kit/review-package.mjs` writes, no mock of git

## Reuse and UX

n/a for UI. Reused: `VLOER_EIGEN` (`scripts/kit/floor.mjs:102`), `lexPostgres`
(`scripts/kit/postgres-tokens.mjs`), the answer check (`rails/hooks/lib/signal-answers.mjs:105`), unchanged.

New module `scripts/kit/guard-shrink.mjs`: `guardFilesLine(paths, read)` returns a `SignalLine`. `paths` are the changed
paths, `read(side, file)` gives the text at `base` or `head`, or `null` when the file is not there. It imports `typescript`,
`floor.mjs` and `postgres-tokens.mjs`, never `signals.mjs` (no import cycle). `countsOf(text, file)` returns
`{ assertions, rows }`, or `null` when unreadable, and is exported for AC-12.

`SignalsRange` in `signals.mjs` gets an optional `base` (default `from`); `review-package.mjs` passes the merge-base with
`refs/remotes/origin/main` there, or `null` when git gives none (AC-19).
The paths come from `git diff --name-only --no-renames -z <base>..<head>`. The reader for this line first asks
`git ls-tree` whether the file exists, so a failing `git show` stops the script and never reads as an empty file.

The last sentence of the intro line under `## Signals` becomes `"guard files touched" and "refused then retried" cover the whole branch.`
(signals/AC-1, signal-answers/AC-1), so it is true at value `0` too.

Example of the output:

```text
- guard files touched: 3, 2 with a drop
  - db/tests/security.sql: assertions 15 → 14, table rows 13 → 13, DROP
  - scripts/kit/floor.mjs: no test file, read the change; table rows 41 → 40, DROP
  - test/hooks/role-gate-path-corpus.ts: assertions 0 → 0, table rows 580 → 584
```

## Acceptance criteria

Definitions:

- **Base** is the merge-base of HEAD with `origin/main`, whatever `--basis` or `--sinds` says; **head** is HEAD.
- **Floor files**: the files named in `.kit/floor.json` at the base and at the head, the entries of `VLOER_EIGEN` at the base, and
  the `VLOER_EIGEN` of the running script. From the list every string `file` in the arrays under `outcomes` counts, whatever the
  names of the outcomes; an entry without one makes the list unreadable (AC-5): `floorFiles` refuses a list whose outcomes differ from the running script. A missing list or `floor.mjs` adds nothing.
- **Assertion**, in a `.ts` or `.tsx` file: a call of one of these forms, and no other: `expect(…)`, `expect.soft(…)`, `expect.poll(…)`,
  `expect<Name>(…)` and `assert<Name>(…)` with a capital after the prefix (`expectAbsent`, `expectNegativeTable`), `assert(…)`, and
  `assert.<name>(…)` except `assert.fail(…)`. The matcher call on the result does not count again. A matcher helper such as
  `expect.arrayContaining(…)` does not count: it would let a weaker matcher make up for a removed assertion.
- **Assertion**, in a `.sql` file: a statement that starts with `select <name>(` with an unqualified name other than `plan`,
  `no_plan`, `finish`, `skip`, `todo`, `todo_start`, `todo_end` and `diag`.
- **Table row**, in a script or `.json` file: an element of an array literal that is not itself directly an element of another
  array literal (that one is a cell list); a spread is one element. And a property of an object literal that is the value of a
  module-level variable: `test/security/resources.ts` holds its tables that way. `as`, `satisfies` and parentheses are looked through.
  A `.json` file is parsed as JSON (`ts.ScriptKind.JSON`), so only its arrays count; `scriptKind` in `signals.mjs` would read it as TypeScript.
- **Table row**, in a `.sql` file: a parenthesised group in the list after the word `values`.
- Text in a comment, string, template or dollar quote never counts.

The criteria:

- **guard-shrink/AC-1** — Under `## Signals`, right after `test titles lost`, is always the line `- guard files touched: <value>`.
  The value is `0` when the branch changes no floor file, otherwise `<n>, <d> with a drop`, with `<n>` the number of floor files among the
  changed paths and `<d>` the number of rows with `DROP` (AC-9, AC-10 and AC-11), also when `<d>` is 0. Test: `test/scripts/guard-shrink.test.ts`
- **guard-shrink/AC-2** — With `--sinds <sha>` the line and its rows are the same as in the full package of that head: a drop
  committed before `<sha>` stays visible. Test: `test/scripts/guard-shrink.test.ts`
- **guard-shrink/AC-3** — A branch that takes a test file off `.kit/floor.json` and removes assertions from it still gives the
  row of that file with `DROP`. Test: `test/scripts/guard-shrink.test.ts`
- **guard-shrink/AC-4** — A branch that takes `test/security/resources.ts` out of `VLOER_EIGEN` in `scripts/kit/floor.mjs` and removes an
  entry from it still gives its row with `DROP`: the entries at the base are the string literals in the array of that
  declaration in the base text, looking through `Object.freeze(…)`, the real form that the fixture copies (`scripts/kit/floor.mjs:102`). Test: `test/scripts/guard-shrink.test.ts`
- **guard-shrink/AC-5** — When a list cannot be read at a side, the value is `floor list unreadable at <side>, <n>, <d> with a drop`, with `<side>` `the base`,
  `HEAD` or `the base and HEAD`, and the counts over the files that are known. A list that was already broken and a branch without a known
  floor file give exactly `floor list unreadable at the base and HEAD, 0, 0 with a drop`. Unreadable is: `.kit/floor.json` is no JSON or
  lacks the form under "Floor files", and at the base also: `scripts/kit/floor.mjs` exists without an array `VLOER_EIGEN` (`Object.freeze(…)` is looked through), or that
  array has an element that is no string literal. The other entries of a damaged list still count as known. Test: `test/scripts/guard-shrink.test.ts`
- **guard-shrink/AC-6** — `countsOf` counts assertions in a script by the definition: a fixture with each counted form, and with
  `expect.arrayContaining(…)`, `expect.not.objectContaining(…)`, `expect.any(…)`, `expect.assertions(1)`, `expect.hasAssertions()`,
  `expect.extend(…)`, `expect.fail()`, `assert.fail()`, `expected(…)` and `expect(` in a comment, a string and a template, gives the hand-counted number
  of the counted forms alone. Test: `test/scripts/guard-shrink.test.ts`
- **guard-shrink/AC-7** — `countsOf` counts table rows in a script by the definition: a fixture with a flat list, a list of cell
  lists, a list inside an object in a list, a spread, `as const`, a module-level object and an object inside a function (not counted) gives the hand-counted number. Test: `test/scripts/guard-shrink.test.ts`
- **guard-shrink/AC-8** — `countsOf` counts a `.sql` file by the definitions: a fixture with `select is(…)`, `select plan(2)`, `select skip(…)`, a
  commented-out assertion, an assertion inside a dollar quote and an `insert … values` with two groups gives 1 assertion and 2 rows. Test: `test/scripts/guard-shrink.test.ts`
- **guard-shrink/AC-9** — Below the line is one row per touched floor file: `  - <path>: assertions <a> → <b>, table rows <c> → <d>`. For a
  path ending in `.mjs` or `.json` it is `  - <path>: no test file, read the change; table rows <c> → <d>`. The row ends in `, DROP`
  when `<b>` is lower than `<a>` or `<d>` lower than `<c>`, also when the other number rises. A file missing at the base counts 0 there. Test: `test/scripts/guard-shrink.test.ts`
- **guard-shrink/AC-10** — A floor file that is gone at the head ends in `, DROP (file gone)`, also when all its numbers were 0. A
  rename gives that row for the old path; the new path has its own row only when it is a floor file. Test: `test/scripts/guard-shrink.test.ts`
- **guard-shrink/AC-11** — A `.sql` file that `lexPostgres` cannot read, or a `.json` file that is no JSON, gives `  - <path>: unreadable at <side>, DROP`, with
  `<side>` as in AC-5. One that is unreadable at the base and gone at the head gives `  - <path>: unreadable at the base, DROP (file gone)`. Test: `test/scripts/guard-shrink.test.ts`
- **guard-shrink/AC-12** — On the real repo: every `.ts`, `.tsx` and `.sql` file named in `.kit/floor.json` has at least 1
  assertion; every file in `db/tests/` has as many as its own `select plan(<n>)`; `test/hooks/role-gate-path-corpus.ts` has at least `PADCORPUS.length`
  rows (the imported list); and `test/security/resources.ts` without its line `'GET /me': …` has exactly one row less. Test: `test/scripts/guard-shrink.test.ts`
- **guard-shrink/AC-13** — With `--basis <ref>` the line and its rows are the same as without it: the base is always the merge-base with
  `origin/main`, as in `## Route` (`scripts/kit/route.mjs:275`). Test: `test/scripts/guard-shrink.test.ts`
- **guard-shrink/AC-14** — Every row is shown, without a cap. Rows with `DROP` come first, then the others; both groups are in byte order of the path. Test: `test/scripts/guard-shrink.test.ts`
- **guard-shrink/AC-15** — For a package in which a floor file is touched with equal numbers, `answerCheck` names `guard files touched` as unanswered until the
  text answers it; so the SubagentStop gate makes the reviewer judge it. Test: `test/scripts/guard-shrink.test.ts`
- **guard-shrink/AC-16** — `.github/pull_request_template.md` starts, on line 1, with the three lines of "Texts", then the comment,
  then `## In plain words`. The comment under `## Signals` says that `guard files touched` is copied with all its rows. Test: `test/rails/guard-shrink-docs.test.ts`
- **guard-shrink/AC-17** — Given a body from the template with the three lines filled in, `Route: ultra: a reason`, a line
  `Floor-drop: secrets test/a.test.ts -- a reason`, an answer under `## Signals` and a brief with one criterion under `## Spec`, when the parsers read it, then `routeLine` gives
  `{ route: 'ultra', reason: 'a reason' }`, `declaredDrops` that one drop, `signalsSection` holds the answer and `briefItems` gives that one criterion. The same body with an
  attribution line above the three lines gives the same four values. Test: `test/rails/guard-shrink-docs.test.ts`
- **guard-shrink/AC-18** — `docs/operations/review-checklists.md`, `.claude/skills/opleveren/SKILL.md` (withdrawn) and
  `docs/operations/agent-walkthrough.md` hold the texts of "Texts", line breaks aside. Changed by deliver/AC-9: the rules for the skill stand in `.claude/skills/deliver/pull-request.md`, in shorter words. Test: `test/rails/guard-shrink-docs.test.ts`
- **guard-shrink/AC-19** — Without `origin/main` the package is still made (minimum-route/AC-11 with `--basis`), and the value is
  `unknown (no merge-base with origin/main)`, without rows. That value is non-zero. Test: `test/scripts/guard-shrink.test.ts`
- **guard-shrink/AC-20** — A branch that adds an outcome to `FLOOR_OUTCOMES` and to `.kit/floor.json` still reads the list at the base: a file named
  only there has its row, and the value does not say `unreadable`. Test: `test/scripts/guard-shrink.test.ts`

### Texts

PR template, the first lines of the file:

```text
Protection: <which protection changes, in plain words; name every drop>
Proof: <the test that proves it: file and title>
Undo: <how to undo it>

<!-- Only when this PR touches a floor file (`guard files touched` in the review package is not 0): these three lines come first. Otherwise delete them. -->
```

PR template, added to the comment under `## Signals`:

```text
Copy `guard files touched` with all its rows from the last review package.
```

`docs/operations/review-checklists.md`, "Way of working", a bullet of its own after the `## Signals` bullet:

```text
- `guard files touched`: equal numbers prove nothing, judge if an assertion got weaker. Check the PR's three opening lines.
```

The file may hold 4600 bytes and has 4597. Room comes from three cuts: the bullet ``- Workings, gaps: `facts.mjs hoofdstuk 13`.``
(step 1 of `reviewer.md` names that command), `; on lite a changed test or spec without its reason` (the same step has it) and
`Each line slipped through before; numbers are lessons.`, which becomes `Numbers are lessons.` `reviewer.md` stays as it is: its step 7
already asks for an answer per non-zero line.

`.claude/skills/opleveren/SKILL.md` (withdrawn), "CI loop until green" step 1 (now step 4 of `.claude/skills/deliver/pull-request.md`, in shorter words), before the sentence on `## In plain words`:

```text
When `guard files touched` in the review package is not `0`, the PR description opens with the lines `Protection:`, `Proof:` and `Undo:` of the PR template, before `## In plain words`; only attribution lines may stand above them. Write them in the body file before the review. Copy that signal line with all its rows under `## Signals`, and again from the new package after a later commit that touches a floor file. A row or test that a feature needs in a floor file goes along with that feature; a drop or a changed guard gets its own PR. Guideline: at most three such PRs a week (agreements, no check).
```

In that file `The PR description opens with` becomes `Next, or first when those lines are not there, comes`, and step 4 gets, after "on full also the brief":
`, and the three opening lines when the PR has them`.

`docs/operations/agent-walkthrough.md`, in the paragraph on the review package, after the sentence on `friction.mjs`:

```text
"guard files touched" (`scripts/kit/guard-shrink.mjs`, spec `guard-shrink`) also covers the whole branch, from the merge-base with `origin/main`: per touched floor file the assertions and table rows before and after, with DROP at a drop. A drop does not block. Equal numbers prove nothing: the reviewer still judges whether an assertion got weaker.
```

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| An assertion gets weaker, a row changes, or one goes and another comes | equal numbers, no mark: the reviewer judges | n/a |
| An exception list grows (`db/tests/security.sql`) | a rise, although it is weaker: the reviewer judges | n/a |
| An assertion inside a helper, called less often | not counted per call; `test titles lost` shows a lost test | n/a |
| A row in a tagged-template `test.each`, a JSON fixture or a module that is no floor file (`test/hooks/shell-comment-rows.ts`) | not counted; `test/hooks/dropped-rows.ts` guards the attack corpora against the base | n/a |
| A cell goes from a row, or a field from an entry | not counted | n/a |
| A floor file is taken off the list and not changed itself | no row of its own; `.kit/floor.json` has one with `DROP`, and `pnpm check:floor` asks for a `Floor-drop:` line | n/a |
| `select todo_start(…)` or `todo(…)` before assertions in a pgTAP file | they may fail from then on while the count stays, no mark: the reviewer judges | n/a |
| A refactor of a guard script drops an array element | `DROP`, although nothing got weaker: the first opening line explains it | n/a |
| `expect calls removed` and this line differ | right: that one counts only `expect`, over the range of the package | n/a |
| A branch changes the counting script itself | its own version counts; `scripts/**` is an owner path | n/a |
| A PR without a floor change | the author deletes the three lines and their comment; no check asks for them | n/a |

## Also affects

- `scripts/kit/signals.mjs` (the line, `base`, the head comment, "eleven" becomes "twelve") and `scripts/kit/review-package.mjs` (passes `base`, head comment).
- Specs, changed with this one: `signals` (AC-1, AC-12, out of scope), `signal-answers` (AC-1, the intro line) and `floor-list` (two edge rows).
- `docs/how-it-works.md` (the Floor row), the checkboxes of ticket 48, and a new changelog fragment `docs/template-changelog.d/claude-project-thread-d6nkez.md`.
- `pnpm check:budget`: a new kit script is growth, so the PR body needs a `Factory-growth:` line.
- Not affected: `.kit/starter.json` lists none of these files or skills, so nothing ships to the starter and no new file needs a class;
  `rails/hooks/**` and `pnpm pr:merge` read the new line as any other. `gebouwd-zonder-nummer/AC-14` stays true: it names the first headings.
- The build edits `.claude/skills/**`, where the sandbox can refuse a write: the main session does it with Edit. No `allowed-tools` changes.

Existing tests that change (R-TEST-02, reason: this spec):

- `test/scripts/signals.test.ts`, signals/AC-1: `LABELS`, the exact zero block with the intro line, and "eleven" in two titles; `guard files touched` comes after `test titles lost`.
- `test/hooks/signal-answers.test.ts`, the constant `INTRO`: signal-answers/AC-2 asks for the intro line as it is. It stays green either way, as does the older line in
  `test/scripts/pr-merge-signals.test.ts` (signal-answers/AC-9), which gets the same text.
- `test/rails/spec-and-build.test.ts`, gebouwd-zonder-nummer/AC-14: the first non-empty line is no longer the heading, so `eerste` becomes the first line that starts with `## `. The title and the assertion on the two headings stay.

## Out of scope

- Blocking on a drop, or a script that checks the three lines, the own PR for a changed guard or the number per week (owner, 24 December 2026).
- Metrics, a new dependency, and a check that the PR body holds the rows: the reviewer and the owner see it when they are missing.
- Judging whether an assertion got weaker.

## Test plan

The tester writes `test/scripts/guard-shrink.test.ts`, `test/rails/guard-shrink-docs.test.ts` and the changes above first, after the
developer has stubbed `guardFilesLine` and `countsOf` with their final signatures.

Measured on 24 December 2026 at `7fb5e2f1` with these definitions: 133 floor files, 3442 assertions and 10708 rows. No test
file counts 0 assertions (the lowest is 1). The ten files with 0 are the six floor scripts, `.kit/floor.json`, the two
attack corpora (153 and 580 rows) and `test/security/resources.ts` (35 rows). `db/tests/invariants.sql` counts 83 and
`db/tests/security.sql` 15, equal to their plans. In the last 200 commits on `main` 38 touched a floor file, 6 with a drop, at
most 14 files at once. A row for all 133 is about 15 kB, well under the 65,536 characters of a PR body, so no cap is needed.

## Open questions

- **OV-1 ✅ decided** — A drop does not block; the two agreements are text only (owner, 24 December 2026).
- **OV-2 ✅ decided** — An addition that a feature needs in a floor file, such as a new resource in `test/security/app/resources.ts`, goes
  along with that feature, with the three lines; changing an existing protection gets its own PR (owner, 24 December 2026).
