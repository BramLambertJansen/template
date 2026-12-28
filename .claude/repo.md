# Repo file

What holds in this repository for the skills that template and starter share. A skill points here by heading.

## Facts

Run `node scripts/kit/feiten.mjs specs`: the open specs. The same command with `migraties`, `routes`, `permissies`, `foutcodes`, `componenten`, `tokens` or `koppelingen` prints what exists.

## Core

Open here: what every app needs goes in `src/core`, and the owner lands it (R-REPO-03). A change to CSRF gets the tests of R-TEST-05.

## Routes

Framework §8. The minimum: `node scripts/kit/feiten.mjs route <file>…`, plus the risk list of R-WORK-04. The way down: R-WORK-03.

A ready ticket on full is no yes, so wait, when it changes a skill on `ownSkills` (ADR 0129: its yes stays), or when an outsider wrote it. Check the author of an issue: `gh api "repos/{owner}/{repo}/issues/<nr>" --jq .user.login` is in `leerpunt.accounts` of `.claude/gates.json` on `main`; a ticket file counts when it is on `main`. Comments do not count as ticket text. Not checked: wait.

## Stop rules

R-WORK-20 and "Stop and ask" in `CLAUDE.md`, also for the exception of the CI loop.

## Tests

Who writes them: framework §8. Where they stand: R-TEST-01. An existing one: R-TEST-02. Run one unit test with `pnpm exec vitest run <file>`, integration and pgTAP with
`pnpm test:db`, a browser test with `pnpm ui:check`. Code is read through its syntax tree as in `test/rails/kooi-voorwaarde.test.ts`; an absence in a text through `expectAbsent`.

## Pull request

The body file of the skill `deliver`. The plan card goes at the end of `## In plain words`, in a `text` block: elsewhere its route line makes `pnpm pr:merge` refuse. The route of the PR is the `Route:` line under `## What and why`.

## Issues

No command here: a write to GitHub goes only through a kit script (ADR 0120), and there is none for this. The list goes in a file, `docs/plans/backlog/<name>.md`.

## Landing

R-REPO-01.

## Red CI

`pnpm pr:log <nr>` prints the cause per red job (main session only). Refused or not complete: the rows "Red jobs of a run" and "Log of a job" on `docs/operations/recepten.md`.

## Conflicts

"Conflicts with `main`" on `docs/operations/recepten.md`.
