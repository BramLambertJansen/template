# Bounded test parallelisation

`vitest.config.ts:18` bounds the number of workers for the whole run to the smaller of four and the available
CPU parallelism. Unit files run in parallel (`vitest.config.ts:31`); Vitest keeps its existing isolation.
The database group `int` keeps `fileParallelism: false` (`vitest.config.ts:50`): those tests share a database.
Selection, assertions, retries and timeouts have not been changed.

The earlier serial unit group referred in its comment to database isolation, while integration tests are already in
the separate `int` project and are excluded from `unit`. Unit fixtures make their own temporary directories;
the lint fixtures work in memory and the bundle test writes no bundle to the project directory.

## In CI: the suite in shards

In CI `gate:fast`, `check:new-resource` and `ui:check` run in shards side by side (ADR 0076, spec `ci-in-delen`).
`pnpm gate:fast --shard checks` runs everything except `test:unit`; `--shard test-1` and `test-2` each run half of
`test:unit` via `vitest --shard` (`scripts/kit/gate-fast.mjs`, `deel()`). `pnpm check:new-resource --shard <naam>` splits
the fast checks of the starter the same way, in its own copy of the assembled starter (`scripts/kit/check-new-resource.mjs`). `UI_SHARD=1/2` or `2/2` gives `ui:check` half of the e2e suite (`playwright.config.ts`,
`shard`). Without a shard choice everything runs, as locally with `pnpm gate:fast`; the pre-push hook runs `pnpm gate:push`, scoped to the branch's changes plus a few by-path tests (ADR 0118, `scripts/kit/push-by-path.mjs`). `test/rails/ci-in-parts.test.ts` proves that the
shards together cover exactly the whole, without overlap. You replay a red shard locally with the same `--shard` or `UI_SHARD`.

## In CI: the new and changed tests first

On a PR the job `early-tests` runs only the tests the PR adds or changes, in the parts `unit` and `db` (spec `early-tests`,
`scripts/kit/early-tests.mjs`). A changed helper selects every test that imports it; a file that no test imports, such as a
fixture, selects the whole suite; a missing comparison base is red. `db` runs through `scripts/runner.sh early`: all of
pgTAP, then the selected integration files against the real stack. e2e stays with `ui:check`.

The last block of the log sorts the failures, so read that first after the tests commit:

- `real failures`: the test itself is wrong, or the code is. Fix these before the build.
- `expected a refusal and got 501`: a guard may have let the request through. It can also be a refusal that the handler
  still has to give, such as a bad cursor; then it goes away with the build.
- `wait for the implementation (501 NOT_IMPLEMENTED)`: expected before the build; with only these the job is green.

The job is not a required check and replaces nothing: `gate:fast` and `gate:slow` still run every test (a docs-only PR: see the next section).

## In CI: the short lane for a docs-only PR

The job `docs-lane` (`scripts/kit/docs-lane.mjs`, spec `docs-lane`, ADR 0122) compares a PR with its base. When every changed
path is a Markdown file under `docs/`, outside `docs/operations/`, the parts of `gate:slow`, the image build and the two
test halves of `check:new-resource` do not run. `gate:fast` runs whole. The job summary of
`docs-lane` names the lane and, for `full`, the first path that made it so. A green `gate:slow` or `image` with the notice
`not run: docs-only PR (docs-lane)` is no evidence for the database, the browser or the image. A push to `main` runs everything.

## test:db: all red services in one round

