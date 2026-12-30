@AGENTS.md
@docs/app.md

This file holds additions for Claude Code. The platform-neutral workflow and project rules are in `AGENTS.md` and `docs/framework.md`; runtime-specific hooks, tools and agent configuration apply only in Claude Code.

What a gate can enforce is not in here. If this file or `AGENTS.md` grows over its budget (framework §9), a gate is missing.

## Stop and ask

- A decision is missing, the spec contradicts itself, or a rule stands in the way of the task.
- A check fails and the fix would weaken a rule, check, hook or test.
- After two failed correction attempts (for review findings a fix counts as an attempt, a review round does not, ADR 0105): stop, summarize what you tried, ask for direction in one bundled decision. Small review findings do not go into the loop. Exception: the CI loop of the skill `deliver` (R-WORK-12) goes on until green; there only the reasons to stop from that skill apply.

## Sandbox and role gate

- Work in your own worktree. New worktree: first `node scripts/kit/worktree-install.mjs`; without the toolchain `facts.mjs`, lint, the git hooks and the Stop hook fail. Before the first commit the owner trusts `mise.toml` there (`docs/operations/agent-walkthrough.md`, "Starting new work").
- One simple command per Bash call. The only exception, because the role gate demands that form: you start a new branch with `git fetch origin main && git switch --no-track -c <name> origin/main` in one call.
- The role gate refuses a variable or `$(…)` as the command word, and the word `merge` next to `gh` or in the title or body of a PR. For every role it also refuses a word with an unquoted glob (`*`, `?`, `[…]`) whose last path segment can be `gh` or `gh.exe` (`dir/*`, `g?`), an unquoted brace expansion (`{a,b}`, `{1..3}`) and an unquoted POSIX class (`[[:alpha:]]`); narrow it with an extension (`dir/*.ts`) or use Glob, Grep or `git ls-files <directory>`.
- Text for a commit or PR via `-F` or `--body-file`. A script that only reads or computes is put in `$TMPDIR` by the main session and the developer and run with `node`; the reviewer and other read-only subagents may not do that. A script that writes in the repo: the next item.
- Change the content of a repo file with Edit or Write, or with the existing command that generates it (a kit command, `pnpm` for the lockfile). The role gate does not see what your own script writes, so its question, refusal or notice never comes. For one mechanical change over many files the main session may use its own script in `$TMPDIR` on files from `git ls-files` in the repo root, never on a file where Edit asks or is refused: a path with `alwaysAsk`, outside the template also `beforeReview` (`node scripts/kit/facts.mjs path <path>`, one path per call, spelled as there), a path in an `Edit` rule of `.claude/settings.json` (a name without a folder counts in every folder), and among others ADRs, specs, migrations, generated files, `test/rails/fixtures/**`, `test/setup/**`, `.env*`, `.git/**` and `.claude/**`. The script removes or skips no test. Then read `git diff HEAD` and name the script, the gate paths and the changed tests in the PR. In doubt: Edit.
- The Bash sandbox cannot write `.claude/settings.json` (also settings.local.json), `.claude/hooks/` and `.claude/skills/`: change them only with Edit in the main session with the owner's approval, or the owner does it themselves (`docs/ENVIRONMENT.md`, "Limits of the sandbox"). A branch switch that touches them can abort halfway: compare first (`docs/operations/agent-walkthrough.md`, "Branch switches in a sandbox").
- On a refusal: read the reason and choose a permitted form; circumvent nothing (R-PRIN-09).

## Economical with context

- Read with the Read tool and search with Grep and Glob if the session has them, otherwise with `git grep -n -F -e '<text>'`, which works for every role (R-WORK-21).
- Delegate research when that yields independently useful work; handover per R-WORK-14, ask for a compact conclusion.
- Every response re-reads the whole context. Put calls that do not need each other's result in one response: reads, searches, small edits, checks, measurements (each Bash call still one simple command). A failed call does not stop the rest, so a step that needs the previous one to succeed waits for the next response.
- Start a helper in the foreground (`run_in_background: false`) unless you have other work meanwhile.
- Read `db/schema.snapshot.sql` instead of all migrations.
- While building, run only the tests that belong to the change (between edits `pnpm exec vitest run <path>`; `node scripts/kit/touched-tests.mjs` once, before the review commit, in the background if many tests name the change), and the single checks that fit it (`typecheck`, `lint`, `ratchet`, `test:db`, `ui:check`). Start the whole unit suite or `gate:fast` yourself only to reproduce a red CI job; the pre-push and CI run them.
- When behavior on a screen changes, its browser test in `e2e/` is written and run (`pnpm ui:check`, without a runner in CI) as part of the build, not in a fix round after the review.
- Review in a fixed order: commit, then `node scripts/kit/review-package.mjs --route "<route>: <reason>"` (after fixes also `--since`), then the review of that head.

Subagents (`.claude/agents/`), skills and hooks are in place (R-WORK-17, R-ROLE-01): for required roles use the matching agents. Only the agent `reviewer` counts as review (R-ROLE-05); an ad-hoc subagent is research, not review, and may only read (R-ROLE-02). Framework §8 (requirements for the roles) sets out when the owner reviews.
