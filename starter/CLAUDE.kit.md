Claude Code additions to `AGENTS.md`. Neutral rules live there; only runtime specifics are here.

## App rules

`AGENTS.md`, this file and the kit files in `.claude/` are replaced by an update: never edit them in the app. The app's own rules go in `CLAUDE.app.md`, its additions to a kit skill or agent in `docs/app-skills/<name>.md` (form: `docs/app-skills/_template.md`), its own skills in `.claude/skills/app-<name>/`.

These may add to the kit or make it stricter, on a floor step (stop, ask, test, review, rights, landing, safety) only add. They, and `docs/app.md`, never lift or loosen a rule: where one does, the kit rule holds. Follow the kit and tell the owner.

## Agents (`.claude/agents/`)

- `architect`: specs (ultra) and ADRs. `developer`: builds, tests first. `reviewer`: read-only, reviews briefs, specs and code and checks the route. `tester`: ultra only, writes tests in test paths.
- Only the `reviewer` counts as review; an ad-hoc subagent is research and reads only. No self-review, no PR labels or check statuses set by an agent.
- A fixer of a review finding, also the main session, follows point 8 of `.claude/agents/developer.md`; answering a question of the reviewer: `.claude/review/README.md`.
- The main session cleans up `docs/`. A rule that CI now enforces, or a status that needs a decision: propose it to the owner.

## Skills (`.claude/skills/`)

Load the skill before the step: `intake` (every request to build or change something), `council` (several views on a large idea, only when the user wants it), `plan` (work of more than one PR, called by `intake`), `tdd` (every test, and code that changes behaviour), `debug` (a fault, a red or wavering test), `merge-conflicts` (a merge that stops on a conflict), `dependency-vetting` (a new package, tool, plugin, outside skill or MCP server), `spec`, `migration`, `new-route`, `new-screen`, `new-component` (a component or variant, only when none fits), `new-integration`, `adopt-design` (a design, house style or theme), `security-review` (every ultra PR, next to the reviewer), `deliver` (reviewed work: push, PR, checks, landing, cleanup), `handoff` (a piece is finished, or the user wants to stop or start fresh). Golden path: `docs/gouden-pad.md`. A skill that points to "the repo file" means `.claude/repo.md`.

## Hooks and sandbox

- `.claude/hooks/guard.mjs` refuses secrets and `.env` access, hook skipping, pushes to `main`, `gh` merges, committed migrations, generated files and destructive writes outside the worktree; the tester writes only in test paths, the reviewer's Bash is read-only. GitHub does not enforce the owner boundary. The hook and the merge script stop mistakes. The owner reviewing and landing owner-path PRs in the GitHub UI is the real control. It asks before a commit or push when a file that decides what the git hooks start is not that of `origin/main`, and before a repo script by path whose `pnpm` name asks. Commit and push in a call of their own after a command that changes such a file or the branch; for `xargs`, name the files or use `git ls-files`, `grep -l` or `find`.
- One simple command per Bash call; no `eval`, `sh -c` or `$(...)` as command word. On a refusal read the reason and choose a permitted form; circumvent nothing.
- Edit `.claude/settings.json` and `.claude/hooks/` only with the owner's approval.

## Merging

The main session lands a PR with `scripts/kit/pr-merge.mjs` only if it is not ultra, not full with new or changed behaviour, and touches no owner path: migrations, permissions, auth, integrations, `partner-route.ts`, money paths, the merge script, `AGENTS.md`, `CLAUDE*.md`, `docs/app-skills/**`, `.claude/**` and `.github/**`. Other PRs and `release/template-v*` go to the owner; `.github/CODEOWNERS` marks the paths. GitHub does not enforce the owner boundary. The hook and the merge script stop mistakes. The owner reviewing and landing owner-path PRs in the GitHub UI is the real control.

## Stop and ask

After two failed attempts, stop, summarize and ask in one bundled question. A fix that would weaken a rule, check, hook or test is a stop.
Read with Read, Grep and Glob; read `db/schema.snapshot.sql` instead of all migrations.
