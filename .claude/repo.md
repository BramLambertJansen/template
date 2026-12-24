# Repo file

What holds in this repository for the skills that template and starter share. A skill points here by heading.

## Facts

Run `node scripts/kit/feiten.mjs specs`: the open specs.

## Routes

Framework §8. The minimum: `node scripts/kit/feiten.mjs route <file>…`, plus the risk list of R-WORK-04. The way down: R-WORK-03.

## Stop rules

R-WORK-20 and "Stop and ask" in `CLAUDE.md`, also for the exception of the CI loop.

## Pull request

The body file of the skill `opleveren`. The plan card goes at the end of `## In plain words`, in a `text` block: elsewhere its route line makes `pnpm pr:merge` refuse. The route of the PR is the `Route:` line under `## What and why`.

## Landing

R-REPO-01.

## Red CI

`pnpm pr:log <nr>` prints the cause per red job (main session only). Refused or not complete: the rows "Red jobs of a run" and "Log of a job" on `docs/operations/recepten.md`.

## Conflicts

`git fetch origin main`, `git merge --no-commit origin/main`, solve, `git add <file>…`, then `git commit -F <file>`. Before the merge: the row on `docs/operations/recepten.md` for a path the sandbox cannot write (`.claude/`); does `main` change one and is there a conflict too, then stop and report it. A branch with `Invariance:` trailers: the row on the same lines there. Lockfile: `pnpm install`. Schema files: `pnpm db:generate`; no database here: after the push `pnpm pr:snapshot <nr>`.
