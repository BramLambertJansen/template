---
status: approved
namespace: early-tests
---

# Early CI job for new and changed tests

## Goal

A PR shows within minutes whether a new or changed unit, integration or pgTAP test is itself wrong, because a separate
CI job runs only those tests and sets the failures that only wait for the implementation (501 `NOT_IMPLEMENTED`) apart
from the real ones (ticket 20, `docs/operations/token-baseline.md`, "B4 spike").

In the spike `gate:slow (test:db)` already showed three real defects, but among 33 expected 501s, and the next push still
had them. So the split counts for more than the speed.

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| CI | runs `early-tests (unit)` and `early-tests (db)` on every PR, next to the existing jobs | replace, delay or skip a required check |
| tester / main session | reads the last block of the log after the tests commit and fixes every real failure before the build | report a green `early-tests` as a green gate |
| owner | lands the workflow change | — |

## Data changes (with grants)

n/a — no migration, table or policy; the tests run against the fresh test database of the runner.

## Routes and error codes

n/a — no route. The job reads the existing base code `NOT_IMPLEMENTED` (501, `src/core/api/errors.ts`), which only a
handler without an implementation gives.

## Integration

n/a — no external service.

## Copy the shape of

- `.github/workflows/ci.yml`, `gate-fast-part` and `gate-slow-part`: checkout, toolchain, pnpm store, cage, runner.
- `scripts/kit/basis.mjs`, `vergelijkingsbasis()`: the comparison base, red without one.
- `scripts/runner.sh`, suite `db`: a second service runs also after a red first one.
- `test/rails/ci-in-delen.test.ts`: real Vitest runs from a test, and reading one job from the workflow file.

## Reuse and UX

- Reused: Vitest's own `related` selection, the runner with its real Postgres and Mailpit, `test-pgtap`.
- Final block of a run, verbatim, after Vitest's own output:
  - `✗ early-tests: <n> real failures` with one line `  <file> > <test name>: <first line of the error>` each;
  - `… early-tests: <n> tests wait for the implementation (501 NOT_IMPLEMENTED)`;
  - `✓ early-tests: no real failures in <n> test files`;
  - `✓ early-tests: no new or changed <unit|integration> tests` when there is nothing to run.
- Fallback line: `early-tests: cannot link <file> to a test; running the whole suite`.
- Focus order and keyboard: n/a, no UI.

### How it works (binding)

1. **Changed test paths.** `git diff --no-renames --diff-filter=d` between the comparison base and `HEAD`, kept when the path is
   under `test/` or `db/tests/`, or is a `*.test.ts(x)`, `testing.ts(x)` or `*.test-helper.ts` file. Changed product code
   selects nothing: that is the work of the gates. Documentation (`*.md`) under `test/` outside a `fixtures/` folder does not count.
2. **From path to tests.** A test file selects itself. For any other path Vitest's `related` gives the unit, web and
   integration test files that load it, directly or through other modules. `db/tests/*.sql` selects pgTAP.
3. **Cannot tell: everything.** A path that no test loads through an import (a JSON or text fixture, say) selects both whole suites.
   No base, a failing `git diff` or a failing selection is red.
4. **Two parts.** `unit` runs the selected files of the projects `unit` and `web` on the CI runner, like `gate:fast`.
   `db` starts `scripts/runner.sh early` when an integration or pgTAP test is selected: first all of pgTAP (seconds, so not
   split), then the service `early-runner` with the selected integration files, passed as `EARLY_TESTS`. Nothing is mocked.
5. **Expected or real.** A failure is expected only when the *received* side of every error of that test shows the 501:
   the received value is `501`, or the received value, the text before `expected` or a thrown error names
   `NOT_IMPLEMENTED`. A test that expects `NOT_IMPLEMENTED` and gets something else is real. Failing hooks, files that do
   not load, unhandled errors and every pgTAP failure are real.
6. **Result.** Red on at least one real failure, or when a selected file did not run; green when only expected failures
   are left. The gates keep those red until the implementation is there.
7. **Not required.** `requiredChecks`, the ruleset and `pr:verify` do not change; no existing job gets a `needs` on this one.

