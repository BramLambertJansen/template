@AGENTS.md
@docs/app.md

This file holds additions for Claude Code. The platform-neutral workflow and project rules are in `AGENTS.md` and `docs/framework.md`; runtime-specific hooks, tools and agent configuration apply only in Claude Code.

What a gate can enforce is not in here. If this file or `AGENTS.md` grows over its budget (framework §9), a gate is missing.

## Stop and ask

- A decision is missing, the spec contradicts itself, or a rule stands in the way of the task.
- A check fails and the fix would weaken a rule, check, hook or test.
- After two failed correction attempts (for review findings a fix counts as an attempt, a review round does not, ADR 0105): stop, summarize what you tried, ask for direction in one bundled decision. Small review findings do not go into the loop. Exception: the CI loop of the skill `opleveren` (R-WERK-12) goes on until green; there only the reasons to stop from that skill apply.

## Sandbox and role gate

- Work in your own worktree. New worktree: first `node scripts/kit/worktree-install.mjs`; without the toolchain `feiten.mjs`, lint, the git hooks and the Stop hook fail. Before the first commit the owner trusts `mise.toml` there (`docs/operations/agent-doorloop.md`, "Nieuw werk beginnen").
- One simple command per Bash call. The only exception, because the role gate demands that form: you start a new branch with `git fetch origin main && git switch --no-track -c <naam> origin/main` in one call.
- The role gate refuses a variable or `$(…)` as the command word, and the word `merge` next to `gh` or in the title or body of a PR. For every role it also refuses a word with an unquoted glob (`*`, `?`, `[…]`) whose last path segment can be `gh` or `gh.exe` (`dir/*`, `g?`), an unquoted brace expansion (`{a,b}`, `{1..3}`) and an unquoted POSIX class (`[[:alpha:]]`); narrow it with an extension (`dir/*.ts`) or use Glob, Grep or `git ls-files <map>`.
- Text for a commit or PR via `-F` or `--body-file`. A script that only reads or computes is put in `$TMPDIR` by the main session and the developer and run with `node`; the reviewer and other read-only subagents may not do that.
- The Bash sandbox cannot write `.claude/settings.json` (also settings.local.json), `.claude/hooks/` and `.claude/skills/`: change them only with Edit in the main session with the owner's approval, or the owner does it themselves (`docs/ENVIRONMENT.md`, "Grens van de sandbox"). A branch switch that touches them can abort halfway: compare first (`docs/operations/agent-doorloop.md`, "Branchwissels in een sandbox").
- On a refusal: read the reason and choose a permitted form; circumvent nothing (R-PRINC-09).

## Economical with context

- Read with the Read tool and search with Grep and Glob if the session has them, otherwise with `git grep -n -F -e '<tekst>'`, which works for every role (R-WERK-21).
- Hand out research when that yields independently useful work; handover per R-WERK-14, ask for a compact conclusion.
- Read `db/schema.snapshot.sql` instead of all migrations.

Subagents (`.claude/agents/`), skills and hooks are in place (R-WERK-17, R-ROL-01): for required roles use the matching agents. Only the agent `reviewer` counts as review (R-ROL-05); an ad-hoc subagent is research, not review, and may only read (R-ROL-02). When the owner reviews is set out in framework §8 (requirements for the roles).
