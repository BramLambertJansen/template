# 0076 — The slow CI jobs in parts, without skipping anything

Status: accepted
Revised: 2026-11-18 (#818): gewijzigd door [0096](0096-pnpm-store-in-de-ci-cache.md) punt 1 tot en met 3, in punt 1 vervalt "geen cache": de pnpm-store mag uit een cache, uitslagen en builds nooit
Revised: 2026-12-03: point 4 becomes `ui:check` in three parts and `test:db` in two parts (pgTAP in one part), point 6 and Gevolgen follow; owner's request, measurement and details in the [spec](../specs/ci-in-delen.md), Werking 4
Revised: 2026-12-03: the revision above is withdrawn (owner decision): point 4 is `ui:check` in two parts and `test:db` in one again, point 6 and Gevolgen follow; measured gain nil, see the [spec](../specs/ci-in-delen.md), withdrawal note
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-22: by [0122](0122-docs-only-ci-lane.md): point 1 and 2, a docs-only PR leaves out parts, decided by the job `docs-lane`
Revised: 2026-12-27: by [0133](0133-apps-only-from-the-starter.md) point 4, in point 3: each part of `check:new-resource` assembles the starter instead of running `app:init`, and divides the fast checks of the starter

Changes [0073](0073-een-proefkopie-per-pr.md) point 1 (one copy per part of the check instead of one copy per check;
the suite still runs once). Threshold: A4 (shape of mandatory checks in `.github/workflows/ci.yml`). Worked out in:
[spec](../specs/ci-in-delen.md). Trigger: question from the owner on 3 November 2026 ("the CI takes very long") and the
metrics in the clean-up round of that day.

## Context

A PR run takes 5 min 40 s (run of #486, 3 November 2026). Three jobs of about 5 minutes each determine that together:
`check:new-resource` (5 min 39 s), `gate:fast` (5 min 05 s) and `gate:slow (ui:check)` (5 min 04 s). Speed up one, and
the PR still waits for the other two.

- In `gate:fast`, `test:unit` takes 4 min 46 s, because it shares the four cores of the runner with ESLint (1 min 54 s).
  Locally on 4 cores, without ESLint alongside, the two halves of `vitest --shard` take 1 min 50 s and 2 min 13 s.
- In `check:new-resource` about 90 s go to the copy, `app:init`, the generator and the checks before the tests; the tests in
  the copy take 210 s.
- In `ui:check` about 70 s go to building the stack; the 91 e2e tests take 3.5 minutes with two workers.

90 % of the unit test time (643 of 713 s summed) is in the tests of the harness (`test/rails`, `test/hooks`,
`test/scripts`). Skipping those tests in the copy the owner has already rejected (0073 point 3).

## Decision

1. **Split, do not skip.** `gate:fast`, `check:new-resource` and `ui:check` each run in parts in CI, as matrix jobs
   side by side. Together the parts run exactly the same gates and tests as now. R-CI-08 does not change: no cache, no
   skipping on the basis of the diff, except on a docs-only PR ([0122](0122-docs-only-ci-lane.md)).
2. **The mandatory names stay.** Per check a summarising job keeps the name from `requiredChecks` (`gate:fast`,
   `check:new-resource`, `gate:slow`), as `gate:slow` already does: green only if every part has passed, red also on a
   skipped or cancelled part (a skip that `docs-lane` decided excepted, 0122 point 4). `requiredChecks`, the ruleset and `pr:verify` do not change.
3. **Three parts for the fast suite.** Part `checks` runs all fast gates except `test:unit`, in the existing lanes;
   parts `test-1` and `test-2` each run half of `test:unit` (`vitest --shard`). The same split applies in the copy
   of `check:new-resource`: each part makes its own copy, runs `app:init` (in the template) and the generator, and then
   its part of the suite.
4. **`ui:check` in two parts**, each with its own fresh stack, through Playwright `--shard`; `test:db` in one part
   (three e2e parts and two `test:db` parts were tried on 2026-12-03 and withdrawn the same day).
5. **Locally nothing changes.** Without a choice of part, `pnpm gate:fast`, `pnpm check:new-resource` and `pnpm ui:check`
   run everything, as now; so does the pre-push hook.
6. **Evidence that nothing drops out.** A test requires that the parts together cover exactly the fast gates from the registry
   and that the two test halves together contain exactly all test files, without overlap. The same holds for the two e2e parts of
   point 4 (spec AC-7).
7. **Fallback.** If a part becomes flaky, or the parts together cover less than the whole, that check goes back to one
   job. The owner decides.

## Alternatives

- **Split only `gate:fast`.** Cheaper in runner minutes, but the run stays 5.6 minutes because of the other two jobs.
- **Skip harness tests in the copy.** Saves the most, but the owner rejected that in 0073.
- **A bigger runner (8 or 16 cores).** One line, but costs money per minute and makes the template dependent on a
  paid runner type; every app inherits that requirement.
- **Make the slowest tests faster.** Stays worthwhile and complements this, but changes existing tests (R-TEST-02) and yields
  gains per file; it does not solve the CPU contention between ESLint and Vitest.
- **Leave it as it is.** No risk, but every PR waits 5.6 minutes and the time grows with every new test.

## Consequences

- Expected wall-clock time per PR: about 4 minutes instead of 5.6 (estimate from the metrics above; `test:db` with 3 min
  20 s and the parts of `check:new-resource` with about 3.5 minutes become the longest).
- More runner minutes: every extra part installs again (about 30 s) and every extra copy runs `app:init` and the
  generator again. Estimated 4 to 6 minutes more runner time per PR.
- A red result is in the part where it occurred; the summary names which part is red.
- Revision 2026-12-03, withdrawn the same day: three e2e parts and two `test:db` parts did not shorten the PR wait (whole
  run 294 s before, 259–370 s after) and cost about 140 s more runner time per run; each e2e part is bound by the CPU of
  the runner. Faster tests, not more parts, are the way to a shorter run.
- `samenhang-checks-rollen/AC-1` now names only the parts of `gate:slow` as an exception; from now on that exception applies
  to the parts of every mandatory check with a summarising job.
