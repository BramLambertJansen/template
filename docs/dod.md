# Definition of Done

The reviewer first determines which phase from `docs/roadmap.md` the work belongs to: the phase of the roadmap items that the PR ticks or touches. The open items with their phase are in `node scripts/kit/feiten.mjs fase`; if the item is not there or the phase is unknown, read the roadmap. If the PR touches several phases, go through all those phases; choosing a lower phase than the work requires is not allowed. Record the chosen phase with a reason in the PR; when in doubt, the owner decides. Then go through "Always" and the criteria of the chosen phase(s); record evidence, or a concrete reason why a criterion does not apply, in the PR.

## Always

- [ ] Required checks are exactly `requiredChecks` in `.claude/decisions.json` (R-CI-01), not the scripts that happen to be in `package.json`. Run every required check locally with a local command according to `node scripts/kit/feiten.mjs gates`, except `gate:fast` as a whole: for that the pre-push hook (`pnpm gate:push`) is the local run and the CI result the evidence; the single checks that fit the change you do run yourself. Prove a check that runs only in CI (and the part of a check that runs only in CI, such as `pnpm build`) with `pnpm pr:verify <nr>` on the head SHA (R-CI-08). Record the result per exact command in the PR and deliver only with a passed result. A red or unexecuted check blocks, unless the owner explicitly gives approval in the PR (who and why). The only exception: a required check that does not exist yet because its roadmap item is open (`[ ]`); report it as not run, claim no green result and never run an unknown or only documented command as if it exists. `docs/roadmap.md` is a protected path: reopening an item (`[x]` → `[ ]`) to bypass a check does not count, and ticking or reopening happens with the owner's approval.
- [ ] A change that removes, renames or weakens a check, hook, script or test configuration (also in `package.json`, `.github/` or `scripts/`) is a blocking finding until the owner gives approval. A removed check does not count as "does not exist".
- [ ] Run `pnpm ratchet` also for documentation changes: check-docs runs only there, on its own it gives exit 1.
- [ ] If the evidence for a roadmap item is available (check result or test, possibly with a PR number), the same PR ticks that item, with a reference after the tick (test path, check name or PR number; the result is in the PR) and with the owner's approval. Whether a spec is built follows from the AC coverage: every living own AC is named by a test file from its `Test:` field, or by any test file when it has no such field (ADR 0104); nobody writes a status line `gebouwd`, and an existing old built status line counts as `approved`. The tick refers to a test path or check name, so no number is needed. An item that this PR completes but that stays open is a finding of the reviewer, just like a tick without evidence. `pnpm check:roadmap` (in `gate:fast`) requires, for a spec that is fully built in this PR and names a roadmap id (`ST-<n>`, "roadmap stuk <n>"), a change of `docs/roadmap.md` in the same PR; `check-docs` refuses the old form with `; gevalideerd: <sha>`. Whether the right item is ticked and whether the PR really completes the spec stays a judgement of the reviewer.
- [ ] Every acceptance criterion for changed behavior has a substantive test (no empty or trivial assertion). For changes without a change in behavior, such as documentation only, you record “n/a” with a reason for this criterion; applicable documentation checks stay mandatory.
- [ ] A claim that something fails closed (fail-closed: hook, check, guard) has a test for every branch with missing input (no recording, no config, empty payload, file or process missing), not only for wrong or oversized input. The reviewer lists those branches from the code and reports a branch without a test as a blocking finding, unless the PR states why that branch cannot be tested (#504).
- [ ] No existing migration changed. An existing test is changed only if the spec or task changes the tested behavior, and is listed with a reason in the PR (on lite, where the main session builds, a changed test or spec without a reason is blocking, R-WORK-03); no test removed or skipped without the owner's approval.
- [ ] Runner checks follow R-RUNNER-01 to R-RUNNER-03: fixed command, isolated test stack, unchanged host code. With changed host code the agent uses the disposable CI. The main session collects actual results on the right SHA; no routine request to the owner to run tests themselves.
- [ ] The chosen route (lite only for limited fixes within existing behavior; ultra for risk work, floor files and what guards the work; otherwise full) and the roles it requires match framework §8 (R-WORK-02 to R-WORK-04); a small code size does not change that.
- [ ] On full the PR holds the brief (R-WORK-07), the reviewer read it before the build, each done criterion has the test it names, whose title says the criterion (`pnpm check:brief <body-file>` counts them), and every living spec it changes is updated. Without that the PR is not done.
- [ ] On ultra a fitting approved spec exists in `docs/specs/` (template: `docs/template/specs/`); a spec may be reused, an ADR only at the existing thresholds. Without that spec the PR is not done. The status `approved` is in the proposal and the merge by the owner is the decision (R-WORK-08). Spec and build may go in one PR after a spec review (R-WORK-07); in an app, a path of R-WORK-05 goes first in a decision PR. The tests of the build name the AC ids, so that the AC coverage and the dead-path check of `check-docs` already run in that same PR; a built AC that loses its test is red in `pnpm ratchet` (R-WORK-08, ADR 0104).
- [ ] A PR that changes a skill on `ownSkills` (ADR 0129): every item of its `Trials:` line is a run that passed on the final text, seen in its raw output (a run without it does not count), the runs fit the change, no rule about roles, review or rights changes and no safety rule (list: "Landing a skill yourself" in `docs/operations/gedragsbaseline.md`) gets weaker or goes. Otherwise blocking.

### Security and data (applies in every phase)

- [ ] New routes use `defineRoute` with a permission and have a test per forbidden role. New error codes have a text in `src/web/copy/errors.ts`.
- [ ] New tables have RLS enabled and forced, explicit grants and a pgTAP test per policy.
- [ ] The security suite (`test/security/`, `db/tests/security.sql`) is green in `pnpm test:db`; a new resource is in `test/security/app/resources.ts` with filled-in samples.
- [ ] New `unsafeCast` calls have a reason.
- [ ] A change to the CSRF middleware has the test matrix from ADR 0041 as tests (R-TEST-05) (`src/core/api/http/csrf.test.ts`).

## Phase 0 — Evidence

- [ ] For every evidence criterion that the roadmap ties to the work, record the executor, the exact test setup and a measurable outcome. Evidence for which the owner has to start the local stack is not ticked on the basis of code or documentation alone.
- [ ] Record the outcome in the ADR that the roadmap designates for it; make no new decision without the owner's approval.

## Phase 1 — Foundation

- [ ] For every built capability the applicable check, test and documentation are updated; roadmap items stay open until the check result or the evidence is available.

## Features (phase 1 section 3 "gebruikersbeheer" and every feature in phase 2)

- [ ] Every acceptance criterion from the applicable approved spec, on full every done criterion of the brief, or for lite work the expected outcome from the task or PR, is covered by a substantive test; report missing criteria separately.
- [ ] For screen work: run `pnpm ui:check` (375 and 1280 px + axe) and record the result; claim no UI check as passed that did not run.
- [ ] The feature follows the golden path (`docs/gouden-pad.md`); a resource with an owner per row starts with `pnpm new:resource <naam>` (ultra: first the spec skeleton, after `approved` the code). If the generator does not fit (for example a view or security definer functions), report that in the PR.

## Phase 3 — Release

- [ ] Follow the release criteria from `docs/framework.md` §10 (R-REL-01 to R-REL-03) and the runbook of the chosen host. Show evidence for staging, schema compatibility, the smoke test and the required CI checks.
- [ ] A production release requires the explicit approval of the owner through the protected environment; an agent does not carry out that approval or release itself.
