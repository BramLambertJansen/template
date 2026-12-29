---
status: approved # proposed | approved | withdrawn — the architect or the main session sets the status in the proposal, the owner's merge is the decision (ADR 0046); built follows from the AC coverage (ADR 0104)
namespace: leerpunt-bewijs-weg
---

# Lesson-evidence job removed

## Goal

The CI job `leerpunt-bewijs` is gone with its workflow, script, helpers and required check, so every PR runs one job less
(framework-refactor plan, stage D, cleanup candidate 3; ticket 27). The section `## Lesson` with its evidence line stays.

V5 (`docs/vision.md`), measured over all 1,870 runs since 2026-11-04 (1,875 job attempts, 44 failed):

- The job ran a lesson's test on 73 branches. It never found a test that also passes on the old code.
- 12 branches were red only because the test failed on the base through a load or other non-assertion error. The 11 repairs
  that could be inspected mainly changed the shape of the test. The one test that was red on the head was also red in
  `gate:fast`.
- 11 failures were errors in the PR text. In 3 PRs the closing link was missing: useful, and now lost. The other failures
  were setup faults.
- **Lost:** nothing else in CI runs a lesson's test on the old code, `early-tests` included, and nothing checks the lesson
  lines on a PR. Whether the job prevented weak tests by being there could not be measured.

Owner decision (2026-12-22, option "Verwijderen"): the proof on old code lapses; the rule that a PR names evidence stays;
the owner takes the check out of the required checks on GitHub at the merge. The decision is recorded in
[ADR 0078](../adr/0078-leerlus-met-bewijs.md) points 1 and 2.

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| author of a lesson fix | sees the test fail on the old code (a convention, as before the build of any fix) and writes the evidence line | — |
| reviewer | reads the test and the evidence line | — |
| owner | applies the ruleset from the branch and then merges on GitHub (Landing order) | merge first: every PR then waits for a check that never reports |

No app role or permission changes, and no new check or process step.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route.

## Integration

n/a — no external service. The required checks in the GitHub ruleset change through the existing `scripts/github-ruleset.sh`.

## Copy the shape of

- `test/hooks/effect-test-gone.test.ts` — the shape of a removal test: a list of removed paths, and the modules that stay are
  imported and inspected.
- `docs/template/specs/schaduwmodus-weg.md` — the previous removal in this stage.

## Reuse and UX

- Existing components: n/a — no UI.
- States per screen: n/a — no UI.
- All visible text verbatim: no new output. The evidence lines in `.github/pull_request_template.md` do not change.
- Focus order and keyboard: n/a — no UI.

### Landing order (binding)

One PR. The check is required in the ruleset and the PR deletes its own workflow, so the job never reports on this PR.

1. All other required checks are green on the head SHA. `pnpm pr:verify <nr>` reads `requiredChecks` from `main`, so it still
   reports `leerpunt-bewijs: missing` and never turns green (so no `--watch`). That is the only accepted gap, and the PR body
   says so.
2. The owner runs `scripts/github-ruleset.sh <owner>/<repo>` from a checkout of the branch. The script reads the
   `.claude/decisions.json` next to it, so the ruleset gets the nine checks.
3. The owner merges on GitHub, right after step 2.

Between 2 and 3 the job still runs on other PRs but does not block them. If the PR is not merged after all, the owner runs
the script again from `main`.

Spec [een-proefkopie](een-proefkopie.md) step 7 used two PRs, so that `pr:verify` and `pr:merge` stayed green on each. That is
not needed here: `pnpm pr:merge` refuses this PR in any order (`.github/`, deleted tests and floor files,
agent-samenvoegen/AC-14), so the owner merges on GitHub, where only the ruleset counts. A second PR would only keep the job
running for one more round.

## Acceptance criteria

- **leerpunt-bewijs-weg/AC-1** — Withdrawn by ADR 0100 (point 4: a finished removal is shown in its own PR). Was: Given the repo after the build, when you look for `.github/workflows/leerpunt-bewijs.yml` (withdrawn),
  `scripts/kit/leerpunt-bewijs.mjs` (withdrawn), `test/scripts/leerpunt-bewijs.test.ts` (withdrawn),
  `test/scripts/leerpunt-koppeling.test.ts` (withdrawn) and `test/scripts/leerpunt-laadfout.test.ts` (withdrawn), then none
  of them exists, and no file in `.github/workflows/` has a job `leerpunt-bewijs`. Test:
  `test/rails/leerpunt-bewijs-weg.test.ts` (withdrawn)
