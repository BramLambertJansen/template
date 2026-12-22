---
status: approved
namespace: floor-list
---

# Floor list

## Goal

`.kit/floor.json` names, per floor outcome, the tests that prove it, and a unit test is red as soon as a listed test
file or test title is gone, so a guard test can no longer vanish with its folder unnoticed (plan
`docs/plans/backlog/framework-refactor.md` §1 goal 3, D1, P3, V4; lesson #1521; ticket 08).

## Roles and who sees what

n/a — a kit file and a unit test for agents and the owner; no app users. `.kit/**` and `scripts/**` are owner paths
(`node scripts/kit/feiten.mjs pad .kit/floor.json`): the owner lands every change to the list.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no routes.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/budget.mjs` with `test/rails/budget.test.ts` — a pure function over a `.kit/*.json` file, a shape test
  on the real file and fixture tests on the function.
- `scripts/kit/check-storage-adapters.mjs` — reads test files through the TypeScript AST (`ts.createSourceFile`,
  `ts.forEachChild`), as R-CODE-01 requires; `scripts/kit/floor-tests.mjs` is a kit script, not loaded by the guard or a hook, so
  it may use the parser (`scripts/kit/floor.mjs` stays on Node built-ins).
- `rails/hooks/lib/testteller.mjs` — the skip vocabulary (`SKIP_OVERAL`, `SKIP_SUITE`, `SKIP_FUNCTIES`) is the
  starting point; deviations: `skipIf`/`runIf` and `only` keep a title present (OV-3), and a runtime `ctx.skip()` or a
  bare `skip(` inside a test body is not read (edge row). `testteller` itself is not reused: it drops string literals,
  so it cannot read titles, and it lives on a hook path.

## Reuse and UX

n/a — no UI. Output is one line per violation in the failing test: `<outcome>: <file>: file missing` or
`<outcome>: <file>: test "<title>" missing`.

## Acceptance criteria

- **floor-list/AC-1** — Given `.kit/floor.json`, then it has only the top-level keys `$comment` (optional string) and
  `outcomes`; `outcomes` has exactly these ten keys, in this order: `authentication`, `authorization`,
  `data-isolation`, `secrets`, `supply-chain`, `negative-security-tests`, `review-of-risk-work`, `required-checks`,
  `agent-boundaries`, `data-access` (last two names and their place: confirmed by landing, OV-5); each holds at least one entry. An
  entry for a `.ts` or `.tsx` file is
  `{ "file": <path>, "titles": [<title>, …] }` with at least one title and no duplicate title; an entry for a
  `.sql` file is `{ "file": <path> }` without titles. A `file` is relative to the repo root, without `..` or a leading
  `/`, ends in `.ts`, `.tsx` or `.sql`, and occurs at most once per outcome. `floorShape(value)` in `scripts/kit/floor.mjs` returns the shape errors (empty when valid) and names a
  missing, extra or misordered outcome, an unknown top-level key, an empty list, a bad path, a file twice in one outcome,
  a duplicate title, a `.ts` entry without titles and a `.sql` entry with titles.
  Test: `test/rails/floor-list.test.ts`
- **floor-list/AC-2** — Given a list and a reader (`floorViolations(list, read)` in `scripts/kit/floor-tests.mjs`,
  `read(file)` returns the text or `null`; `scripts/kit/floor.mjs` imports only Node built-ins, so tickets 09 and 24 can
  load it from a guard entry, `scripts/kit/guard-imports.mjs`), when a listed file is missing, then the result holds `<outcome>: <file>: file missing`; for a `.sql` file
  only its existence counts. For a `.ts`/`.tsx` file the text is parsed with the TypeScript AST; a title is present
  when it equals the cooked value of the first argument (a string literal or a template literal without `${…}`) of a
  call whose callee chain starts at `test`, `it`, `describe` or `suite` (also through `.each(…)`, `.for(…)`,
  `.concurrent`, `.sequential`, `.only`, `.skipIf(…)`, `.runIf(…)`), otherwise `<outcome>: <file>: test "<title>"
  missing`. A title counts as missing when it is switched off unconditionally: `.skip`, `.todo`, `.fixme` or `.fails`
  (an inverted test passes when its assertion fails) in its own
  chain, a call to `xit`, `xtest` or `xdescribe`, or an enclosing `describe`/`suite` call that is switched off that way.
  A conditional skip (`.skipIf(…)`, `.runIf(…)`) does not count as missing (owner, OV-3). A title with regex characters
  (`%s`, `(`, `.`) or an escaped quote compares on the cooked value, never as a pattern. A valid list gives an empty
  result.
  Test: `test/rails/floor-list.test.ts`
- **floor-list/AC-3** — Given the real `.kit/floor.json` and the working tree, then `floorShape` and `floorViolations`
  are both empty, so `pnpm test:unit` is red when a listed test file or title is deleted, renamed or switched off
  unconditionally. The list includes the supply-chain pin `supplychain and refusal of a deviating install stay intact`
  in `test/rails/claude-sandbox-werkstraat.test.ts` (a folder marked for pruning).
  Test: `test/rails/floor-list.test.ts`
- **floor-list/AC-4** — Given the real `.kit/floor.json`, then the file of each row in the two tables below is listed
  under the outcome of that table with at least one title.
  Test: `test/rails/floor-list.test.ts`

The test does not compare titles: the review of the build PR compares them with the tables, AC-3 proves that the listed
ones exist, and `check:floor` that none is dropped later.

`agent-boundaries` (what an agent may do with `gh` and git, and the write rights per role):

| Boundary | File | Titles |
|---|---|---|
| Main session: no push to `main`, `--no-verify` or other hook skipping, review or merge. No write by the tester in code or by the reviewer in docs | `test/hooks/refusal-rule-id.test.ts` | `refusal-rule-id/AC-2 every targeted case is refused today, so it can carry an id (precondition)` |
| The developer changes no existing test and no spec status | `test/hooks/rolhek-developer.test.ts` | `samenhang-checks-rollen/AC-4 developer changes an existing test: refused, with a pointer to main session or tester`; `samenhang-checks-rollen/AC-4 status back to voorstel, also without a recorded base: refused` |
| The developer does not push, merge, rebase or `reset --hard` | `test/hooks/rolhek.test.ts` | `subagent: $name forbidden` |
| A subagent uses `gh` only to read | `test/hooks/rolhek-gh-allowlist.test.ts` | `refused: %s` |
| A subagent opens no PR, also not via the API | `test/hooks/rolhek-indirect-writes.test.ts` | `%s cannot open a PR or run the broad formatter`; `a subagent cannot reroute PR creation via the API: %s` |
| No merge or force-push, for every role; a protected path is refused to the developer and asked of the main session | `test/hooks/rolhek-aanvalscorpus.test.ts` | `rolhek-aanvalscorpus/AC-1 base $regel: $commando` |
| No PR label, review or commit status by the main session, developer, tester, reviewer or an unknown subagent | `test/hooks/rolhek-label.test.ts` | `compacte-kennisbasis-rails/AC-17 $rol: $command → deny`; `compacte-kennisbasis-rails/AC-17 $rol: gh pr review and API labels stay refused` |
| No git config or alias by a subagent | `test/hooks/rolhek-git-config.test.ts` | `subagent refused: %s` |
| Write rights per role (tester, architect, docs, reviewer) | `test/hooks/rolhek-voorreview.test.ts` | `$agent writes $file → $expected` |
| An unknown subagent does not write | `test/hooks/rolhek-onbekende-rol.test.ts` | `%s does not write in src/`; `Bash that writes is refused: %s` |
| A branch cannot loosen its own role gate | `test/hooks/authority-git.test.ts` | `the real role gate uses the gates from main when a core protection is removed locally` |
| The database scripts reach only a local or test database; a recognized agent session cannot approve another one (spec production-database-guard) | `test/scripts/database-guard.test.ts` (new) | `production-database-guard/AC-1 only a local or test database passes: $label`; `production-database-guard/AC-4 an agent or a run without a terminal cannot approve another database: $label`; `production-database-guard/AC-6 $script refuses another database before it connects` |
| Every script that takes a database URL is guarded or listed with a reason | `test/rails/database-guard-scripts.test.ts` (new) | `production-database-guard/AC-8 every script that takes a database URL is guarded or listed with a reason` |

Left out of the ticket's candidates: `test/hooks/rolhek-verse-main.test.ts` (a fresh branch start is a way of working, not
a boundary), `test/hooks/werkstraat-tester-rol.test.ts` (about hook errors, not write rights) and the bare `$name` titles
of `test/hooks/rolhek.test.ts` (they repeat within the file, so a loss would go unseen).

`data-access` (how the app talks to the server and the database):

| Boundary | File | Titles |
|---|---|---|
| Database connections only in core; the web app imports nothing from `src/api` | `test/rails/depcruise.test.ts` | `%s → %j`; `every rule has at least one fixture that fails` |
| `fetch(` only in the API client (R-WEB-03) | `test/rails/eslint.test.ts` | `$rule: $name ($file)` |
| The user is set per request, and through PgBouncer no user stays behind on a connection; without `withUser()` the API role may do nothing | `test/datapad/with-user.int.test.ts` | `concurrent requests each see only their own actor`; `after the requests every connection is clean again (current_user = session_user, no user_id)`; `api_user without withUser() may do nothing in schema app` |

The first `with-user` title is today a template literal with a substitution (`${String(PARALLEL)} concurrent …`), which
AC-2 cannot read. The build PR makes it the plain title above; the test body does not change.

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The same file under two outcomes | allowed; each entry is checked on its own | n/a |
| A title from `test.each` with `%s` or `$name` | listed as the literal template string; it matches literally | n/a |
| `test.skip('<title>'`, `xit('<title>'` or the test inside `describe.skip(…)` | the title counts as missing | n/a |
| `test.skipIf(cond)('<title>'` or `.runIf(…)` | present: a capability skip still runs in CI (OV-3) | n/a |
| A title inside a template literal with `${…}` | not supported: list a plain title instead | n/a |
| A title with an escaped quote (`'it\'s'`) | compared on the cooked value (`it's`) | n/a |
| A row name inside a `test.each` table, not a call title | not a title: list the `test.each` title instead | n/a |
| An integration file (`*.int.test.ts`) | listed like any other file; the guard checks that it and the title exist, not that it passes (that is `pnpm test:db`) | n/a |
| A row is removed from a listed `test.each` table (a `rails/fetch` case, a role in the write-rights table) | not caught: the title stays, so it is up to the review. For the layer rules `every rule has at least one fixture that fails` reads the fixture folder, not the table: it only proves that each rule still in the config fires, so a removed row or rule is up to the review too | n/a |
| A pgTAP file (`db/tests/*.sql`) | only the file is checked (OV-4); a deleted assertion inside it is not caught here | n/a |
| `floor-list.test.ts` itself is deleted | not caught by this ticket; `pnpm check:floor` (spec floor-gate) catches it as a drop | n/a |
| A tagged-template `test.each` (`` test.each`…`('<title>' ``) | not read: the title counts as missing (red, never silently green); list another title | n/a |
| `test.skipIf(true)('<title>'` with a literal condition | present, like any conditional skip (OV-3) | n/a |
| `ctx.skip()` or a bare `skip(` at run time inside a listed test | not caught (no static form); the skip reporter makes a skipped test red in CI (`test/setup/skip-reporter.ts`) | n/a |
| The same title twice in one file, or a listed `describe` title whose tests are deleted | not caught: titles count per file. Prefer a unique `test`/`it` title when choosing an entry | n/a |
| A title is renamed (for example by the English conversion) | red until the same PR updates `.kit/floor.json`; the owner lands it | n/a |
| `.kit/floor.json` is deleted | the test is red (read error), not silently green | n/a |

## Also affects

For the outcomes `agent-boundaries` and `data-access` (ticket 32, one build PR): `scripts/kit/floor.mjs`
(`FLOOR_OUTCOMES`), `.kit/floor.json`, `scripts/kit/floor-gate.mjs` (spec floor-gate AC-8), plan
`docs/plans/backlog/framework-refactor.md` §1 goal 3 (names the ten outcomes), the ticket
`docs/plans/backlog/framework-refactor-tickets/32-floor-scope-agents-data-access.md` (first three checkboxes; the
fourth follows with spec production-database-guard, in its own PR with the two rows it adds to AC-4) and a changelog fragment in `docs/template-changelog.d/`. `docs/how-it-works.md` and `docs/vision.md`
name no outcome or number and stay as they are.

For the list itself (ticket 08): `docs/how-it-works.md` (the Floor row: no longer "not built yet"), the ticket
`docs/plans/backlog/framework-refactor-tickets/08-floor-list.md` (checkboxes). Ticket 09 (`pr:merge` refuses floor
files) and ticket 24 (CI and `pr-merge` check that the list loses no entry) import `scripts/kit/floor.mjs` (and,
when they read titles, `scripts/kit/floor-tests.mjs`). A rename of test titles, for example by the English-conversion
tooling (specs `english-conversion-strings`, `english-conversion-tools`), turns this test red: such a PR updates
`.kit/floor.json` too, and the owner lands it. `pnpm check:budget` counts neither the floor files nor the files the list names (spec floor-gate AC-6, spec budget-per-pr).

## Out of scope

- The CI check and the `pr-merge` check that the floor list loses no entry against `main` (ticket 24); lesson #1521
  closes only with that ticket.
- Refusing a PR that touches a floor file in `pr:merge` (ticket 09).
- The vision page, `check:budget` blocking and the roadmap's Now (rest of stage C, ticket 24).
- Proving that a listed test passes: that stays with `pnpm test:unit`, `pnpm test:db` and CI.
- Agent access to production data outside the database scripts (an own script, a provider login, a dump, a tunnel):
  `agent-boundaries` claims only what spec production-database-guard builds, and that spec names what it does not stop.
- Gaps found while choosing the list, with no test today: a check that every GitHub action is pinned to a SHA, and a
  dedicated "no self-review" test. They are named in the PR as candidates, not built here.

## Test plan

Fixture tests in `test/rails/floor-list.test.ts` for AC-1 (missing, extra and misordered outcome, unknown top-level key,
`$comment` allowed, empty list, bad path, file twice in one outcome, duplicate title, `.ts` entry without titles, `.sql`
entry with titles, valid list) and AC-2 (missing file, `.sql` file present, missing title, title through `.each`,
`.skip`, `.todo`, `.fixme`, `.fails`, `xit`, enclosing `describe.skip`, `.skipIf` present, regex characters, escaped
quote, a string that is not a call title, valid list); AC-3 runs both functions on the real file and tree. The tester writes the test first (risk work, R-WORK-04); it is red until `scripts/kit/floor.mjs` and
`.kit/floor.json` exist. The PR lists the floor tests per outcome.

For the ten outcomes the tester changes these existing tests (R-TEST-02, reason: AC-1 now has ten outcomes) and adds the
AC-4 test:

- `test/rails/floor-list.test.ts`: the constant `ORDER` gets the two names, and `floor-list/AC-1: the outcome keys are
  the eight outcomes in order` becomes `… the ten outcomes in order`.
- `test/rails/floor-gate.test.ts`: the constant `ORDER` gets the two names (spec floor-gate, Test plan).
- `test/datapad/with-user.int.test.ts`: only the title from AC-4 changes.
- With spec production-database-guard: `AC4_FILES` in `test/rails/floor-list.test.ts` gets its two test files.

Unchanged: `test/rails/budget.test.ts` (`floorList`) and `test/rails/budget-lessons.test.ts` (`OUTCOMES`) repeat the eight
names, but feed only `scripts/kit/budget.mjs`, which checks no shape.

None of these titles is on the floor list of `main`, so no `Floor-drop:` line is needed.

## Open questions

- **OV-1 ✅ decided** — Route: full, risk work, separate tester, no architect (owner, 2026-12-19).
- **OV-2 ✅ decided** — Granularity: file plus test titles, not only files (owner, 2026-12-19).
- **OV-3 ✅ decided** — A conditional skip (`skipIf`, `runIf`) keeps a floor test present; only an unconditional skip
  counts as missing (owner, 2026-12-19).
- **OV-4 ✅ decided** — pgTAP files: only the file is checked, no titles; titles per assertion can follow later
  (owner, 2026-12-19).
- **OV-5 ✅ decided** — Two more outcomes: agent boundaries (what an agent may do with `gh` and git, and the write rights
  per role) and data access (how the app talks to the server and the database). The owner accepted these two on
  2026-12-22 (ticket 32), named in words. The key names `agent-boundaries` and `data-access` and their place after the
  eight are proposed here; the owner confirms them by landing the PR.
