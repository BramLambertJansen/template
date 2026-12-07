---
status: approved
namespace: dependency-achterstand
---

# Dependency updates falling behind

## Goal

An update that gets stuck is noticed at most a week after its limit: a weekly check on `main` turns red when a
Renovate PR stays open too long or has red CI (AC-9), or when Renovate cannot open an update as a PR or reports an error.

**Trigger.** PR #967 (all non-majors of one week) was red because pnpm refused one package (lefthook 2.2.2);
29 other updates waited along with it and nothing warned. Majors were partly hidden (`allowedVersions`). Owner decision
2026-11-24: every update is tested and whoever falls behind notices it. The Renovate part (majors as their own PR with label `major`,
no hidden versions except a release that pnpm's `trustPolicy` refuses, such as lefthook 2.2.2, no limit on the
number of PRs) is in `renovate.json` and R-PROV-04 (branch
`fix/renovate-lockfile-ranges`); this spec is the safeguards on top of it and is only merged after that PR, because the labels `major` and
`security` come from there.

Critical work (`.github/**`, safeguards; R-WORK-05): spec, code and tests in one PR, the owner merges.

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| workflow `dependency-achterstand` (weekly and manual, on `main`) | reads open PRs, issues and the check runs on the head of an update PR through the GitHub API, turns red with a list | write anything: no label, comment, issue or status |
| owner | sees a red run in Actions; GitHub emails them on a failed run if their notification settings allow it; merges, repairs or closes the PR with a reason | — |
| main session | runs the script locally on request (`node scripts/kit/dependency-achterstand.mjs` with `GITHUB_TOKEN` and `GITHUB_REPOSITORY`) | — |

## Data changes (with grants)

n/a — no table or migration; the check only reads the GitHub API and writes nothing.

## Routes and error codes

n/a — no API route or error code of the app; the exit codes and error messages of the script are in Reuse and UX and Acceptance criteria.

## Integration

n/a — no external service of the app; a CI workflow reading the GitHub API is template safeguards (sources under Acceptance criteria, permissions under Roles and who sees what).

## Copy the shape of

No resource from `docs/gouden-pad.md`. Rail work follows existing shapes:

- `scripts/kit/leerpunt-check.mjs` — `api()` with `fetch` to `api.github.com`, only `node:` imports, `import.meta.main`
- `.github/workflows/osv.yml` — weekly job with `permissions: read-all`, runner, `timeout-minutes`, checkout without
  credentials, mise for node
- `test/rails/leerpunt-workflow.test.ts` — workflow tests on text

## Reuse and UX

No screen. Output in the job log, in Dutch, one line per finding:

- PR: `#<nr> <titel>: <d> dagen open, grens <g> (<soort>)` with kind `niet-major`, `beveiliging` or `major`.
- Renovate error: `Renovate meldt een fout: <issuetitel> (#<nr>)`.
- Dashboard: `Dependency Dashboard (#<nr>): sectie <kop> (<n> regel(s))`, with the heading as in the issue.
- Red ends with: `Achterstand in dependency-updates: <n> bevinding(en). Merge, repareer of sluit de PR met een reden.`
- Green: `Geen achterstand: <n> open update-PR(’s), alle binnen de grens.` (literally so for 0 and 1 too)
- Error: `GitHub-API: <pad>: HTTP <status>`, `GitHub-API: <pad>: <foutmelding>` or `<NAAM> ontbreekt`.

## Acceptance criteria

Sources: `GET repos/<repo>/pulls?state=open&per_page=100&page=<p>` and `GET repos/<repo>/issues?state=open&per_page=100&page=<p>`
(elements with a field `pull_request` skipped), at most 10 pages per source; per update PR also
`GET repos/<repo>/commits/<head.sha>/check-runs?per_page=100&page=<p>` (the default filter `latest`: per check only the
last run; the field `check_runs`, at most 10 pages). An update PR is an open PR whose
head branch starts with `renovate/` and that comes from `GITHUB_REPOSITORY` itself (`head.repo.full_name`). A Renovate issue has
author `renovate[bot]`. Age: `floor((nu − created_at) / 86 400 000)` in whole days, UTC; report when age > limit.
Limit: 7 with label `security`, otherwise 60 with label `major`, otherwise 14. Exit codes: 0 green, 1 red (findings), 2 error.

- **dependency-achterstand/AC-1** — Given an update PR without label `security` or `major` of 15 days and a second one of
  14 days, when the check runs, then it reports only the first as `niet-major` with limit 14 and ends with
  exit code 1. Test: `test/scripts/dependency-achterstand.test.ts`
- **dependency-achterstand/AC-2** — Given an update PR with label `security` of 8 days, when the check runs, then it
  reports it as `beveiliging` with limit 7; also when the PR has label `major` as well. Test:
  `test/scripts/dependency-achterstand.test.ts`
- **dependency-achterstand/AC-3** — Given an update PR with label `major` of 61 days and a second one of 60 days, when
  the check runs, then it reports only the first as `major` with limit 60. Test:
  `test/scripts/dependency-achterstand.test.ts`
