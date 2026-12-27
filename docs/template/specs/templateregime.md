---
status: approved
namespace: templateregime
---

# Template regime

## Goal

GitHub guards who decides (GitHub App, `CODEOWNERS` from the path table, ruleset), after which the own document safeguards
disappear and template documents move to `docs/template/` (ADR 0089).

## Roles and who sees what

The agent works as a GitHub App; the owner approves on paths of a code owner and activates the App and the ruleset. The
architect and the main session write ADRs and specs.

## Data changes (with grants)

n/a — scripts, workflow, path table, `CODEOWNERS`, tests and docs.

## Routes and error codes

n/a — no API route.

## Integration

n/a — GitHub is the existing host, no new integration of the app.

## Copy the shape of

- `scripts/kit/check-core.mjs` — `coreTree` and `commitFout` as the shape for the second zone.

## Reuse and UX

n/a — no UI.

## Acceptance criteria

Step 2 = build of ADR 0089 points 2 and 3 with activation; step 3 = removal of point 5; step 4 = move.

- **templateregime/AC-1** — Withdrawn by ADR 0093 point 1 (no App, no token). Was: Token: the owner creates an installation token of at most one hour with
  `scripts/kit/agent-token.mjs` (withdrawn) from `main`, outside the sandbox (ADR 0089 Revised 2026-11-17), and the agent passes it per command (`GH_TOKEN` before a
  literal `gh` or `git push` command, read from a file, never literally in the command); the key of the App is on a path
  that the sandbox does not let it read.
- **templateregime/AC-2** — Changed by ADR 0093 point 2 (spec agent-samenvoegen AC-5): the script no longer requires a review by
  a code owner and the option `--bypass-beheerder` no longer exists; the tests with this AC id test that. The rest
  still holds. Was: Step 2, ruleset script: requires a review by a code owner with zero required approvals, dismisses an
  approval on a new push, does not require an up-to-date branch, and requires exactly `requiredChecks` (also `check-core`,
  `leerpunt-bewijs` until spec leerpunt-bewijs-weg, `codeql (javascript-typescript)` and, until step 3, `document-status`). Without the option `--bypass-beheerder`
  `bypass_actors` is empty; the owner uses that option only after AC-6. The test is red on a missing or extra check, on
  a bypass without the option, when the App is in it and on a `bypass_mode` other than `pull_request`.
  Evidence after activation: the owner reads the ruleset with `gh api` and puts the output in the PR.
  Test: `test/scripts/github-ruleset-templateregime.test.ts`
- **templateregime/AC-3** — Step 2, `CODEOWNERS`: first `* @<eigenaar>`, then every glob with decision `agent` without an owner
  (now `/src/`, `/docs/` and `/CHANGELOG.md`), then every glob with a decision other than `agent`, with a leading `/` for a glob without `**/`. The path table has rows
  with decision `eigenaar` for `docs/template/**`, `**/CLAUDE*.md`, `**/AGENTS*.md`, `**/.*`, `**/.*/**`, `**/*.config.*`,
  `**/package.json` and `**/tsconfig*.json`. The test computes with "last matching pattern wins" over all tracked paths plus
  `db/migrations/x.sql` (example), `docs/template/adr/x.md` and `src/x/CLAUDE.md` (example), and is red if a path gets an owner other than
  the decision in the path table. On activation GitHub reports no errors in `CODEOWNERS` (evidence: owner, in the PR).
  Test: `test/rails/codeowners-templateregime.test.ts`
- **templateregime/AC-4** — Withdrawn by ADR 0103 (process evidence; the App is gone through ADR 0093). Was: Trial, path of a code owner: delivered on 2026-11-12. PR #695 of the App
  (`scripts/proef-app-beschermd.md` (withdrawn)) was blocked with all checks green, mergeable after approval by the owner, and blocked
  again after a new commit by the App. Repeated after step 2 with the real `CODEOWNERS` on `docs/template/adr/`.
- **templateregime/AC-5** — Withdrawn by ADR 0103 (process evidence; the App is gone through ADR 0093). Was: Trial, no path of a code owner: delivered on 2026-11-12. PR #694 of the App
  (`docs/proef-app-vrij.md`) was mergeable without review as soon as the mandatory checks were green. Repeated after step 2.
