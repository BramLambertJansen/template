# 0078 — Learning loop with evidence: closing evidence, issue check and the channel as it works

Status: accepted

Revised: 2026-11-05 (#543): changed by [0081](0081-leerlus-schrappen-en-vereenvoudigen.md) points 1, 2, 3 and 8 (step Remove or simplify with metrics as closing proof, rationale in the issue check, own bucket in the pre-sorting)
Revised: 2026-11-12 (#696): by ADR 0089 points 5 and 8, point 1, the job `leerpunt-bewijs` stays; that `pnpm pr:merge` reads the description lapses as a boundary; point 2, "not agent-mergeable" at `geen test:` becomes a convention (the owner merges), no longer a check
Revised: 2026-11-16 (#744): shortened to what still applies; the point numbers are unchanged, the old text is in git
Revised: 2026-11-20: point 4, a second exception to "MCP read-only": the main session opens a PR in the cloud with
`mcp__github__create_pull_request`, because `gh pr create` does not work there (owner; spec
[cloud-pr-route](../specs/cloud-pr-route.md))
Revised: 2026-11-22: point 4, "no role gate runs in the cloud" was wrong: spec cloud-netwerkvorm (F9–F12) shows that the
role gate also refuses in a cloud session; spec cloud-pr-route (result step 0, row 6) already pointed to it
Revised: 2026-11-22: changed by [0107](0107-gedragsbaseline-voor-tekstwijzigingen.md) points 5–7, in point 2: for Skill, Path rule and AGENTS.md the evidence becomes "baseline: without <a>/3, with 3/3 (<model>)" or "no baseline: <reason>"; "no test:" stays for an integration or e2e test
Revised: 2026-11-23: changed by [0101](0101-leerpunt-bijwerken-en-sluiten.md) points 1, 2, 5 and 6, in points 4 and 5: the main session may also update a lesson (comment, title, body; labels only through MCP in the cloud) and close it as duplicate with `duplicaat van #<nr>`, which the issue check accepts as proof
Revised: 2026-11-24: changed by [0109](0109-leerpunt-sluiten-met-verwijzing.md), in points 3 and 5: the main session may also close a lesson as completed with a comment `opgelost: <verwijzing>` to proof on main
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-22: points 1 and 2, the first alternative and the consequences: the job `leerpunt-bewijs` is removed; the section `## Leerpunt` with its evidence line stays, and "red on the old code" is a convention (owner; figures and landing order in spec [leerpunt-bewijs-weg](../specs/leerpunt-bewijs-weg.md))
Revised: 2026-12-23: changed by [0125](0125-follow-a-pr-without-a-prompt.md), in point 4: a third exception, following a PR in the cloud, for the main session without a question
Revised: 2026-12-23: changed by [0125](0125-follow-a-pr-without-a-prompt.md) (decisions 5 and 6), in point 4: the third exception also covers the own check-in of the main session
Revised: 2026-12-23: changed by [0120](0120-one-github-route.md) points 4 and 8, in point 4: `create_pull_request` only while `pnpm pr:create` is refused because the branch changes a checked file; the role gate refuses every other GitHub MCP tool except the issue tools
Revised: 2026-12-23: changed by [0127](0127-stricter-learning-loop.md), in point 1: a lesson without a test or baseline is reported as "not proven yet"; in point 7: a weakness that opens a running app or its data never goes in public text; in force once tickets 61 and 69 are built
Revised: 2026-12-23: by [0120](0120-one-github-route.md) point 8 (spec [issue-leerpunt](../specs/issue-leerpunt.md)): point 4: the MCP exception for lesson issues and the `gh issue` route lapse; a lesson is written through `pnpm issue:leerpunt`, locally and in the cloud

Revised: 2026-12-23: changed by [0107](0107-gedragsbaseline-voor-tekstwijzigingen.md) points 3 to 6, in point 2: one failed run on the old text, and as many passed runs on the new text as it took to see it, instead of three and three
Revised: 2026-12-24: by [0129](0129-land-own-skills.md), point 2: for the nine skills on `ownSkills` the reviewer, not the owner, checks a `baseline:` line

Changes [0059](0059-leerlus-van-app-naar-template.md) points 1, 3, 4 and 7; adds to R-SEC-09 an exception for MCP (two since the revision of 2026-11-20, three since that of 2026-12-23).
Threshold: A3 (a new workflow with write access to issues; an exception to "MCP read-only") and A4 (an
accepted ADR changes); the revision of 2026-12-22 also A3 (a check goes). Worked out in: [spec leerlus-bewijs](../specs/leerlus-bewijs.md). Trigger: the reassessment of the
learning loop of 4 November 2026 (thread "Zelflerend systeem opnieuw beoordelen"), with the choices V1, V2, V5 and "public is fine" of
the owner.

## Context

The learning loop runs fast: 40 lessons since 27 October, 34 closed, median 0.9 day to closing. Still it does not prove that a lesson
sticks. ADR 0059 point 4 demands that a check starts with a fixture that fails on the old code, but nothing checks that at
closing; fixes of lessons themselves produced new lessons (#424 and then #432, #411 and then #444).

The channel is a convention too. The role gate restricts `gh issue create`, but 12 lessons came through the Claude GitHub app (MCP)
and 4 through Codex, where no role gate runs. In a cloud session MCP is the only write path. Four issues lack the template, and the
choice lists contain free text. Practice deviates further from 0059: 29 of the 40 lessons come from the template itself,
agents close resolved lessons (approval of the owner 3 November 2026), and "picked up" through a roadmap item counts 6 of 34.

## Decision

1. **Closing evidence.** A PR that closes a lesson (any closing keyword or any link GitHub knows, to an issue
   with label `leerpunt`) has in its description a section `## Leerpunt` with per issue the step on the ladder and the evidence:
   a test file that the PR adds or changes. That test fails on the old code on an assertion, not on a load error, and passes on
   the head; at step Type it is a type test that does not compile on the old code. This is a convention: the author has seen the
   test fail and the reviewer reads it. No CI job runs the test on the old code or reads the section on the PR.
2. **Exceptions to the closing evidence.** For the steps Skill, Padregel and `AGENTS.md`, and for an integration or e2e test,
   the evidence may be `geen test: <reden>`. Then the owner merges and checks the reason
   (convention). A lesson that is outdated without code closes with a comment
   `achterhaald: <reden>` from someone with write access to the repo, not through a PR.
3. **Issue check.** A workflow on `issues` (opened, edited, labeled, closed, reopened) and `issue_comment` tests every issue with label `leerpunt`:
   the headings and order of `.github/ISSUE_TEMPLATE/leerpunt.yml`, mandatory fields not empty, and the choice lists `Soort` and
   `Voorstel voor de plek` with a value from the template. On an error it sets the label `leerpunt-onvolledig` with one comment
   that names the errors, and removes it as soon as the issue is right. On closing without a merged PR with closing evidence and without a
   comment `achterhaald: <reden>` it sets the label `leerpunt-zonder-bewijs`. The workflow gets only `issues: write`; it
   does not close, reopen or edit issues.
4. **Who files, and how.** Lessons come from every session, in an app or in the template itself. The main session files through
   `gh issue create` (role gate R-ROLE-07 unchanged) or, where `gh` cannot write (cloud), through the MCP tool for issues, only
   to create an issue, only to the template repo and with label `leerpunt`. That is one of the exceptions to
   "MCP read-only" (R-SEC-09, R-ROLE-12); the others are following a PR and the own check-in ([0125](0125-follow-a-pr-without-a-prompt.md)) and opening a PR from the own work branch in the cloud with
   `mcp__github__create_pull_request` (spec `cloud-pr-route`). Every other MCP write action stays forbidden. The issue check from point 3 tests the
   content of lesson issues, not what the tool does otherwise. In Claude Code the role gate asks on both MCP tools (ask);
   the role gate also runs in a cloud session (spec cloud-netwerkvorm, F9–F12), although the MCP rule has not been measured separately there. A
   pass-through demands its own decision with a table test. Subagents file nothing (unchanged).
5. **Who processes.** The owner triages and sets the order, also through the weekly pre-sorting. An agent may
   pick up a lesson the owner gave an assignment for, and may close it with closing evidence (point 1) or as outdated (point 2).
   A roadmap item with `aanleiding: #nnn` is only needed for work the roadmap asks for anyway; it is no longer the measure
   for "picked up".
6. **Measuring.** "Picked up" is: closed with closing evidence or as outdated. Repeats stay `eerder: #nnn`.
7. **Public.** The template repo is public, and lessons are too, also about gaps in the role gate. The role gate is a
   safety net against agent errors, not a secret; a second, private channel makes the loop heavier without real gain.
8. **The pre-sorting lives in the repo.** The prompt of the weekly routine becomes a file in `docs/operations/`; the
   routine refers to it. What is not in the repo does not exist (AGENTS.md).

## Alternatives

- **Only the reviewer has it proven that the test fails on old code.** Rejected in November 2026: depends on one eye; exactly
  that let #432 and #444 through. Adopted on 2026-12-22: in all its runs the job never found a test that also passed on the
  old code. The one eye is again the accepted risk.
- **Extending the role gate to MCP and Codex.** Rejected: works per runtime and not in the cloud; a check on GitHub applies to
  every maker (R-DOC-09: enforce in CI, not in the hook).
- **The workflow closes or reopens by itself.** Rejected: that is triage, and that stays with the owner.
- **Lessons about rail gaps through a private security advisory.** Rejected by the owner (4 November 2026), see point 7.

## Consequences

- Nothing in CI proves that a lesson's test fails on the old code, or that a PR with a lesson line has the closing link.
  After closing, the issue check (point 3) still labels a lesson without a merged PR that names it.
- The GitHub App has no `workflows` permission (R-SEC-09); the owner sets or approves the workflows.
- Existing closed lessons are not reassessed; the issue check applies from the build onwards.
