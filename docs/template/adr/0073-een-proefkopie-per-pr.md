# 0073 — One trial copy per PR for app:init and the generator

Status: accepted
Revised: 2026-11-03 (#499): gewijzigd door [0076](0076-ci-in-delen.md) punt 1 (één kopie per deel van de check; de suite draait
nog steeds één keer)
Revised: 2026-11-16 (#745): ingekort tot wat nog geldt; de puntnummers zijn ongewijzigd, de oude tekst staat in git
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Revised: 2026-12-22: by [0122](0122-docs-only-ci-lane.md): point 3, on a docs-only PR only the part `checks` runs
Revised: 2026-12-27: by [0133](0133-apps-only-from-the-starter.md) point 4, in points 1 and 5: the copy is the assembled starter instead of the template after `app:init`, and it runs the fast checks of the starter; there is no run in an app

Changes [0047](0047-generator-new-resource.md) point 9 ("as its own job in CI") and in spec app-init-proef OV-4 (skipping in
an app), OV-5 (own job `check:app-init`) and the steps and ACs that rest on them (list in the spec, "Also affects"). Threshold: A4. Worked out in: [spec](../specs/een-proefkopie.md). Trigger: finding P4 from
the review of main on 3 November 2026.

## Context

Two mandatory checks make a temporary copy of the repo on every PR and run the full fast suite in it:
`check:new-resource` (generates a resource, 0047 point 9) and `check:app-init` (runs `app:init`, lesson #334). On the
last run of `main` (#460) they took 5.0 and 4.8 minutes of runner time, next to `gate:fast` (4.2 minutes) itself. So per PR
the fast suite runs three times. The wall time now hangs on `gate:slow (ui:check)` (5.2 minutes), so the PR no longer
waits for it. But every next generator with its own trial adds another full suite, and that clashes with R-DOC-09:
what a check costs per PR does not grow along.

The review proposed skipping the trial if no input path is touched. That changes R-CI-08 ("full CI on every PR").
Moreover, the proposed path list turns out to be too narrow: `eslint.config.*`, `rails/**`, `tsconfig*.json`, `package.json`,
`scripts/kit/gates.mjs` and the tests also determine whether generated code passes `gate:fast`, and `docs/**` determines whether
`app:init` succeeds. A safe list covers almost the whole repo, and then skipping yields almost nothing.

## Decision

1. **One copy, one suite.** One check makes one copy per part in CI ([0076](0076-ci-in-delen.md) point 3). In the template
   it first runs `app:init` (with a commit, as in an app after the init PR), then the generator (`new:resource`) and then
   its part of the fast suite; together the parts run the suite once. In an app the check skips `app:init`.
2. **The name `check:new-resource` stays.** The job and the script keep that name, because it is already mandatory in the
   template and in every app. `check:app-init` disappears from `requiredChecks`, the ruleset, `ci.yml` and `package.json`.
   Dropping a mandatory check blocks no other PR, adding a new name does.
3. **Nothing is skipped.** The check runs in full on every PR and every push to `main`; on a docs-only PR
   only its part `checks` ([0122](0122-docs-only-ci-lane.md)).
4. **A next generator joins in the same copy.** A new generator gets no job of its own: it generates in
   the existing copy before the suite. That way the price per PR grows with the generation time (seconds), not with a suite
   (minutes).
5. **A red result names the steps.** On a red gate the check reports which steps ran in the copy (`app:init`,
   `new:resource`). With `--bewaar` the copy stays for investigation.
6. *(withdrawn: carried out)*

## Alternatives

- **Skip if the input is the same** (review proposal). That changes R-CI-08 and the path list must cover almost the whole
  repo. A list that is too narrow misses a generator break via a lint or rail change, and that only shows up in the app.
- **Keep two jobs, run the suite in the copy in lanes** (like `gate:fast`). That saves wall time, but the
  runner time stays three suites per PR and grows with every generator. Lanes can also come later in the one copy.
- **A new name, such as `check:proef`.** Clearer, but then the ruleset of the template and of every app must
  first get the new name before the merge, with a transition job. That is more work without extra protection.
- **Leave it as it is.** No risk now, but the costs grow per generator.

## Consequences

- Per PR the fast suite runs two times instead of three: about 5 minutes less runner time. The wall time stays
  nearly the same (the job takes a few seconds longer than `check:new-resource` now, under `ui:check`).
- The generator is tested in the context in which it really runs: an app after `app:init`. That is stricter than now.
- A red result points less precisely to one step. The message names the steps and `--bewaar` keeps the copy.
- That the generator succeeds in the template without `app:init`, nobody tests any more. Nobody runs `new:resource` in the
  template itself, and `check:new-resource` in the app keeps covering that path.
- In an app the check now also fails on a missing `node_modules` or `.claude/gates.json`, as `check:app-init` already
  did. A mandatory check then does not pass silently.
