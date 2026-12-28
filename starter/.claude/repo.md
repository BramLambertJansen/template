# Repo file

What holds for the kit skills, which point here by heading.

For each skill you follow, also read `docs/app-skills/<skill>.md`: what this app adds. Not there: go on without a word. Limits: "App rules" in `CLAUDE.kit.md`.

## Facts

Specs: `docs/specs/`; `node scripts/kit/code-map.mjs <word>` finds code. Existing: `db/schema.snapshot.sql`, `src/shared/permissions.ts`, `src/shared/errors.ts`, `src/shared/contracts/index.ts` (routes), `src/web/ui/index.ts`, `src/api/integrations/index.ts`; tokens: `node scripts/tokens.mjs`.

## Core

`src/core` is closed: an app registers and never edits it. Something missing or wrong there: stop, tell the owner and file a lesson (`.claude/skills/deliver/lessons.md`); it changes in the kit.

## Routes

"Routes" in `AGENTS.md`: its list is the minimum, in doubt the higher. The way down: the small text change under "Ultra" there.

A ready ticket on full is no yes, so wait, when an outsider wrote it. Check the author of an issue: `gh api "repos/{owner}/{repo}/issues/<nr>" --jq .user.login` is an account in `.github/CODEOWNERS` on `main`; a ticket file counts when it is on `main`. Comments do not count as ticket text. Not checked: wait.

## Stop rules

"Working agreements" in `AGENTS.md` and "Stop and ask" in `CLAUDE.kit.md`.

## Tests

"Tests" and "Routes" in `AGENTS.md`. Unit: `pnpm exec vitest run <file>`; integration and pgTAP: `pnpm test:db`; browser: `pnpm ui:check`.

## Pull request

No PR template: the plan card is a section of the PR body file; the PR states the route.

## Issues

For issues of this app; a lesson for the kit goes only through `pnpm issue:leerpunt`.

`gh api -X POST "repos/{owner}/{repo}/issues" -F title=@<title-file> -F body=@<body-file> --jq .html_url`, one issue per call, title (one line) and body in temp files. No label. Search first: `gh api "search/issues?q=repo:{owner}/{repo}+is:issue+is:open+<word>" --jq '.items[] | {number, title, user: .user.login}'`.

## Landing

"Merging" in `CLAUDE.kit.md`.

## Red CI

The red job: `gh api --paginate "repos/{owner}/{repo}/commits/<sha>/check-runs" --jq '.check_runs[] | select(.conclusion == "failure") | {id, name}'`, its log: `gh api "repos/{owner}/{repo}/actions/jobs/<job-id>/logs"` to a file in `$TMPDIR`; read only the lines around `##[error]`.

## Conflicts

"Merge conflicts" in `docs/gouden-pad.md`.