`pnpm test:db` runs in the runner first pgTAP (`test-pgtap`) and then the integration tests (`runner`). If a service is red,
`scripts/runner.sh` shows its logs and runs the next one anyway; at the end follows status 1 with `✗ red: <diensten>`
(`scripts/runner.sh:277`, lesson #1080). That is possible because pgTAP rolls back each test. `gen`, `gen-order` and `ui` still
stop at the first red service. Within the services nothing stops early: `pg_prove --failures` runs all files
(`compose.yaml:198`) and the project `int` has no `bail`. Only an SQL error within one pgTAP file aborts the rest of
that file; put a query that can crash in `lives_ok()` or `throws_ok()`.

Integration tests hash passwords with the cheap `testPasswordHashing` (`src/core/api/auth/testing.ts`, passed in
`test/auth/harness.ts`; spec `test-password-hashing`); the real Better Auth cost is covered by AC-1 in
`test/auth/password-hashing.int.test.ts`.

## A red check on a migration

`check:migrations` runs in `gate:fast`, `check:snapshot` in `gate:slow`.

| Check and message | Cause | Do |
|---|---|---|
| `check:migrations`: "not later than the newest existing version" | A migration that is not merged yet is older than a migration that is already on `main` | Give it a new timestamp that ends in 60 to 99 (rename the file), `pnpm db:generate`, commit |
| `check:migrations`: "…, or a reason directly above the statement: -- unsafe-ok(…)" (or "this unsafe-ok covers nothing") | A migration that is not merged yet would lock or lose data in a filled database (spec migration-safety) | Write the safe form that the message names, or give a reason directly above the statement: `-- unsafe-ok(<rule>): <reason>`; then `pnpm db:generate`, commit |
| `check:migrations`: "changed" or "deleted" | A committed migration was changed, for example while resolving conflicts | Put it back as on `origin/main`; a change is a new migration |
| `check:migrations`: "does not start with kit_" or "has a version that ends in 60 to 99" | Here every new migration belongs to the kit, so its new names start with `kit_` and its version ends in 60 to 99 (spec kit-names) | Take the name or the version from the message |
| `check:migrations` in an app: "kept for the kit" or "is a name of the kit" | An app's migration takes a name or a version of the kit | Give it another name or a new timestamp |
| `check:migrations` on `main` after the merge: "fix it with a new migration" | A migration arrived on `main` after a newer one (a PR that was green against an older `main`) | Do not rename; write a new migration that records the intended end result |
| `check:snapshot` | The generated schema is behind the migrations | `pnpm db:generate` and commit; never edit by hand |
| `check:snapshot`: "the build in version order fails" | A migration fails on a fresh database, for example one that is already on `main`, because an older migration now runs before it; or the runner itself failed, for example on an image | Take the first error in the runner output as the starting point. If the failing migration is not on `main` yet, repair it. Otherwise leave the PR open until the cause has a fix that can be carried out |
| `check:snapshot`: "every migration applied, but the schema files could not be generated" | The schema generator stopped after the migrations applied, for example because a UUID key has no entry in `db/ids.json` | Read the generator error repeated below the message, fix its cause and commit the fix |
| `check:snapshot`: "in order of arrival … the schema differs" | An added migration is older than an existing one and both touch the same object: production, where the older one runs after the newer one, gets a different schema than a fresh database | Do not rename or change the named migration; write a new migration that records the intended end result, then `pnpm db:generate` |
| `check:snapshot`: "the build in order of arrival fails" | As above, but the older migration fails after the newer one: dbmate stops there, also in production, and reaches no later migration | A new migration at the end does not help here. Take the first error in the runner output as the starting point. If the failing migration is not on `main` yet, give it a newer timestamp. Otherwise leave the PR open until the cause has a fix that can be carried out (leerpunt #810) |
| dbmate `permission denied for database app` | Run as the wrong role | Only through `pnpm db:migrate` / `scripts/db-migrate.sh` (uses `MIGRATOR_DATABASE_URL`) |

A migration that is older than a migration a database has already applied runs there after that newer one, and on a fresh
database before it. `check:snapshot` proves that the order makes no difference for the schema: it also builds the schema in
order of arrival and compares the two dumps (`scripts/check-snapshot.sh`). Rows that a migration inserts or updates fall
outside that comparison; check such a migration for that yourself.

## Temporary directories per run

Each Vitest run gets one own root directory `vitest-run-*` under the caller's tmpdir (`vitest.config.ts:20`,
`test/setup/tmp-root.ts`). The globalSetup sets `TMPDIR` to it before the workers start, so `mkdtempSync(path.join(tmpdir(), …))`
in a test or child process lands under it. After the run the teardown removes only that root directory, also if tests fail or a test
does not clean up its own directory; the rest of `/tmp` stays untouched (lesson #396). Still clean up yourself in a test when
the directory grows large within the run or comes back often: the root directory grows until the end of the run (in watch mode until
exit). If Vitest is stopped hard (SIGKILL), that one `vitest-run-*` directory stays. On native Windows
`os.tmpdir()` reads `TEMP`/`TMP` instead of `TMPDIR`; this does not work there, but that platform is outside the supported path (WSL2 is inside it).

The same setup points `METING_DIR` into that directory, so a test that starts a hook does not add to the numbers of the
session. A child process that runs in this repo without `METING_DIR` still writes into `<git common dir>/agent-meting`: the
teardown then fails the run and names the file (spec `retro` AC-8, lesson #1622).

## Tests by capability: the cage

A test that starts the cage (`scripts/kit/cage.mjs`, ADR 0072) skips where the cage cannot start, and nowhere else
(ADR 0088, spec `tests-naar-vermogen`). The global setup of the projects `unit` and `web` (`vitest.config.ts:38`, `:47`) runs
the probe once per run (`test/setup/capability.ts:24`); `capability('cage')` gives `{ missing, message }`
(`test/setup/capability.ts:44`). No variable switches skipping on: the probe measures the environment. A cage that starts but does not
shield is no reason to skip: that test fails. A project without this setup makes `capability()` throw.

- **Message locally:** exactly one line after the run, `⚠ skipped: <n> tests, because the cage cannot start here (<reden>);
  they run in CI, where skipping is red (ADR 0088)` (`test/setup/skip-reporter.ts:44`). `gate:fast` shows lines that start with
  `⚠ ` also under a green gate (`scripts/kit/gate-fast.mjs:85`). If `test:unit` is red, the output ends
  with `Failing tests:` and one line per failing test, at most 20 (`scripts/kit/gate-fast.mjs:142`, lesson #957). With a
  red gate the line `✗ gate:fast red: …` and that block are also at the top, so that a truncated output (the pre-push in the
  cloud) still shows the cause (`scripts/kit/gate-fast.mjs:134`, lesson #1000). Under a green gate, `gate:fast` also
  shows the `⚠ ` lines (spec tests-naar-vermogen, AC-8).
- **Red in CI** (`GITHUB_ACTIONS` or `CI` with a non-empty value other than `false` or `0`, `test/setup/capability.ts:17`):
  if the cage cannot start, the setup fails and no test runs (`test/setup/capability.ts:29`); each skipped or
  todo test in `unit` and `web` gives `✗ skipped in CI: <bestand> > <naam>; in CI no test is skipped (ADR 0088)` and an
  exit code that is not 0 (`test/setup/skip-reporter.ts:36`). The project `int` does not count.
- **New cage test:** put the condition visibly in the test file itself, with values only from `capability('cage')`:
  `ctx.skip(capability('cage').missing, capability('cage').message)` in the test or a `beforeEach`
  (`test/scripts/runner-trusted-base.test.ts:176`), `test.skipIf(…)` with `test.each` (`test/rails/ci-scan.test.ts:92`), or
  the same skip line in the local helper function that starts the cage.

Locally green with the `⚠` line is therefore no evidence for the cage and role gate tests; only CI is (`pnpm pr:verify`).
Measured in the Claude Code sandbox: `docs/operations/sandbox-evidence.md` (Limitations).

## Local metrics (21 October 2026)

The ordinary full `pnpm gate:fast` was run before and after the configuration change in the same worktree on
main `542e300`, with the same documentation and toolchain. The machine has 16 available CPUs and 8 GB of memory.

| Run                           | Total duration | Vitest duration | Result                  |
| ----------------------------- | -------------: | --------------: | ----------------------- |
| Existing configuration        |      229,769 s |        151,77 s | 3.269 passed            |
| Existing, repeat (warm tools) |      288,651 s |        205,58 s | 3.259 passed, 10 errors |
| Bounded, unit in parallel     |      163,048 s |         77,86 s | 3.269 passed            |

The green comparison saves 66,721 seconds (29,0%) for the whole gate. The red baseline had existing
UI timeouts and does not count as a speed gain. These are single measurements on one machine, no guarantee for
other hardware or evidence that all sporadic timeouts are fixed. All 210 test files stay active.

An earlier diagnostic trial with the same 3.300 tests on source `80a3e3b` was green with two and with four workers
(Vitest 101,99 and 60,47 seconds respectively); both had exactly the same test names and zero skipped tests.
The full gate above uses the ordinary command, without extra Vitest options or a runner override.
Database, browser and snapshot evidence comes from the existing CI; the PR states the actually verified SHA.