- **dependency-achterstand/AC-4** — Given an open Renovate issue with a title that starts with `Action Required`, when the
  check runs, then it reports a Renovate error and ends with exit code 1; the same issue from another author does not count.
  Test: `test/scripts/dependency-achterstand.test.ts`
- **dependency-achterstand/AC-5** — Given the Renovate issue `Dependency Dashboard` with a heading `## Errored`,
  `## Rate-Limited`, `## Pending Approval` or `## Repository Problems` (case-insensitive), when the check runs, then it reports
  one finding per heading with the number of list lines (starting with `-`, also `- [ ]` and `- WARN: …`) below it; headings such as `## Awaiting Schedule`, `## Open` and
  `## PR Edited (Blocked)` do not count. Test: `test/scripts/dependency-achterstand.test.ts`
- **dependency-achterstand/AC-6** — Given only update PRs within their limit, PRs from another branch or from a fork
  with head branch `renovate/x` (regardless of age) and no Renovate finding, when the check runs, then it ends with
  exit code 0 and the green line with the number of update PRs. Test: `test/scripts/dependency-achterstand.test.ts`
- **dependency-achterstand/AC-7** — Given a response that is not 2xx, a `fetch` that throws, a response that is not a
  valid JSON list, a missing `GITHUB_TOKEN` or `GITHUB_REPOSITORY`, or a tenth page with exactly 100
  elements (more than 10 pages, like `alleComments` in `scripts/kit/leerpunt-check.mjs`), when the check
  runs, then it ends with exit code 2 and the error line; it never turns green without data it has read. Test:
  `test/scripts/dependency-achterstand.test.ts`
- **dependency-achterstand/AC-8** — The workflow runs only on `schedule` (Tuesday 06:23 UTC, after the Renovate run of
  Monday morning) and `workflow_dispatch`, not on PR or push; has `permissions: read-all` and no permissions per job; checkout
  with `persist-credentials: false`; the token is explicitly only in the step that runs the script; the script does only `GET`. Test:
  `test/rails/dependency-achterstand-workflow.test.ts`
- **dependency-achterstand/AC-9** — Given an update PR (within or beyond its limit) with, on the head commit, a
  check run with `conclusion` `failure`, `timed_out`, `cancelled` or `action_required`, when the check runs, then it
  reports `#<nr> <titel>: CI rood (<checknaam>)` with the alphabetically first red check, next to any age report
  (so two lines for a PR that is too old and red), and ends with exit code 1; a PR with only successful,
  skipped, neutral or running checks gives no CI report; a non-2xx response on the check runs is exit code 2
  (AC-7). Added by spec `toolchain-bewaking` (owner decision 2026-11-25). Test:
  `test/scripts/dependency-achterstand.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| PR with label `security` and `major` | limit 7 (security takes precedence) | — |
| Renovate PR that the owner edited by hand | counts as an update PR by age | — |
| Deliberately skipped version | the owner closes the PR with a reason; closed PRs do not count | — |
| Repo without Renovate | green, 0 update PRs | — |
| Update PR with red CI | reported as `CI rood`, also within the limit (AC-9; was: only by age) | — |

## Also affects

- `renovate.json` (other PR): `prConcurrentLimit: 0` and `prHourlyLimit: 0`, so that open majors never hold back another
  update; AC-5 is the safety net.
- `docs/framework.md` R-SEC-06: the weekly backlog check next to CodeQL and osv-scanner.
- No required check (R-CI-01): does not run on PRs. `test/scripts/github-ruleset.test.ts` (`NIET_VERPLICHT`) gets the
  job `dependency-achterstand`, with the reason in the PR (R-TEST-02).

## Out of scope

- Writing an issue or label itself (requires write permissions).
- Measuring the age of a release against the registry (Renovate does that with `minimumReleaseAge`).
- pnpm 12 (#970): its own decision.
- The runner text `ubuntu-24.04` in R-CI-01 versus `ubuntu-26.04` in the workflows (#969): separate.

## Test plan

- Unit: the assessment is a pure function over PRs, issues and `nu`; the API layer gets a fake `fetch`.
- Rails: workflow text like `test/rails/leerpunt-workflow.test.ts`.
- After the merge: the owner starts the workflow once with `workflow_dispatch`, sees the result and checks whether GitHub emails them on
  a red run (Settings → Notifications → Actions). GitHub disables scheduled workflows in a public repo after 60
  days without activity in the repo; not an issue for this repo.

## Open questions

- **OV-1 ✅ decided** — Signal through a red scheduled run instead of an issue: read-only fits R-SEC-06
  (`permissions: read-all`); the owner chose the weekly check on 2026-11-24.
- **OV-2 ✅ decided** — Limits 14 / 7 / 60 days: proposed to the owner 2026-11-24, approval ("werk uit").
- **OV-3 ✅ decided** — Updates that Renovate does not open as a PR (limit, waiting for approval): limits off in
  `renovate.json` and the dashboard headings as a safety net (spec review B1), within the owner decision "niets mag ongemerkt
  blijven hangen".
