@AGENTS.md
@docs/app.md

Claude Code additions to `AGENTS.md`. Neutral rules live there; only runtime specifics are here.

## Agents (`.claude/agents/`)

- `architect`: writes specs and ADRs. `developer`: builds, tests first. `reviewer`: read-only, reviews specs and code and checks the route was followed. `tester`: risk work only, writes tests in test paths. `docs`: optional cleanup.
- Only the `reviewer` counts as review; an ad-hoc subagent is research and reads only. No self-review, no PR labels or check statuses set by an agent.
- Delegate research when it yields independently useful work and ask for a compact conclusion.

## Skills (`.claude/skills/`)

Load the skill before the step: `spec`, `migration`, `new-route`, `new-screen`, `new-integration`. The golden path is `docs/gouden-pad.md`.

## Hooks and sandbox

- `.claude/hooks/guard.mjs` refuses secrets and `.env` access, hook skipping, pushes to `main`, `gh` merges, committed migrations, generated files and destructive writes outside the worktree. The tester may write only in test paths; the reviewer's Bash is read-only. It is a first line, not the boundary.
- One simple command per Bash call; no `eval`, `sh -c` or `$(...)` as command word. On a refusal read the reason and choose a permitted form; circumvent nothing.
- Edit `.claude/settings.json` and `.claude/hooks/` only with the owner's approval.

## Merging

The main session merges a PR via the starter merge script only when it holds no migration or permission change; every other PR goes to the owner. `CODEOWNERS` makes the owner's review required on migrations, permissions, auth, integrations and `.claude/**`.

## Stop and ask

After two failed correction attempts, stop, summarize what you tried and ask for direction in one bundled question. A fix that would weaken a rule, check, hook or test is a stop.

## Context economy

Read with Read, Grep and Glob (or `git grep -n -F`). Read `db/schema.snapshot.sql` instead of all migrations. Read `src/shared/permissions.ts` and `src/shared/errors.ts` before inventing names.