## Acceptance criteria

- **early-tests/AC-1** — Given a list of changed paths, only the test paths of step 1 count; product code and test
  documentation do not. Test: `test/scripts/early-tests.test.ts` (new)
- **early-tests/AC-2** — Given a changed `test/security/fixtures.ts`, the selection holds the integration suites that
  import it, `test/security/routes.int.test.ts` among them, and also its unit tests; given a changed test file, exactly
  that file; given a file in `db/tests/`, pgTAP. Test: `test/scripts/early-tests.test.ts` (new)
- **early-tests/AC-3** — Given a changed test path that no test imports, both suites are selected whole and the fallback
  line names the path. Test: `test/scripts/early-tests.test.ts` (new)
- **early-tests/AC-4** — Given a repository without a comparison base, or a git command that fails, the command ends with
  an exit code other than 0 and names the cause; it never reports "no new or changed tests". Test:
  `test/scripts/early-tests.test.ts` (new)
- **early-tests/AC-5** — Given the error forms of run 3, the 501 forms (a status with and without a body in the message, an
  object with status and code, a list or sentence that names the code) are expected, and the other four (400 instead of 200,
  the missing sample twice, the shorter route list) are real; a test that expects `NOT_IMPLEMENTED` and gets another code
  is real, and so is a test with one expected and one other error, or a failure without an error.
  Test: `test/scripts/early-tests.test.ts` (new)
- **early-tests/AC-6** — Given a real Vitest run, only expected failures give exit code 0 and the waiting line; one real
  failure, a failing hook, a file that does not load or an unhandled error gives an exit code other than 0 and names it.
  Test: `test/scripts/early-tests.test.ts` (new)
- **early-tests/AC-7** — Given a selected file that Vitest does not run, or a run in the container without `EARLY_TESTS`,
  the exit code is not 0. Test: `test/scripts/early-tests.test.ts` (new)
- **early-tests/AC-8** — `scripts/runner.sh early` runs `test-pgtap` and then `early-runner`, the second also after a red
  first, and ends red when one is red; `compose.yaml` passes `EARLY_TESTS` only to `early-runner`, which has the
  isolation of `runner`. Test: `test/scripts/runner.test.ts`
- **early-tests/AC-9** — `ci.yml` has the job `early-tests` with the parts `unit` and `db`, only on a pull request, with the full
  history and `fail-fast: false`; no other job needs it, `requiredChecks` does not name it, and the required jobs are
  unchanged. Test: `test/rails/early-tests-ci.test.ts` (new)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A PR without test changes | both parts end green at once, without starting the stack | n/a |
| A deleted test or helper | selects nothing; a test that still imports it is red in the gates | n/a |
| A changed `test/setup/` file | Vitest links it to every test of the project, so the whole project runs | n/a |
| A 501 hides a second defect later in the same test | seen only once the route is built; the gates show it then | n/a |
| A changed e2e file | selected by nothing: needs the build, stays with `ui:check` | n/a |
| A push to `main` | the job does not run | n/a |
| An app made from the template | the same job and rules | n/a |

## Also affects

- Code: `scripts/kit/early-tests.mjs` (new), `scripts/runner.sh` (suite `early`), `compose.yaml` (service
  `early-runner`), `.github/workflows/ci.yml` (job `early-tests`).
- Tests: `test/scripts/github-ruleset.test.ts` gets the job name in its list of deliberately non-required jobs, because
  this spec adds one; `test/scripts/runner.test.ts` gets new cases.
- Docs: `docs/operations/testuitvoering.md`, a changelog fragment, `.kit/budget.json` (owner decision).

## Out of scope

- e2e tests (the two run-3 defects this job cannot catch).
- Making the job required, or letting the gates wait for it.
- Recognising expected failures other than the 501, such as a unit test for a module that does not exist yet.

## Test plan

- Unit: AC-1 to AC-9; AC-6 and AC-7 with real Vitest runs on small fixture projects in a temporary directory.
- Evidence in the PR: the classification applied to the log of CI run 50293867408 gives 33 expected and 4 real
  integration failures, and a CI run of this job on the PR itself.

## Open questions

None.
