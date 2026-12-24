# Repo file

What holds here for the skills of the kit. A skill points here by heading.

For each skill you follow, also read `docs/app-skills/<skill>.md`: what this app adds. Not there: go on without a word. Limits: "App rules" in `CLAUDE.kit.md`.

## Facts

Specs are in `docs/specs/`; `node scripts/kit/code-map.mjs <word>` finds code. What exists: `db/schema.snapshot.sql`, `src/shared/permissions.ts`, `src/shared/errors.ts`, `src/shared/contracts/index.ts` (the routes), `src/web/ui/index.ts`, `src/api/integrations/index.ts`; tokens with `node scripts/tokens.mjs`.

## Core

`src/core` is closed: an app registers and never edits it. Something missing or wrong there: stop and tell the owner; it changes in the kit.

## Routes

"Routes" in `AGENTS.md`. The minimum is what that list asks for, in doubt the higher. The way down: the exception for a small text change under "Ultra" there.

## Stop rules

"Working agreements" in `AGENTS.md` and "Stop and ask" in `CLAUDE.kit.md`.

## Tests

"Tests" and "Routes" in `AGENTS.md`. Run one unit test with `pnpm exec vitest run <file>`, integration and pgTAP with `pnpm test:db`, a browser test with `pnpm ui:check`.

## Pull request

There is no PR template: the plan card is a section of its own in the PR body file, and the PR states the route.

## Issues

`gh api -X POST "repos/{owner}/{repo}/issues" -F title=@<title-file> -F body=@<body-file> --jq .html_url`, one issue per call, title and body in temporary files, the title on one line. No label. Search first: `gh api "search/issues?q=repo:{owner}/{repo}+is:issue+is:open+<word>" --jq '.items[] | {number, title}'`.

## Landing

"Merging" in `CLAUDE.kit.md`.

## Red CI

Find the red job with `gh api --paginate "repos/{owner}/{repo}/commits/<sha>/check-runs" --jq '.check_runs[] | select(.conclusion == "failure") | {id, name}'`, save its log with `gh api "repos/{owner}/{repo}/actions/jobs/<job-id>/logs"` to a file in `$TMPDIR`, and read only the lines around `##[error]`.

## Conflicts

"Merge conflicts" in `docs/gouden-pad.md`.
