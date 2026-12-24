---
status: approved
namespace: push-gate-by-path
---

# Pre-push: the by-path tests that CI turns red

## Goal

A push stops locally on the three causes behind 11 of the 12 red CI rounds of the last 50 PRs, because the scoped
`test:unit` of `gate:push` also runs the few tests that read a changed file by its path (ticket 76, ADR 0118). In 3 of those
11 rounds a runner check was red too, so CI would still have been red there.

| Counted cause (PRs #1637 to #1691) | Red rounds | Rule below |
|---|---|---|
| a file that a fixture of the English conversion guards (lesson #1577) | 6 | 2 and 3 |
| a new file without a class in `.kit/starter.json` (lesson #1659) | 4 | 1 |
| a new kit component without an example | 1 | 4 and 5 |
| the database snapshot | 1 | none: needs a runner, stays with CI |

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| main session, developer | pushes; the hook runs `gate:push` and names the red test | skip the hook |
| CI | runs the whole `gate:fast`; stays the evidence | rely on a green pre-push |
| owner | lands the PR (`scripts/**`) | — |

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no route.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/gate-push.mjs` — `plan()` and `commando()` stay pure functions with the git call outside them.
- `test/scripts/gate-push.test.ts` — the table of paths per rule.
- `test/scripts/push-drift.test.ts` — a real temporary git repository from a test.
- `scripts/kit/early-tests.mjs` — Vitest's `related` with changed files.

## Reuse and UX

- Reused: `vergelijkingsbasis()`, the fallback to the whole `gate:fast`, the existing tests. No new command, no dependency.
- Text, verbatim, on an unreadable fixture: `gate:push: whole gate:fast (<fixture path> is unreadable)`.
- States, focus order and keyboard: n/a, no UI.

### How it works (binding)

**Changed files.** One `git diff -z --name-status --no-renames <base> HEAD` gives every changed path with its status. A rename is
a deleted and an added path. Prettier and ESLint keep getting only the paths that still exist. The list of files that steer every
check and the limit of 500 look at every changed path, deleted ones too: deleting a lint rule steers as much as changing it.

**Command.** In a scoped run `test:unit` is
`pnpm exec vitest related --run --project unit --project web --passWithNoTests <changed paths, deleted ones too> <by-path tests>`.
A path that starts with `-` gets `./` in front, so Vitest never reads a file name as an option (its parser takes paths behind
`--` out of the list). A test file passed to `related` runs itself. The base is no longer an argument.

**By-path tests**, each only when the test file exists. The lists are read from the fixtures at push time and never copied
into the script, so a fixture or class that another PR changes needs no edit here.

1. A path is added: `test/scripts/starter-classes.test.ts`.
2. For each existing `test/scripts/english-strings-<letter>.test.ts`: that one test, when `strings/<letter>.json` names a
   changed path in `files`, `kept[].file`, `deferred[].file` or `removed[].file`, or when a changed path is a fixture of that
   letter: `strings/<letter>.json` or `strings/<letter>-*` (today `v-doctor.json`, `z-form-en.yml`, `z-form-nl.yml`).
3. `test/docs/rulebook-english.test.ts` and every `test/docs/english-docs-*.test.ts`, when a changed path
   - has a verbatim file `rulebook/verbatim/<path with / as __>.json`,
   - is under `rulebook/` or `docs/` of the fixtures, or
   - is `docs/roadmap-archief.md` or `CHANGELOG.md`, the two guarded docs without a verbatim file
     (`test/docs/english-docs-history.test.ts:21`, `test/docs/english-docs-changelog.test.ts:21`).
4. `src/web/features/design-system/toolbox.test.tsx`, when a changed path is under `src/core/web/ui/` or `src/web/ui/` and is no
   test. A new component that nothing imports yet is invisible to the import graph.

The fixture paths in 2 and 3 are relative to `test/scripts/fixtures/english-conversion/`.

5. **No stale component list.** `catalogusIndex` (`scripts/kit/catalogus-index.ts`) fills `src/web/ui/component-metadata.ts`
   from other files, while Vitest's module cache keys on that module's own text. The plugin gets a `configureVitest` hook
   that calls `defineCacheKeyGenerator` and returns `false` for that one module. Vite itself ignores the hook, so the app
   build stays as it is.

**Modules.** The rules are in the new `scripts/kit/push-by-path.mjs`, the rest stays in `scripts/kit/gate-push.mjs`:

```ts
// push-by-path.mjs. `tests` is sorted and without duplicates; `fout` is the whole reason, `<fixture path> is unreadable`.
byPathTests(root: string, diff: { changed: readonly string[]; added: readonly string[] }):
  { tests: string[]; fout: null } | { tests: null; fout: string }
// gate-push.mjs
type Diff = { changed: string[]; existing: string[]; added: string[] }; // changed = every path, existing = without deleted
type Plan = { volledig: true; reden: string } | { volledig: false; format: string[]; lint: string[]; related: string[] };
diffUitGit(uitvoer: string): Diff // replaces namenUitDiff; the output of git diff -z --name-status --no-renames
plan(diff: Diff, byPath: ReturnType<typeof byPathTests>): Plan // related = changed, then the by-path tests, each once
planVoor(root: string, basis: string): Plan | null // git diff in root, byPathTests, plan; null when git fails
commando(script: string, files: { format; lint; related }): { command: string; args: string[] } | null
```

`draaiPoort` prints `gate:push: whole gate:fast (<reden>)`, as today. A steering file or the limit wins over an unreadable fixture.

## Acceptance criteria

- **push-gate-by-path/AC-1** — Given a diff that adds a path, when the by-path tests are chosen, then `test/scripts/starter-classes.test.ts` is one of them; with only changed or deleted paths it is not. Test: `test/scripts/push-by-path.test.ts`
- **push-gate-by-path/AC-2** — Given a changed path that a strings fixture names in `files`, `kept`, `deferred` or `removed` (one case per list), then the test of that letter is chosen, and no strings part whose fixture does not name it. Test: `test/scripts/push-by-path.test.ts`
- **push-gate-by-path/AC-3** — Given a changed `strings/<letter>.json`, `strings/v-doctor.json` or `strings/z-form-en.yml`, then the test of that letter (`v`, `z`) is chosen. Test: `test/scripts/push-by-path.test.ts`
- **push-gate-by-path/AC-4** — Given a real git repository in which the branch deletes a file that a strings fixture lists, then `planVoor` chooses the test of that letter, while the format and lint lists do not hold the old path; for a rename (a second case) the new path also counts as added, so the test of AC-1 is chosen too. Test: `test/scripts/gate-push.test.ts`
- **push-gate-by-path/AC-5** — Given a changed or deleted path that has a verbatim file, then `rulebook-english.test.ts` and all existing `english-docs-*.test.ts` files are chosen. Test: `test/scripts/push-by-path.test.ts`
- **push-gate-by-path/AC-6** — Given a changed file under the fixture folders `rulebook/` or `docs/`, a changed `docs/roadmap-archief.md` or a changed `CHANGELOG.md` (one case each), then the same set as in AC-5 is chosen. Test: `test/scripts/push-by-path.test.ts`
- **push-gate-by-path/AC-7** — Given a new, nowhere imported component file under `src/core/web/ui/` or `src/web/ui/` (one case each), then the toolbox test is chosen; a changed `*.test.tsx` there does not choose it. Test: `test/scripts/push-by-path.test.ts`
- **push-gate-by-path/AC-8** — Given a repository without the test files of rules 1 to 4, when paths change that match every rule, then the list is empty and there is no fallback. Test: `test/scripts/push-by-path.test.ts`
- **push-gate-by-path/AC-9** — Given a changed file that no rule matches, then the `test:unit` command is `vitest related` with exactly the changed paths and no by-path test. Test: `test/scripts/gate-push.test.ts`
- **push-gate-by-path/AC-10** — Given no changed file, when the `test:unit` arguments run in the real Vitest, then no test runs and the exit code is 0. Test: `test/scripts/gate-push.test.ts`
- **push-gate-by-path/AC-11** — Given an existing strings part test whose fixture is missing or is no valid JSON, when any file changed, then `planVoor` gives the whole `gate:fast` with the reason `<fixture path> is unreadable`. Test: `test/scripts/gate-push.test.ts`
- **push-gate-by-path/AC-12** — Given a strings fixture that is valid JSON but has no `files` list of strings, or an entry in `kept`, `deferred` or `removed` without a `file` text, then the result is the same as in AC-11; an absent `kept`, `deferred` or `removed` is valid. Test: `test/scripts/push-by-path.test.ts`
- **push-gate-by-path/AC-13** — Given a change to `scripts/kit/push-by-path.mjs`, then the plan is the whole `gate:fast`. Test: `test/scripts/gate-push.test.ts`
- **push-gate-by-path/AC-14** — Given the old state of lesson #1659, a clone of this repository with a new `e2e/files-extra.spec.ts` (example) that has no class, when the chosen `test:unit` arguments run, then Vitest is red with `"classes" gives no class: e2e/files-extra.spec.ts`. Test: `test/scripts/gate-push.test.ts`
- **push-gate-by-path/AC-15** — Given the old state of lesson #1577, a clone of this repository with one changed string that a strings fixture keeps as `parsed-dutch`, when the chosen `test:unit` arguments run, then Vitest is red with `kept parsed-dutch entry gone`. Test: `test/scripts/gate-push.test.ts`
- **push-gate-by-path/AC-16** — Given the plugin `catalogusIndex`, when Vitest calls its `configureVitest` hook, then the registered generator returns `false` for `src/web/ui/component-metadata.ts`, also with a query behind the id, and `undefined` for another module. Test: `test/scripts/catalogus-index.test.ts`
- **push-gate-by-path/AC-17** — Given a Vitest run with the plugin that filled its module cache, when a component is added and the same run starts again with that cache, then the second run sees the new component. Test: `test/scripts/catalogus-index.test.ts`
- **push-gate-by-path/AC-18** — Given the fixtures of this repository, when any path changes, then `byPathTests` reads them all without `fout`, so no push falls back on a real fixture. Test: `test/scripts/push-by-path.test.ts`
- **push-gate-by-path/AC-19** — Given a deleted file that steers every check, such as one under `rails/eslint/`, then the plan is the whole `gate:fast`; deleted paths also count for the limit of 500 (a second case). Test: `test/scripts/gate-push.test.ts`
- **push-gate-by-path/AC-20** — Given a by-path test that is itself changed and is chosen by more than one path, then the command holds it once. Test: `test/scripts/gate-push.test.ts`
- **push-gate-by-path/AC-21** — Given a changed file whose name starts with `-`, such as `--testNamePattern=x`, then the `test:unit` command holds it as `./--testNamePattern=x`. Test: `test/scripts/gate-push.test.ts`
- **push-gate-by-path/AC-22** — Given a base that git cannot read, then `planVoor` gives `null`, so the whole `gate:fast` runs. Test: `test/scripts/gate-push.test.ts`
- **push-gate-by-path/AC-23** — Given a steering file or more than 500 changed paths (one case each) and an unreadable fixture, then the reason names the steering file or the number, not the fixture. Test: `test/scripts/gate-push.test.ts`

AC-14 and AC-15 hold only in the template: elsewhere (`inTemplate` false) they check nothing and are not skipped, like the
strings parts. They run Vitest directly in a `git clone --shared` with
linked packages, an own module cache (`VITEST_FS_MODULE_CACHE_PATH`) and a test timeout of 180 s (about 20 s together when nothing else runs); the clone needs the full history,
because a strings part reads its base commit.

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A path matches several rules, or a by-path test is itself changed | every test once in the command (AC-20) | n/a |
| A strings fixture is deleted but its test stays | AC-11: whole `gate:fast` | n/a |
| A strings fixture and its test are both deleted | nothing chosen for that letter (AC-8) | n/a |
| A sweep over many files touches many strings parts | all those parts run, which can take over a minute (named in the PR for the owner) | n/a |
| `git diff` fails, no base, more than 500 files, a file that steers every check | whole `gate:fast`, as today | n/a |
| Uncommitted changes when `gate:push` is started by hand | they no longer choose tests: `--changed` counted them, the diff to `HEAD` does not, just as for format and lint | n/a |
| `vite.config.ts` or a nested `package.json` changes | the whole unit suite, as today: Vitest's `forceRerunTriggers` also hold for `related` | n/a |

## Also affects

Searched: `gate-push`, `gate:push`, `vitest --changed`, `catalogusIndex`.

- `test/scripts/gate-push.test.ts`: the tests "against the base" (`--changed`), "nothing changed" and "a source and a doc change"
  expect the old command and plan and change with this spec; the test of `namenUitDiff` becomes one of `diffUitGit`.
- `test/scripts/early-tests.test.ts` uses `gate-push.test.ts` as its example: new imports there can change what it expects.
- `docs/framework.md` R-CI-04: "tests that read a file by path and cross-file lint errors show up only in CI (ADR 0118)"
  becomes "a few by-path tests that often turned CI red run too; other tests that read a file by path and cross-file lint
  errors show up only in CI (ADR 0118)".
- `docs/operations/agent-doorloop.md` ("Pre-push starts `pnpm gate:push`"), `docs/operations/testuitvoering.md` ("In CI: the suite in
  shards") and the header comment of `gate-push.mjs`: name the by-path tests; the header no longer names `--changed`.
- `docs/template-changelog.d/claude-project-thread-nwse42.md` (new), or the next free suffix; `claude-gate-push.md` stays as it is.
- `.kit/starter.json`: no change expected. `catalogus-index.ts` is already in it; `gate-push.mjs` is not, so `push-by-path.mjs`
  is not either. Tickets 74 and 85 may land first: take `main` as it is, the rules read the lists at push time.
- `.kit/parser-keywords.json` holds a pattern of the steering list by its text: add the new module as its own pattern.
- Ticket 76 (checkboxes and status) and its row in the README of the tickets; ticket 25 gets a line: rules 2 and 3 go when the
  conversion tests go.
- Checks: `pnpm typecheck`, `pnpm lint`, `pnpm ratchet`. No migration, policy, permission or `test/security/resources.ts`.

## Out of scope

- Browser and database checks, and the database snapshot: they need the runner.
- Every other test that reads a file by path, such as `english-comments-*` or `starter-manifest`: not counted as a cause. A new
  one comes in only with a count of red rounds (ADR 0118).
- Deleting a file that a class pattern in `.kit/starter.json` names, and the other inputs of the strings tests
  (`.kit/parser-dutch-words.json`, the parser keywords, the `comments/` fixtures): not counted.
- A change to `.kit/starter.json` alone, and type-aware lint errors in an unchanged importer.
- `pr:preflight`, `lefthook.yml` and the pre-push of the starter.

## Test plan

- The tester writes the tests first, against stubs of `byPathTests` and the hook with the final signatures.
- Before and after in the PR: the time of the old and the new `gate-push.mjs` on the same commits, each with a filled module cache: a
  change that no rule matches, a new file, a file of a strings part, a doc with a verbatim file, and a new component. The build
  branch itself cannot be measured: it changes `gate-push.mjs` and so runs the whole `gate:fast`.
- In the PR: the count of the 12 red rounds, and #1654 red locally with a filled module cache.
- That both lessons were green with the old command (`--changed`) goes in the PR as evidence. After the measurement the times in
  the consequences of ADR 0118 are set to what was measured.
- `pnpm build` is green, so the hook does not reach the app build.
- CI: the whole `gate:fast` and `check:new-resource` (the app shape after `pnpm app:init`).

## Open questions

None. The owner decided on 23 December 2026: all three checks, a longer push when such a file changes, browser and database
checks stay with CI.
