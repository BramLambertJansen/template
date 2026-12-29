---
status: approved # #486
namespace: een-proefkopie
---

# One trial copy for app:init and the generator

## Goal

Per PR the fast suite now runs only once in a temporary copy. In the template that happens after `app:init` and
`new:resource`, in an app after `new:resource`. Nothing is skipped and R-CI-08 stays the same
([ADR 0073](../adr/0073-een-proefkopie-per-pr.md)). Trigger: finding P4 from the review of main on 3 November 2026
(three suites per PR, cost grows per generator, R-DOC-09).

**Check against framework §1.** There is a trigger (P4, measured on run #460: 5,0 and 4,8 minutes of runner time for the two trials).
No new dependency. A required check disappears, but its protection is absorbed into the other. That is why this goes through
ADR 0073 (A4) and a decision PR.

**Revised by [ADR 0133](../adr/0133-apps-only-from-the-starter.md)** (spec [old-app-route-removed](old-app-route-removed.md), PR 1): the
trial copy is the assembled starter, without `app:init`. "How the trial works" there replaces steps 1, 2, 4 and 6 below, and its texts replace
the ones for a finished run, a red gate, a failed init and a missing `.claude/gates.json`.

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| CI (job `check:new-resource`) | runs `pnpm check:new-resource` on every PR and every push to `main`, in full; on a docs-only PR the part `checks` (spec `docs-lane`) | skip anything else based on the diff |
| developer / main session | runs `pnpm check:new-resource` locally; `--bewaar` to inspect the copy | skip the check or report a red result as green |
| owner | merges build PR 1, then applies the ruleset (`scripts/github-ruleset.sh`) and then merges build PR 2; in an app they run the ruleset again at the template update | — |

## Data changes (with grants)

n/a — no migration, table or policy.

## Routes and error codes

n/a — no API route, permission or error code.

| Method | Path | Permission | Error codes |
|---|---|---|---|

## Integration

n/a — no external service of the app; the trial runs in a temporary copy and the ruleset (`scripts/github-ruleset.sh`) is workflow tooling of the owner (Roles and who sees what).

## Copy the shape of

- `scripts/kit/check-app-init.mjs` (withdrawn): `draaiProef(bron, scripts, opties)` with `isTemplate()`, `initialiseer()` and cleanup in `finally`.
- `scripts/kit/check-new-resource.mjs`: `genereer(root)` (phase 1 and 2 of the generator, setting gate changes).
- `scripts/kit/trial-copy-core.mjs`: `kopie()`, `script()`, `bijSignaal()`, `ruimOp()`; only `CHECKNAMEN` and the fallback name in `ruimOp()` follow the single prefix.

## Reuse and UX

- Reused: `scripts/kit/app-init.mjs` (withdrawn) and `scripts/kit/new-resource.mjs` as CLI, `snelleGates()`, the module `trial-copy-core.mjs`.
- All visible text verbatim:
  - succeeded in the template: `check:new-resource: time-entries passes gate:fast after app:init`
  - succeeded in an app: `check:new-resource: time-entries passes gate:fast`
  - init failed: `✗ check:new-resource: app:init failed in the copy`
  - generator failed: `✗ check:new-resource: <commando> faalde`
  - gate red: first the error message of `script()` (as now in `check-app-init.mjs`), then `✗ check:new-resource: <script> fails after <stappen>`, with `<stappen>` = `app:init and new:resource (see lesson #334)` in the template and `new:resource` in an app
  - no node_modules: `✗ check:new-resource: node_modules is missing; run pnpm install first`
  - no `.claude/gates.json`: `✗ check:new-resource: .claude/gates.json is missing`
  - kept: `check:new-resource: kopie bewaard in <pad>`
- Focus order and keyboard: n/a, no UI.

### Operation (binding)

1. **Copy.** One copy through `kopie(bron, 'new-resource-')` from `scripts/kit/trial-copy-core.mjs`: a folder through
   `mkdtempSync(path.join(os.tmpdir(), 'new-resource-'))` (respects `TMPDIR`) with the files from
   `git ls-files -z --cached --others --exclude-standard` of the source, a symlink to `node_modules` of the source, and
   in it `git init -b main` with commit `basis` (the state of the source) and `refs/remotes/template/main` on that commit.
   If `node_modules` or `.claude/gates.json` is missing in the source, the check stops before copying.
2. **Init, only in the template.** If `.claude/gates.json` has an `onderhoud`, then
   `node scripts/kit/app-init.mjs proef-app "Proef-app" --owner proef-eigenaar` runs in the copy (the CLI, not `planAppInit`;
   with `--owner`, so that `.github/CODEOWNERS` changes too). Then commit `chore: rename to proef-app` and
   `refs/remotes/origin/main` on that commit; `template/main` stays on `basis`. In an app this step is skipped.
3. **Generator.** Then `genereer()` runs (phase 1, spec set to approved, phase 2, gate changes) in the same copy.
4. **Suite.** Then each script from `snelleGates()` once through `script()`. The first red gate stops the check.
5. **Next generator.** A new generator gets a step between 3 and 4, no job of its own and no suite of its own (ADR 0073 point 4).
6. **Shape.** `scripts/kit/run-trial.mjs` (in build PR 1 still `check-app-init.mjs`) exports `draaiProef(bron, scripts, { bewaar, genereer })`, with `genereer`
   as the generator step (`(root) => Promise<void>`), so that a fixture runs without a real generator. `check-new-resource.mjs`
   calls it with the real `genereer()`.
7. **Transition in two build PRs.** `pnpm pr:verify` and `pnpm pr:merge` read `requiredChecks` from `main`. That is why
   build PR 1 removes `check:app-init` only from `requiredChecks`, the ruleset and `docs/nieuwe-app.md`, and leaves the job and the
   script `check:app-init` running unchanged. After that merge the owner applies the ruleset. Build PR 2 (cleanup)
   then removes the job, the script and the CLI of `check-app-init.mjs`. So nowhere does an empty job run that reports green
   without testing.
8. **Not:** no skipping based on the diff (except the test halves on a docs-only PR, spec `docs-lane`) or an earlier result, no cache of results (the pnpm store of the job is allowed: ADR 0096), no `pnpm` in the copy, no network,
   no Docker, no write action in the source.
9. **Cleanup and isolation.** In `finally` and on `SIGINT`/`SIGTERM` (exit 130/143, through `bijSignaal()`) `ruimOp()`
   removes the copy, but only if the path lies directly under `os.tmpdir()` and starts with its own prefix; otherwise
   it refuses with `✗ check:new-resource: refuses to remove <pad>: not its own temporary directory`. `rmSync` does not follow the
   `node_modules` link. `--bewaar` skips the cleanup and reports the path. Every child process gets the environment without
   git's repo variables (`git rev-parse --local-env-vars`, among others `GIT_DIR` and `GIT_INDEX_FILE`), so that a git hook
   does not make the copy point to the source.

## Acceptance criteria

- **een-proefkopie/AC-1** — Withdrawn by ADR 0133 (the trial copy is the assembled starter; old-app-route-removed/AC-1). Was: Given a clean checkout of the template, when `pnpm check:new-resource` runs, then it ends with exit code 0 and as its last line `check:new-resource: time-entries passes gate:fast after app:init`. Test: `test/scripts/one-trial-copy.test.ts`
- **een-proefkopie/AC-2** — Withdrawn by ADR 0133 (old-app-route-removed/AC-2). Was: Given a fixture repo with the `app:init` input (shape of `test/scripts/app-init.test.ts`) and a fast script that fails as soon as `.claude/gates.json` no longer has an `onderhoud`, when the check runs on it, then the exit code is ≠ 0 and `✗ check:new-resource: <script> fails after app:init and new:resource (see lesson #334)` is in the output, after the error message of `script()`. Without that dependency the same fixture succeeds. Test: `test/scripts/one-trial-copy.test.ts`, `test/scripts/check-app-init.test.ts` (withdrawn)
- **een-proefkopie/AC-3** — Withdrawn by ADR 0133 (old-app-route-removed/AC-3). Was: Given a fixture in which the generator step writes a file that turns a fast script red, then the exit code is ≠ 0 with the same line, also when `app:init` succeeds. Test: `test/scripts/one-trial-copy.test.ts`
- **een-proefkopie/AC-4** — Withdrawn by ADR 0133 (no `app:init` in the trial; old-app-route-removed/AC-4). Was: Given a fixture in which `app:init` fails, then the exit code is ≠ 0 with `✗ check:new-resource: app:init failed in the copy` and neither a generator step nor a gate runs. Test: `test/scripts/one-trial-copy.test.ts`
- **een-proefkopie/AC-5** — Withdrawn by ADR 0133 (the check runs only in the template). Was: Given a source without `onderhoud` (an app), then no `app:init` runs, but the generator step and the suite do, and the last line is `check:new-resource: time-entries passes gate:fast`. Test: `test/scripts/one-trial-copy.test.ts`
- **een-proefkopie/AC-6** — Withdrawn by ADR 0133 (old-app-route-removed/AC-1). Was: Given a fixture with its own `TMPDIR` and a generator step that records what it sees, then that step sees a `.claude/gates.json` without `onderhoud` and a `package.json` with name `proef-app` (init before generator), the suite then runs once, and exactly one folder with prefix `new-resource-` has existed. Test: `test/scripts/one-trial-copy.test.ts`
- **een-proefkopie/AC-7**: Given a generator step that fails, then the exit code is ≠ 0 with `✗ check:new-resource: <commando> faalde` and no gate runs; with `--bewaar`, `check:new-resource: kopie bewaard in <pad>` is in the output and the folder still exists. Test: `test/scripts/one-trial-copy.test.ts`
- **een-proefkopie/AC-8**: The safeguards of step 1 and 9 hold with `check:new-resource` as the name in the messages and `new-resource-` as the only prefix: (a) after a successful and a failed run the temporary folder no longer exists, with `--bewaar` it does and the path is in the output; (b) a run that is aborted with `SIGINT` or `SIGTERM` during a gate cleans up and ends with exit 130 or 143; (c) the cleanup guard removes nothing outside `os.tmpdir()` or without the prefix (not the old prefix `app-init-proef-` either) and reports the refusal; (d) after a run, `git status --porcelain`, `git rev-parse HEAD` and `node_modules/.bin` of the source are the same, also with `GIT_DIR` and `GIT_INDEX_FILE` pointing to the source; (e) fake executables `pnpm`, `npm` and `docker` at the front of `PATH` are never called; (f) without `node_modules` in the source the exit code is ≠ 0 with `✗ check:new-resource: node_modules is missing; run pnpm install first`, and no temporary folder is created. Test: `test/scripts/trial-copy-core.test.ts`, `test/scripts/one-trial-copy.test.ts`
- **een-proefkopie/AC-9** (build PR 1): Given `.claude/decisions.json` and `scripts/github-ruleset.sh`, then `check:new-resource` is in each of them and `check:app-init` in none of them; the job `check:app-init` in `ci.yml` and the script in `package.json` still exist. Test: `test/scripts/one-trial-copy.test.ts`
- **een-proefkopie/AC-10** (build PR 2): Given `.github/workflows/ci.yml`, then there is no job `check:app-init` any more. The job `check:new-resource` runs on `pull_request` and push to `main`, without `if:` and without a `paths` filter, and runs `pnpm check:new-resource`. `package.json` has no script `check:app-init`. Test: `test/scripts/one-trial-copy.test.ts`
- **een-proefkopie/AC-11** — Withdrawn by ADR 0133 (old-app-route-removed/AC-2). Was: Given a fixture with a fast script that calls `planAppInit` without a guard, when the check runs, then it fails (exit code ≠ 0); the same script in the source without init succeeds. Test: `test/scripts/check-app-init.test.ts` (withdrawn)
- **een-proefkopie/AC-12** — Withdrawn by ADR 0133 (no `app:init` in the trial). Was: Given the copy after step 2, then `package.json` is named `proef-app`, `.claude/gates.json` contains no `onderhoud`, `@proef-eigenaar` is in `.github/CODEOWNERS`, `origin/main` points to the rename commit and `template/main` to `basis`. Test: `test/scripts/check-app-init.test.ts` (withdrawn)
- **een-proefkopie/AC-13**: Given `scripts/kit/trial-copy-core.mjs`, then `scripts/kit/run-trial.mjs` imports `script()` and `bijSignaal()` from it, `scripts/kit/check-new-resource.mjs` uses `draaiProef` from `run-trial.mjs`, and neither of them defines `script()` itself; importing `trial-copy-core.mjs` or `run-trial.mjs` starts no process and creates no folder. Test: `test/scripts/trial-copy-core.test.ts`, `test/scripts/one-trial-copy.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The PR touches only `docs/` | full run, just as now | n/a |
| Gate red and it is unclear which step causes it | the message names the steps; `--bewaar` keeps the copy | n/a |
| An open PR from before build PR 1 | still runs `check:app-init` from its own `ci.yml`; after the ruleset round it is no longer required. In that window it is not required on other PRs, but it does run | n/a |
| `pnpm pr:verify` on build PR 1 | reads `requiredChecks` from `main` and finds `check:app-init` green, because the job still runs (step 7) | n/a |
| The check in an app | now fails on a missing `node_modules` or `.claude/gates.json`; `check:new-resource` did not do that. Desired: a required check does not pass silently | n/a |
| A template update in an app that drops `check:app-init` | the owner runs `scripts/github-ruleset.sh` again (step in `docs/nieuwe-app.md`) | n/a |
| Gate in the copy hangs | `timeout-minutes: 20` of the job; cleanup through the signal handler | n/a |

## Also affects

- Build PR 1: `scripts/kit/check-new-resource.mjs` (init step in the template, messages), `scripts/kit/check-app-init.mjs` (`draaiProef` with `genereer`), `scripts/kit/trial-copy-core.mjs` (`CHECKNAMEN`, fallback name), `.claude/decisions.json` and `scripts/github-ruleset.sh` (`check:app-init` removed), `docs/nieuwe-app.md` (two enumerations, plus the step "draai de ruleset opnieuw als een template-update een verplichte check schrapt"), `.github/workflows/ci.yml` (comment in line 1 and at the job `new-resource`).
- Build PR 2: job `app-init` out of `ci.yml`, script `check:app-init` out of `package.json`, the CLI entry of `check-app-init.mjs`.
- Tests (existing ones changed because this spec changes the behaviour, with the reason in the PR): `test/scripts/check-app-init.test.ts` (withdrawn) (messages; the criteria on job and required check become AC-9 and AC-10 here), `test/scripts/trial-base-fixture.ts` (`CHECK`), `test/scripts/github-ruleset.test.ts`, `test/scripts/trial-copy-core.test.ts` (one prefix). If `check-app-init.test.ts` is renamed, its key in `eslint-suppressions.json` moves along (same count).
- Revision marking (R-CI-05): ADR 0047 point 9, and in spec app-init-proef step 0, 1, 3 and 7, OV-4 and OV-5, and the criteria `app-init-proef/AC-1`, `-2`, `-5`, `-8`, `-12`, `-13`, `-15`, `-16` and `-17`. Spec app-init-proef was deleted afterwards (R-CI-06); its criteria that still apply are here as AC-2, AC-8 and AC-11 to AC-13.
- Docs: `docs/gouden-pad.md` (line about `pnpm check:new-resource`: also `app:init` in the template), `docs/operations/agent-doorloop.md` (the paragraph about `check:app-init`), `CHANGELOG.md`.

## Out of scope

- Running the suite in the copy in lanes like `gate:fast`. That can come later, given a trigger.
- Skipping based on the diff (ADR 0073, alternative 1).
- `test:db`, `ui:check` or `check:snapshot` in the copy.

## Test plan

- Unit (fixture repo, seconds): AC-7 and AC-8 in `test/scripts/one-trial-copy.test.ts`, with the generator step as a parameter, so that the fixture needs no real generator.
- AC-13: `test/scripts/trial-copy-core.test.ts` reads the imports of both scripts and imports `trial-copy-core.mjs` without side effects; `test/scripts/one-trial-copy.test.ts` does that for `run-trial.mjs`.
- AC-9 and AC-10: tests that read `ci.yml`, `package.json`, `decisions.json`, `github-ruleset.sh` and `nieuwe-app.md`.
- AC-1: result of `pnpm check:new-resource` locally and the CI job on the PR SHA (`pnpm pr:verify`), with the measured duration of the job compared with run #460.
- Negative evidence in the PR: a temporary commit with a test that requires `onderhoud`, with the red `check:new-resource` run as a link. Then revert it.

## Open questions

- **OV-1 ✅ decided**: merge into one copy, do not skip when the input is the same (owner, 2026-11-03, choice in the
  project thread; ADR 0073).