- **leerpunt-bewijs-weg/AC-2** — Withdrawn by ADR 0100 (point 4: the four lists stay equal through vereiste-checks/AC-1 and `test/scripts/github-ruleset.test.ts`). Was: Given `requiredChecks` in `.claude/decisions.json`, `vereisteChecks` in
  `scripts/kit/gates.mjs`, the payload of `scripts/github-ruleset.sh` and the list in `docs/operations/template-app.md`, when you read
  them, then each holds the same nine checks, without `leerpunt-bewijs`. Test: `test/rails/leerpunt-bewijs-weg.test.ts` (withdrawn),
  `test/rails/required-checks.test.ts`, `test/scripts/github-ruleset.test.ts`
- **leerpunt-bewijs-weg/AC-3** — Withdrawn by ADR 0100 (point 4: a finished removal is shown in its own PR). Was: Given the module `scripts/kit/leerpunt.mjs`, when you import it, then it has no export
  `bewijsPlan`, `regelFout`, `scenarioFout`, `soortBewijs`, `plekVan`, `leesVitest`, `metExit`, `runOordeel`, `typeUitslag`,
  `TYPE_LAADFOUT`, `TEKSTTREDEN` or `TEKSTPADEN`, and `leesLeerpuntSectie` returns per line only `{ nummer }`. Test:
  `test/rails/leerpunt-bewijs-weg.test.ts` (withdrawn)
- **leerpunt-bewijs-weg/AC-4** — Given a closed lesson, when `leerpunt-check` judges it, then it behaves as before:
  a merged PR with a line for that number in `## Leerpunt` or `## Lesson` counts as `bewijs` for every evidence form (test
  path, `no test:`, `metrics:`, `baseline:`, `no baseline:`, in both languages); a line without `step …; evidence …`, or
  after the next `## ` heading, does not count, and a `### ` block does not end the section; a GraphQL response with
  `errors` or without the asked data throws instead of counting as "no PR". Test: `test/scripts/lesson-check.test.ts`
- **leerpunt-bewijs-weg/AC-5** — Withdrawn by ADR 0100 (point 4: a finished removal is shown in its own PR). Was: Changed by retro/AC-14: `evidence <test path>` is only in the PR template, no longer in step 8. The rest stays: Given R-WORK-13 in `docs/framework.md`, step 8 of `.claude/skills/opleveren/SKILL.md` (withdrawn) and
  `docs/operations/gedragsbaseline.md`, when you read them, then none names `leerpunt-bewijs`; R-WORK-13 still names
  `## Leerpunt`, `baseline:`, 0078 and 0107, and step 8 and `.github/pull_request_template.md` still name `## Lesson` with
  `evidence <test path>`. Test: `test/rails/leerpunt-bewijs-weg.test.ts` (withdrawn)
- **leerpunt-bewijs-weg/AC-6** — Withdrawn by ADR 0100 (point 4: a finished removal is shown in its own PR). Was: Given `rails/hooks/lib/bilingual.mjs` and `.kit/rename-map.json`, when you read them, then
  the word table has no concept `lessonEvidenceSubcommands`, `lessonEvidence` or `lessonScenario` (no reader is left), and
  the map has no `subcommand` entry `voorbereiden`, `basis` or `draai`. `lessonSection` and `lessonPlace` stay. Test:
  `test/rails/leerpunt-bewijs-weg.test.ts` (withdrawn)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A PR has a lesson line but no closing link | Nothing reports it. The issue stays open, and the main session closes it with `opgelost: #<nr>` (leerlus-bewijs/AC-20) | n/a |
| A PR closes a lesson without a lesson line | Nothing on the PR. After closing, `leerpunt-check` sets `leerpunt-zonder-bewijs`, as today | n/a |
| A branch from before the merge | GitHub runs the workflows of the merge with `main`, so the job no longer starts, and it is not required | n/a |
| An app takes over this version | The update PR also deletes the workflow, so the app's owner applies the ruleset from the update branch before the merge (`docs/nieuwe-app.md`, template update) | n/a |

## Also affects

- `scripts/kit/leerpunt.mjs`: besides the exports of AC-3 their private helpers and constants go (test, metrics, baseline and
  scenario rules). `graphqlData`, `lijst`, `veld`, `LADDER`, `PLEKKEN` and everything for the issue check stay.
  `scripts/kit/leerpunt-check.mjs` and `.github/workflows/leerpunt.yml` do not change.
- Rulebook and docs, in the build:
  - R-WORK-13: "(job `leerpunt-bewijs`)" becomes the convention: the test fails on the old code, seen by its author and read
    by the reviewer. No R-id goes, so `docs/normen-vervallen.md` does not change.
  - `opleveren` step 8 says the same. Only the main session can write it, with Edit and the owner's approval.
  - `docs/operations/gedragsbaseline.md`; `docs/nieuwe-app.md` (both lists, and the template-update step: a check that goes
    together with its job is taken out of the ruleset before the merge, not after); `docs/english-conversion.md` and
    `docs/glossary.md` (the script, the rename to `lesson-evidence` and the subcommands).
  - A changelog fragment in `docs/template-changelog.d/` for apps, with the ruleset step.
