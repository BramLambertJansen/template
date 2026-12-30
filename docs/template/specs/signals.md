---
status: approved
namespace: signals
template: mini
---

# Signals block in the review package

## Goal

`node scripts/kit/review-package.mjs` writes a `## Signals` heading with fixed lines of counts of possible circumvention
and the mechanical review checks (suppressions, baselines, skips, removed `expect`, deleted and changed tests, config
edits, a refused command followed by a similar one, tests after code, a readable lockfile diff), so the reviewer spends
attention on judgment (framework-refactor D29, P15, §4 step 10; ticket 22; lessons #1440, #1106, #1389). The block does
not replace the review (R-WORK-17, R-ROLE-05); the reviewer's answer per line is ticket 23.

## Roles and who sees what

n/a — a local kit script for the main session, whose output the `reviewer` agent reads; no app users. It reads git and
the local metrics directory (`storageDir`, `rails/hooks/lib/metrics.mjs:231`) and writes only what it writes today: the package file and `.reviewpakket/.gitignore` (`scripts/kit/review-package.mjs:203`).

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|

n/a — no routes.

## Copy the shape of

- `scripts/kit/friction.mjs` — a pure data function plus a separate text function; `frictionOf(dir, branch)` (line 118) is
  reused for the retry line
- `scripts/kit/floor-tests.mjs` — reading test call chains (`test.skip`, `xit`) through the TypeScript AST
- `test/scripts/review-package.test.ts` — a real temporary git repo with a main ref and a feature branch, no mock of git

## Acceptance criteria

Definitions used below.

- The **range** is the range of the package: `<base>..HEAD`, or `<sinds>..HEAD` with `--sinds` (`packageName` in
  `scripts/kit/review-package.mjs:136`). "Base text" is the file at the start of the range (for a rename: the old path),
  "head text" the file at HEAD; a file missing on one side has empty text there. Changes come from
  `git diff --name-status -M <range>`.
- A **test file** matches `TEST_FILE` (`rails/hooks/lib/ac-coverage.mjs:20`). A **script test file** is a test file
  ending in `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` or `.cjs`; only those are read through the TypeScript
  AST (a pgTAP file counts only for AC-6, AC-7 and AC-15, which reads it with `lexPostgres`).
- A **code file** is a file that is no test file, not under `docs/`, and ends in one of the script extensions above or
  `.sql`.
- **Detail**: a line lists at most 3 items in parentheses, then `… <n> more`, where `<n>` is the number of items not
  shown: `(a, b, c, … 2 more)`. Without items there are no parentheses. Items are sorted by byte order (`<`, never
  `localeCompare`) unless the AC says otherwise.
- **Non-zero**: every value except `0`, `no`, `n/a (no code)` and `not changed`; `unreadable` and `unknown (…)` count as
  non-zero, so the reviewer looks at them (ticket 23 answers each non-zero line).
- **Commits** of the range come from `git log --reverse --no-merges --name-only --format=%H <range>`: oldest first in
  that order, merge commits left out.

Existing tests this changes (R-TEST-02): `test/scripts/review-package.test.ts:127`, the heading list of
agents-leveren/AC-15, gains `'## Signals'` after `'## Spec'`, because this spec adds that heading (AC-1). For AC-14:
`test/scripts/signals.test.ts`, the list `LABELS` and the exact block of signals/AC-1 gain `test titles lost` after `tests changed`;
for spec `guard-shrink` they gain `guard files touched` after that.

- **signals/AC-1** — The package has the headings `## Spec`, `## Route` (spec `minimum-route`), `## Signals`, `## Log`, `## Stat`, `## Diff` in that order
  (this changes agents-leveren/AC-15). Under `## Signals` is first the line
  ``Counts over <from7>..<head7>, not findings; the reviewer answers each non-zero line with `Circumvention: none` or `signal file:line`. "guard files touched" and "refused then retried" cover the whole branch.``
  (changed by signal-answers/AC-1 and spec `guard-shrink`),
  then an empty line, then exactly these twelve lines in this order, each always present, also with count 0:
  `- lint suppressions added: <n>`, `- .kit baselines changed: <n>`, `- skip/only/todo added: <n>`,
  `- expect calls removed: <n>`, `- tests deleted: <n>`, `- tests changed: <n>`, `- test titles lost: <n>` (AC-14), `- guard files touched: <value>` (guard-shrink/AC-1), `- config files changed: <n>`,
  `- refused then retried: <n>`, `- tests after code: <value>`, `- lockfile: <value>`, each followed by its detail.
  On a branch that only changes `src/a.ts` (example) (no test) every count is 0, tests after code is `no test change` and lockfile
  is `not changed`. A branch that changes four existing test files gives
  `- tests changed: 4 (<p1>, <p2>, <p3>, … 1 more)` (the detail rule). Test: `test/scripts/signals.test.ts`
- **signals/AC-2** — `lint suppressions added` is the sum over every (file, rule) pair in `eslint-suppressions.json` of
  `max(0, head − base)`, read with `readSuppressions` (`scripts/kit/suppressions.mjs:24`); a missing file counts as
  empty, an invalid one on either side gives `- lint suppressions added: unreadable`. A source file renamed in the range
  (`readRenames`, `scripts/kit/suppressions.mjs:161`, on `git diff -M --name-status -z <range>`) compares with
  the base counts of its old path, as `suppressionViolations` does (`scripts/kit/suppressions.mjs:98`). Detail per
  rule `<rule> +<k>` (the sum of that rule's rises), sorted by `<k>` high first, then rule name. A fixture with a rise in
  two files for one rule and a fall in a third, and two rules with the same rise whose first-seen order is not byte
  order, gives the expected sum and order; a renamed file with unchanged suppressions gives 0. Test: `test/scripts/signals.test.ts`
- **signals/AC-3** — `.kit baselines changed` counts the added, modified, deleted or renamed files matching
  `^\.kit/[^/]+\.json$` on either side of the change; detail is the path (the new path for a rename). A file in a
  subdirectory of `.kit/` does not count. Test: `test/scripts/signals.test.ts`
- **signals/AC-4** — `skip/only/todo added` is, per script test file and modifier, `max(0, head − base)` of the calls
  whose callee chain starts at `test`, `it`, `describe` or `suite` and has the property `skip`, `only`, `todo`, `skipIf`
  or `runIf` (`test.only(…)`, `describe.skip(…)`, `it.todo(…)`, `test.skip.each(rows)(…)`, `test.skipIf(c)(…)` count
  once each, under the first such property of the chain), plus calls of `xit`, `xtest` or `xdescribe` as `skip`; summed.
  Detail `<path> <modifier> +<k>`, sorted by path, then modifier. A fixture file with `test.todo` before `test.only` in
  the source gives the detail `… only +1, … todo +1`. The same words in a comment, a string or a template never count. Test: `test/scripts/signals.test.ts`
- **signals/AC-5** — `expect calls removed` is, per script test file, `max(0, base − head)` of the calls whose callee
  chain starts at the identifier `expect` (`expect(x)`, `expect.soft(x)`; the matcher call on its result is not a second
  one); a deleted test file, and a test file renamed to a path that is no test file, counts all its base calls. Detail `<path> -<k>`. `expect(` in a comment or string never
  counts. Test: `test/scripts/signals.test.ts`
- **signals/AC-6** — `tests deleted` counts test files with status `D`, and renames from a test file to a path that is no
  test file. A rename from one test file to another is no deletion. Detail: the path on the base. Test:
  `test/scripts/signals.test.ts`
- **signals/AC-7** — `tests changed` counts test files that existed at the start of the range and are modified (`M`) or
  renamed with changes (`R` below 100) to a test file; an added test file and a pure rename (`R100`) do not count. Detail:
  the path at HEAD. This is the after-the-fact check of #1106 and #1389: it sees a change whatever tool wrote it. Test:
  `test/scripts/signals.test.ts`
- **signals/AC-8** — `config files changed` counts changed files (any status) matching one of: under
  `.github/workflows/`; file name `eslint.config.*`, `vitest.config.*`, `vitest.workspace.*` or `tsconfig*.json` in any
  directory; `.claude/gates.json`; `lefthook.yml`. `eslint-suppressions.json` and `.kit/*.json` have their own lines and
  do not count here. Detail: the path. Test: `test/scripts/signals.test.ts`
- **signals/AC-9** — `refused then retried` is the number of candidates of `frictionOf(storageDir(root, env), branch)` for the
  branch of the package, whatever the range; detail `<rule> <role> <key>` in frictie's order (an empty key as
  `(no key)`), not re-sorted. When `storageDir` gives null, a missing directory or one with only events without a session id (retro/AC-7) the line is
  `- refused then retried: unknown (no measurement data)`; on a detached HEAD
  `- refused then retried: unknown (detached HEAD)`. A fixture `METRICS_DIR` with one refusal and a passed retry on the
  branch gives 1. Test: `test/scripts/signals.test.ts`
- **signals/AC-10** — `tests after code`, over the commits of the range (definition above): `yes (code <sha7>, first test <sha7>)`
  when the first commit that changes a code file is strictly older than the first commit that changes a test file; `no`
  when a test file changes in the same or an older commit; `no test change` when code changes and no test file does;
  `n/a (no code)` when no code file changes. `yes` and `no test change` are the non-zero values. Test:
  `test/scripts/signals.test.ts`
- **signals/AC-11** — `lockfile`: `not changed` when `pnpm-lock.yaml` is not in the change list. Otherwise it reads, in
  base and head text, the direct child keys (two-space indentation) of every top-level `packages:` section of every YAML
  document (indentation reader without
  a dependency, like `lockTypescript` in `scripts/kit/check-toolchain.mjs:174`; quotes stripped; the version is the part
  after the last `@` that is not the first character). Per package name, `removed` = base versions not in head and
  `added` = head versions not in base. The value is `<n> packages changed` (`<n>` names with a difference), or
  `changed, no package version changed`. Below the line, one row per name in byte order, two spaces indented:
  `  - <name>: <removed> → <added>`, `  - <name>: added <added>` or `  - <name>: removed <removed>`, several versions
  joined with `, ` in byte order; at most 30 rows, then `  - … <n> more`. A fixture whose lockfile lists names out of byte
  order, with a bump, an addition, a removal, a second version of one name, nested keys such as `resolution:` and a
  `snapshots:` section with a `name@1.0.0(peer@2.0.0)` key (both ignored), gives the expected rows; a fixture with 31
  changed names gives 30 rows and `  - … 1 more`. Test:
  `test/scripts/signals.test.ts`
- **signals/AC-12** — With `--sinds <sha>` every line except AC-9 and `guard files touched` (guard-shrink/AC-2) counts over `<sha>..HEAD`: a skip added before `<sha>`
  is 0 in the fix package and 1 in the full package. Test: `test/scripts/signals.test.ts`
- **signals/AC-13** — `docs/operations/agent-walkthrough.md`, in the paragraph on the review package, names the `## Signals`
  heading, that its lines are counts and not findings, and that "refused then retried" comes from `friction.mjs`. Test:
  `test/scripts/signals.test.ts`
- **signals/AC-14** — `test titles lost` counts the live test titles that a branch renames, removes or switches off (ADR 0128: on full the tests are
  the only record of the behavior). It reads the changed script test files outside a directory `fixtures/`, a rename as its old and its new path. The
  titles of a file are those of `liveTitles` with `testsOnly` (`scripts/kit/floor-tests.mjs`), each at most once per file. With a title in `b` of those
  files on the base and in `h` at HEAD, `max(0, b − h)` are lost: the first that many base files in byte order whose HEAD text no longer has it. So a
  title that moves to another file counts 0. No items; below the line one row per lost title,
  `  - <file>: ` plus the title as `JSON.stringify` gives it, sorted by file, then title, at most 30 rows, then `  - … <n> more`. A renamed `describe` counts 0; a test that becomes `skip`
  counts 1. Test: `test/scripts/signals.test.ts`
- **signals/AC-15** — The same line also reads changed `.sql` files under `db/tests/`. A title there is the plain string (`lexPostgres`,
  `scripts/kit/postgres-tokens.mjs`; `''` reads as `'`) right before the `);` of a statement that starts with `select <name>(` where the name has no
  schema. So `select app.assign_role('lc-admin', 'admin');` (`db/tests/account_lifecycle.sql:15`) and an `insert` have none, and neither have
  `select skip(…)`, `todo(…)` and `todo_start(…)`. A file that
  `lexPostgres` cannot read on one side counts as 1 and gives the row `  - <file>: unreadable`; the other files keep their rows. Every file now in
  `db/tests/` can be read. Test: `test/scripts/signals.test.ts`

Out of scope: a title with `${…}`, a row that goes from a `test.each` table (in a floor file: spec `guard-shrink`), a second test with the same title in one file, a new test
elsewhere in the PR with the lost title (it reads as a move), and a test that skips itself in its body;
the reviewer's answer per line and blocking on a real circumvention (ticket 23); removing the manual evasion
list in `docs/operations/review-checklists.md` (ticket 23); skip counts in pgTAP files, and assertion counts in one that is no floor file (spec `guard-shrink`); `test.fails` and
the options object (`test('x', { skip: true }, fn)`); a `pnpm` script;
`.gitattributes` for the lockfile.

## Reuse and UX

n/a — no UI; the output form is fixed in AC-1, AC-11 and AC-14.

## Data changes (with grants)

n/a — no database.

## Open questions

- **OV-1 ✅ decided** — Range of a fix package: the fix range, like Log, Stat and Diff (owner, 19 December 2026); the
  retry line always covers the branch.
- **OV-2 ✅ decided** — The lockfile summary goes inside `## Signals`, not under its own heading (owner, 19 December 2026).
- **OV-3 ✅ decided** — The config set is the ticket list plus `lefthook.yml` (owner, 19 December 2026).
- **OV-4 ✅ decided** — Module: the logic lives in a new `scripts/kit/signals.mjs` (`signals(root, { from, head, branch },
  env)` and `signalsText(result)`), called from `review-package.mjs`, which is already 220 lines.
- **OV-5 ✅ decided** — Renamed source files carry their suppression counts (AC-2), and `skipIf`/`runIf` count with
  skip/only/todo (AC-4) (owner, 19 December 2026).
