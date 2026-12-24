# Repo file

What holds in this repository for the skills that come from the kit. A skill points here by heading.

## Facts

Specs are in `docs/specs/`; `node scripts/kit/code-map.mjs <word>` finds code.

## Routes

"Routes" in `AGENTS.md`. The minimum is what that list asks for, in doubt the higher. The way down: the exception for a small text change under "Ultra" there.

## Stop rules

"Working agreements" in `AGENTS.md` and "Stop and ask" in `CLAUDE.md`.

## Pull request

There is no PR template: the plan card is a section of its own in the PR body file, and the PR states the route.

## Landing

"Merging" in `CLAUDE.md`.

## Red CI

There is no script for it. Find the red job with `gh api "repos/{owner}/{repo}/commits/<sha>/check-runs"`, save its log with `gh api "repos/{owner}/{repo}/actions/jobs/<job-id>/logs"` to a file in `$TMPDIR`, and read only the lines around `##[error]`.

## Conflicts

`git fetch origin main`, `git merge --no-commit origin/main`, solve, `git add <file>…`, then `git commit -F <file>`. Lockfile: `pnpm install`. Schema files: `pnpm db:generate`. The guard asks a yes for the merge, `pnpm install` and `pnpm db:generate`: in an unattended run, stop and report it. It refuses a write to a protected path: the owner solves that file.