- **templateregime/AC-6** — Withdrawn by ADR 0093 point 1 (the agent works under the owner's account). Was:
  Identity, not yet proven: in the agent session reading `~/.config/gh/` fails,
  `git credential fill` for github.com yields nothing, `GH_TOKEN`, `GITHUB_TOKEN` and `SSH_AUTH_SOCK` are missing from the session environment, and the author of
  push and PR shows the App. Evidence: a sandbox test per point plus the output in a PR, confirmed by the owner. The bypass and
  ADR 0089 point 9 start only after this AC; step 3 does not depend on it.
- **templateregime/AC-7** — Changed by ADR 0100 (point 4: that the scripts, jobs and exports of the document safeguards are gone was shown in the
  PR that removed them): `.github/workflows/guard.yml` has only the job `check-core`; `document-status` is not in `requiredChecks`, and the ruleset
  stays in step with the workflows; `pnpm pr:merge` does not judge the size of a PR (the rest of
  the removed content check, the path check, is back: that part is withdrawn by ADR 0093 point 3, spec agent-samenvoegen) and keeps head SHA, green checks and the mode `merge` from `.claude/gates.json`.
  Test: `test/scripts/guard-workflow.test.ts`, `test/scripts/github-ruleset.test.ts`,
  `test/scripts/pr-merge-omvang-steekproef.test.ts`, `test/scripts/pr-merge.test.ts`

  | Part | Taken over by |
  |---|---|
  | A4 with revision route, archive, living spec, AC ids, decision PR, lanes | approval on `docs/adr/**`, `docs/specs/**`, `docs/template/**` |
  | build evidence of `gebouwd` | the merge with mandatory checks; `check:roadmap` checks the form |
  | content check of the agent merge on self-loading files | `CODEOWNERS` rows from AC-3 |
  | spec before code, removing or skipping test cases, unknown paths, binary files | approval on test paths and gates; otherwise convention |
  | routes and permissions outside `src/shared/contracts/` and `permissions.ts` | convention R-WORK-09, checked by the reviewer |
  | head of main in the PR | nothing: accepted risk, the CI on main catches it |
  | `merge: eigenaar` | the owner sets one required approval if needed |

- **templateregime/AC-8** — `check-core` guards `src/core` and `docs/template` each as a zone (`coreTree`, `coreBron`,
  `oudereCore`, `commitFout` and messages per zone): an app PR that changes `docs/template/` outside a trusted template merge
  fails with the zone in the message. Test: `test/rails/check-core-zones.test.ts`
- **templateregime/AC-9** — `check-docs` checks in `docs/adr/`, `docs/specs/`, `docs/template/adr/` and `docs/template/specs/`:
  links, status words, unique numbers per directory, heading number equal to file number, AC→test and the heading checks for specs
  and in the two template folders no document with status `vervallen` or `vervangen door NNNN` (spec vervallen-documenten-weg).
  `adrHerzienViolations` and the archive name rule disappear in step 3; the series 0001–0099 / 0100+ is no longer stated anywhere.
  Test: `test/rails/adr-per-map.test.ts`
- **templateregime/AC-10** — Step 2, role gate: the write access of the architect covers `docs/template/adr/**` and
  `docs/template/specs/**` (also in `SCHRIJFRECHT_VRIJ`); `check-docs` is green on the consistency with the path table. The A4 and
  identity rules of the role gate stay until ADR 0089 point 9.
  Test: `test/rails/check-docs-schrijfrecht-template.test.ts`
- **templateregime/AC-11** — Step 4: under `docs/adr/` there is only `_template.md`, under `docs/specs/` only `_template.md` and `_mini.md`; no
  `archief/`; every moved document is under the same name in `docs/template/`; `check-docs` is green; `feiten.mjs adr` and
  `specs` show two lists with a heading per directory, app first. Test: `test/scripts/feiten-per-map.test.ts`
- **templateregime/AC-12** — Withdrawn by ADR 0103 (process evidence; App and code-owner review gone through ADR 0093 points 1 and 2). Was: Docs, review point per place: `docs/framework.md` (opening, §8 with the heading "Enforced by", §10,
  R-PROV-01, R-WORK-05 to R-WORK-09, R-WORK-12, R-WORK-23, R-WORK-24, R-CI-01, R-CI-04 to R-CI-08, R-REPO-01,
  R-REPO-02 with the bypass, R-REPO-05, R-ROLE-10, R-ARCH-07), `AGENTS.md`, `CLAUDE.md`, `docs/operations/agent-doorloop.md`, the
  skill `opleveren`, `.claude/agents/architect.md` and `docs/nieuwe-app.md`. The latter and the step for template updates read
  the ruleset of the app before the merge and name: the App on the app repo, the handle from `goedkeurders` in `CODEOWNERS`, an
  installation with `issues: write` on the template repo for lessons, and the paid plan for a ruleset on a
  private repo.
- **templateregime/AC-13** — Withdrawn by ADR 0100 (point 4: a finished removal is shown in its own PR). Was: Step 3 removes the tests from "Also affects" that only test removed code, and from the mixed
  tests only those cases; the list with reasons is in the PR (owner approval through this spec, R-TEST-02).
  Test: `test/scripts/schrap-documentbewaking-templateregime.test.ts` (withdrawn)
- **templateregime/AC-14** — Withdrawn by ADR 0093 point 5 (the boundary check is gone; the merge script decides on the
  path table, spec agent-samenvoegen). Was: The merge script of the main session (`scripts/kit/pr-merge.mjs`, `beoordeelMerge`) merges only if
  GitHub really guards the boundary of ADR 0089 point 2 for whoever runs the script. After the mode check (the mode `eigenaar` still stops
  first) it reads through the API, every call caught:
  1. `repos/<repo>/rules/branches/main` (all pages, also rules from an organization ruleset) and requires at least one rule of
     type `pull_request` with `parameters.require_code_owner_review` equal to `true`; a rule without `parameters` counts as `false`;
  2. per `ruleset_id` of such a rule `repos/<repo>/rulesets/<id>` and requires `current_user_can_bypass` equal to `"never"`
     (at least one such ruleset is enough; an answer without that field counts as unreadable);
  3. `repos/<repo>/codeowners/errors?ref=<sha van main>` and requires an empty list `errors`.
  The reasons are added to the existing list (no early return); every reason means no merge (fail-closed):
  "de ruleset op main bewaakt geen review van een code-eigenaar: de eigenaar merget" (1), "wie dit script draait kan de ruleset
  passeren: de eigenaar merget" (2), "`CODEOWNERS` op main heeft fouten" (3), and "de ruleset of `CODEOWNERS` op main is niet te
  lezen: de eigenaar merget" on an unreadable answer, a 404 or an invalid shape. Classic branch protection without a ruleset
  does not count: the rules API does not show it, so the script refuses (deliberately). Review finding A2 (2026-11-17): without this check
  the main session in an app without a ruleset (private repo without Pro, or before phase 6) also merges `src/core`, migrations or hooks.

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| PR touches only paths with decision `agent` | the main session merges after green checks (spec agent-samenvoegen) | n/a |
| PR touches `src/x/CLAUDE.md` (example) or a `.` file | the owner merges (spec agent-samenvoegen AC-1) | n/a |

The edge cases at AC-6 and AC-14 (bypass, repo without a ruleset, unreadable rules API, `CODEOWNERS` with errors or absent,
classic branch protection) are withdrawn by ADR 0093; the old rows are in git.

## Also affects

- Step 2: `.claude/gates.json` (rows), `.github/CODEOWNERS`, `scripts/github-ruleset.sh`, `scripts/kit/check-docs.mjs`,
  `rails/hooks/lib/padtabel.mjs`, `scripts/kit/check-core.mjs`.
- Step 3 removes: `scripts/kit/check-document-status.mjs` (withdrawn), `lane.mjs`, `diff-guard.mjs`, `agent-merge.mjs`,
  `document-status-lokaal.mjs`, `functional-ui-status.mjs`, `adr-herzien.mjs`, the content check in `pr-merge.mjs`, three jobs in
  `.github/workflows/guard.yml`; adjusts: `.claude/decisions.json` (`document-status` gone) and `lefthook.yml`.
  `rails/hooks/lib/document-state.mjs` keeps what `check-docs` and the role gate (until point 9) use (`pnpm docs:status` is
  withdrawn by ADR 0095).
- Stay: `scripts/kit/document-status.mjs` (withdrawn), through ADR 0095; `status-git.mjs`, `github-evidence.mjs`, `rails/hooks/lib/built-evidence.mjs`,
  `scripts/kit/leerpunt.mjs`, `scripts/kit/leerpunt-bewijs.mjs` (withdrawn).
- Tests that disappear, only disappearing code: `test/rails/` `agent-merge`, `agent-merge-bytegrens`, `agent-merge-omvang`,
  `diff-guard`, `diff-guard-bytegrens`, `diff-guard-risico`, `lane`, `lane-security`, `lane-status`, `lane-status-a4`,
  `functional-ui-status`, `document-status-lokaal-config`, `archief-guard`, `specarchief-guard`, `spec-en-bouw`,
  `bouwvorm-levende-spec`, `bouwvorm-review`, `gate-label-weg`, `adr-herzien`; `test/hooks/` `adr-statusregel`,
  `beslisroute-review`, `taakmandaat-weg`, `mandate-follow-up-ci`, `mandate-follow-up-status`, `follow-up-kit.ts`;
  `test/scripts/` `document-status-lokaal`, `pr-merge-bytegrens`, `pr-merge-omvang-steekproef`; `test/docs/`
  `agent-merge-bytegrens-docs`.
- Mixed, only those cases: `test/rails/` `bouwvorm-na-merge`, `gebouwd-na-merge`, `gebouwd-na-merge-git`,
  `check-roadmap-bewijsvorm`, `document-integrity`, `roadmap-adr-archief`, `roadmap-archive-protection`,
  `mandate-follow-up-docs`, `padtabel`, `padtabel-gelijkwaardig`, `samenhang-checks-rollen`, `guard-imports`; `test/hooks/`
  `bouwvorm-docs-status`, `bouwvorm-vervolgbouw`, `authority-git`, `rolhek-pr-merge`; `test/scripts/` `guard-workflow`,
  `github-ruleset`, `pr-merge`, `pr-merge-padtabel`, `feiten-adr-history`, `feiten-archief`, `leerlus-herzien`,
  `leerpunt-bewijs`; `test/docs/` `geen-externe-review-docs`. Step 3 confirms the classification per file.
- Not: `check:migrations`, `check:secdef`, `test:db`, `test/security/resources.ts`, permission tests.

## Out of scope

The identity rules of the role gate (ADR 0089 point 9); the effect check is gone with ADR 0091.

## Test plan

Tests first (R-PRIN-04). AC-2, AC-3, AC-8, AC-9 and AC-10 as unit tests, red first; AC-6 with sandbox tests. AC-4 and
AC-5 with trial PRs (delivered, repeated after step 2). AC-7 and AC-13 in step 3 with `pnpm ratchet` and `pnpm gate:fast` green.
AC-11 in step 4. AC-14 as unit tests with a fake API in a new test file (`test/scripts/merge-ruleset.test.ts` (withdrawn)), red
first, with every edge case from the table. The `goed()` world of `test/scripts/pr-merge.test.ts`, `pr-merge-omvang-steekproef.test.ts`,
`pr-merge-padtabel.test.ts` and `schrap-documentbewaking-templateregime.test.ts` gets the answers on `rules/branches/main`
(a rule `pull_request` with `require_code_owner_review: true` and a `ruleset_id`), `rulesets/<id>`
(`current_user_can_bypass: "never"`) and `codeowners/errors?ref=<main>` (`{ errors: [] }`); beyond that those tests do not change
(behavior change through this spec, R-TEST-02, reason in the PR). Also affects: `docs/framework.md` R-REPO-01 (the list of
merge conditions), ADR 0069 point 3 (`Herzien:` line), the header comment of `scripts/kit/pr-merge.mjs`, `docs/nieuwe-app.md`
phase 6 ("`pnpm pr:merge` refuses if the ruleset does not require a review by a code owner, whoever merges can bypass it, or
`CODEOWNERS` has errors (templateregime AC-14); nothing checks whether the rest of the ruleset stays in place: `check-github`
does not exist yet (roadmap ST-01)"), `docs/template-changelog.md`.

## Open questions

None.