- ADRs, in this PR: 0078 points 1 and 2 carry the decision; 0081, 0089, 0107, 0109 and 0116 get a `Revised:` line (R-CI-05).
  There is no new ADR: this withdraws part of an existing decision, and R-CI-05 lets a template PR rewrite it.
- Withdrawn ACs, by ADR 0078: `leerlus-bewijs/AC-1` to `AC-4`, `gedragsbaseline/AC-1` to `AC-5`, `leerlus-herzien/AC-3` and
  `AC-4`. Rewritten in place: `leerlus-bewijs/AC-7` (only `leerpunt.yml`). In the proposed English-conversion specs:
  `english-conversion-expand/AC-19` and `AC-21` (with the word list of its parts G and H), and `english-conversion-strings/AC-33`.
- Tests, each changed only as far as the removal forces, with this spec as the reason (R-TEST-02). The owner decision covers
  the removed cases:
  - Before `test/scripts/leerpunt-bewijs.test.ts` (withdrawn) goes, its cases for `graphqlData` and for the bounds of the
    section move to `test/scripts/lesson-check.test.ts` (AC-4). Nothing else covers them.
  - `test/rails/lesson-workflow.test.ts`: the evidence-job cases go. The cases for `leerpunt.yml` stay, and those
    titled `leerlus-bewijs/AC-3` become `AC-7`.
  - `test/rails/required-checks.test.ts`, `test/scripts/github-ruleset.test.ts`,
    `test/scripts/github-ruleset-template-regime.test.ts`, `test/scripts/schrap-documentbewaking-templateregime.test.ts` (withdrawn):
    the check name.
  - `test/scripts/learning-loop-revised.test.ts` (AC-3 and AC-4), `test/scripts/english-strings-z.test.ts` (withdrawn),
    `test/scripts/expand-github.test.ts` (the AC-21 cases, and the `plekVan`, `bewijsPlan` and `scenarioFout` cases and calls
    under its other ACs), `test/scripts/expand-cli.test.ts`: the removed functions and subcommands.
  - Comments in `test/support/absence.ts`, `test/support/negative-table.ts` and their two test files that call the job live. Comments elsewhere
    that explain why a test has its shape stay.
- English-conversion data: the rows in `.kit/parser-keywords.json` for the removed script and for literals that leave
  `leerpunt.mjs` and `bilingual.mjs`, and the three entries in `.kit/rename-map.json`. Its tests and fixtures change only
  where a test turns red; a trial removal on a copy (2026-12-22) gave these:
  - through the text of this PR: `test/docs/english-docs-adr-d.test.ts` (withdrawn) and `test/docs/rulebook-english.test.ts` (withdrawn) (one more
    `Revised:` line in 0078, 0081 and 0089) and `test/docs/english-docs-specs-j.test.ts` (withdrawn) (withdrawn ACs in its `built` lists);
  - through the removal: `test/scripts/english-comments-i.test.ts` (withdrawn), `-q` and `-v`, `test/scripts/english-strings-i.test.ts` (withdrawn),
    `-q` and `-v`, and `-p` of both, for the AC ids that leave `lesson-workflow.test.ts`; found in the build:
    `test/scripts/english-strings-l.test.ts` (withdrawn) (words that left `bilingual.mjs`), `test/scripts/language-detector.test.ts` and
    `test/scripts/parser-keywords-forms.test.ts` (words only the removed parser held). The fixture fields `removed` and
    `droppedAcIds` (schaduwmodus-weg/AC-9) fit here; the comment suites `-q` and `-v` now read `removed` too.

  The rest of that data is ticket 25.
- Floor: `.kit/floor.json` does not change. No floor title names the job. Two floor files change outside their titles:
  `test/rails/required-checks.test.ts` and `test/scripts/github-ruleset.test.ts`.

## Out of scope

- The issue check, its labels, the closing routes and the evidence forms.
- Any replacement: no other check, warning or process step for the proof on old code or the closing link.
- The retro that replaces step 8 of `opleveren` (P7).
- Frozen history: changelog entries, ADR context and spec text about builds that are done.

## Test plan

- Risk work (R-WORK-04): the tester first writes `test/rails/leerpunt-bewijs-weg.test.ts` (withdrawn) (red). The main session changes and
  deletes the existing tests and fixtures (R-TEST-02). The developer removes the code. Then `pnpm gate:fast` is green locally.
- AC-4 is a regression test: its cases are green on the old code too, except where they replace an assertion on a removed
  field.
- `pnpm check:floor` green with no `Floor-drop:` line. The PR body lists the floor test list before and after (the same).
- CI evidence on the head SHA as in Landing order step 1.

## Open questions

- **OV-1 ✅ decided** — Remove the job; the evidence line stays (owner, 2026-12-22).
