---
status: approved
namespace: external-plugins
---

# Plugins from others

Ticket 90 (`docs/plans/backlog/framework-refactor-tickets/90-external-plugins.md`, D40). Owner decision 24 December 2026.
Route: **ultra** (risk work: `.claude/settings.json` and a skill are safeguards, R-WORK-04); the owner merges.

Revised 2026-12-24 ([reviewer-opties](reviewer-opties.md) AC-6): the role gate allows the `git diff` form that the plugin uses from the root of the worktree, so the stamp `unverified` is no longer known and accepted. The same day AC-9 to AC-11 of that spec also allowed the form for a split change (more than 25 files).

## Goal

One list says which plugins from others this project uses, which are off and which were not taken, and the settings agree with it.

## Roles and who sees what

- Every session reads the settings; people and agents read the list in `docs/ENVIRONMENT.md`.
- `.claude/settings.json` is `altijdVragen`: only the main session edits it, with the owner's approval.
- The owner alone switches plugins on or off at claude.ai/customize/plugins.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route, permission or error code.

## Integration

n/a — the app calls no external service; the plugins are tools of the session.

## Copy the shape of

- `test/docs/geen-externe-review-docs.test.ts` (withdrawn) — a docs test: pure functions fed with made-up samples, then the real files.

## Reuse and UX

- Existing components, states, focus order and keyboard: n/a — no screen.
- **The list.** `docs/ENVIRONMENT.md` gets the heading `## Plugins from others`, directly before `## What the script does`, with exactly one table,
  header `| Plugin | Status | Why |`. Status is `stays`, `off` or `not taken`. The Plugin cell is the bare name in backticks, without `@synced`; what is
  no plugin with a fixed name (Trail of Bits, the Supabase RLS skill) stands there as plain text. The paragraph "The project turns off
  thirteen synced plugins" goes; its reasons move into the table. The deny rules after it stay under `## Opzetten`, with "For the same reason"
  replaced by the reason itself (the fixed load).

| Plugin | Status | Why (content; the wording is free) |
|---|---|---|
| `claude-security` | stays | Scans changes for security faults; proprietary, never forked |
| `context7` | stays | Current library docs; own computer only, the cloud network blocks it; questions go to Upstash; the role gate asks the main session permission per call and refuses a subagent |
| `adhd-ste100-eli5` | stays | An output style the owner picks; no hooks, no skills, 0 tokens, so nothing to win by turning it off |
| `superpowers`, `product-management`, `data`, `explanatory-output-style` (a row each) | off | Conflict with the template's own skills |
| `supermatt`, `mattpocock-skills`, `backend-design`, `pr-review-toolkit`, `code-simplifier`, `reverse-engineering`, `frontend-design`, `prompt-design`, `claude-code-setup` (a row each) | off | Fixed load of every session |
| `agentic-council` | off | Replaced by the skill `council` |
| `skill-creator` | off | Ticket 87 does not use it |
| `typescript-lsp` | off | Needs the package `typescript-language-server`, not added; `facts.mjs where` helps with finding; look again at the move to TypeScript 7 |
| `hookify` | not taken | Hooks on every tool call, prompt and Stop; mistakes are recorded through lessons and checks |
| `security-guidance` | not taken | An extra model review after every turn and commit; installs a large Python SDK |
| Trail of Bits | not taken | CC-BY-SA carries over to derived skills; candidate for the one-off audits (D38) |
| Supabase RLS skill | not taken | Aimed at one provider (R-PROV-02) |
| `claude-md-management` | not taken | `check:budget`, `check-docs` and the skill `skill-sharpen` do this |
| `plugin-dev` | not taken | `claude plugin validate` is built in (ticket 91) |

- **Under the table**, briefly:
  - On at claude.ai/customize/plugins: the three that stay. What is `off` here may stay on there for other projects.
  - There is no setup script: the official marketplace refuses a pin to a commit, and local terminal sessions load the plugins of claude.ai too.
    Synced plugins update themselves; the project cannot stop that, and the owner accepts it for the ones that stay.
  - When `claude-security` scans: next to `security-review`, on ultra work that touches login, permissions, data isolation (RLS), money or an
    integration; other work only on request. A scan is never the review.
  - No reason for the stamp `unverified` is accepted: the role gate allows the `git diff` forms of the plugin from the root of the worktree, also for a split change (reviewer-opties/AC-6 and AC-9). A researcher that did not return counts the same, also in a
    report that says verified. The page says to find the cause and name it in the PR, names the possible ones (a git form the gate still refuses, such as that for the whole history, a file name with an unusual character, an empty
    range, a failing command), and says to scan from the root of the worktree.
  - The admission check of version 0.13.1 (24 December 2026): publisher Anthropic; a Bash guard that exits at once for calls that are not its own
    agents; a tip after a push (off, see below); usage counts through Claude Code's telemetry (off with `DISABLE_TELEMETRY`); no text at session start.
- **Rule on MCP** (OV-1). Only the pin lapses; read-only stays. Verbatim (later widened by read-design-link), in brackets behind "version pinned" in R-SEC-09, behind "only from `mcpLezen`" in R-ROLE-12
  (`docs/framework.md`) and behind "version pinned" in `AGENTS.md`:

  ```text
  R-SEC-09: (not `context7`: that server cannot be pinned; it stays read-only, and the role gate asks per call)
  R-ROLE-12: (`context7` is not on it: the role gate asks the main session per call and refuses a subagent)
  AGENTS.md: (`context7`: no pin)
  ```

  ADR 0120 gets a dated `Revised:` line for point 9 with the owner decision.
- **Settings.** `.claude/settings.json`: `agentic-council@synced`, `skill-creator@synced` and `typescript-lsp@synced` on `false` in `enabledPlugins`,
  and `"env": { "CLAUDE_SECURITY_SCAN_TIP": "off" }`. A plugin that stays gets no key.
- **Deliver page.** In line 3 of `.claude/skills/deliver/pull-request.md`, "on ultra the skill `security-review` ran too." becomes, verbatim:

  ```text
  on ultra the skill `security-review` ran too, for login, permissions, RLS, money or an integration also [`claude-security`](../../../docs/ENVIRONMENT.md#plugins-from-others).
  ```

  These are 10 words more. The page has 1,339 of its 1,350 words (deliver/AC-11), so the rest of the rule stands under the table; the maximum stays (later raised by pr-text/AC-14).

## Acceptance criteria

- **external-plugins/AC-1** — Given `docs/ENVIRONMENT.md`, when the test reads the table under `## Plugins from others`, then every row has a name, one of
  the three statuses and a reason, no name occurs twice, and exactly `claude-security`, `context7` and `adhd-ste100-eli5` stay. A made-up table with an unknown status, an empty reason or a double name fails, and so does
  a missing heading, header or separator line, or a second table.
  Test: `test/docs/external-plugins.test.ts`
- **external-plugins/AC-2** — Given that table and `enabledPlugins` in `.claude/settings.json`, when they are compared, then the names with status `off`,
  each with `@synced`, are exactly the keys with value `false`, and no other key exists. A made-up `off` row without a key, a `false` key without a row, and a key,
  `true` or `false`, for a row that `stays` are each reported by name. Test: `test/docs/external-plugins.test.ts`
- **external-plugins/AC-3** — Given `.claude/settings.json`, when the file is read, then `env.CLAUDE_SECURITY_SCAN_TIP` is `off`.
  Test: `test/docs/external-plugins.test.ts`
- **external-plugins/AC-4** — Given `.claude/skills/deliver/pull-request.md`, when its links are resolved from its own folder, then one leads to
  `docs/ENVIRONMENT.md` with the anchor of an existing heading `## Plugins from others`. Test: `test/docs/external-plugins.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The owner switches on a new plugin at claude.ai | It loads in this project too; no check sees the account. The owner adds a row, and a `false` key when it is `off` | n/a |
| `claude-security` is not available in a session | Say so in the PR; `security-review` and the review go on as always | n/a |
| The scan is `unverified`, or its report says `Researchers: x of y` with x below y | Never accepted as known: find the cause and name it in the PR | n/a |

## Also affects

- `test/docs/english-docs-environment.test.ts` (withdrawn): its ordered heading list gets `## Plugins from others`, with this spec as the reason (R-TEST-02).
  english-conversion-docs/AC-23 stays true.
- `docs/plans/backlog/skills-plugin.md` §4 (statuses, the paragraph on the setup script), D40 in `docs/plans/backlog/framework-refactor.md`, ticket 90 and its row in the tickets README:
  brought in line, with a link to the list.
- `docs/operations/token-baseline.md`: fixed load by a headless session that only answers "ok", no MCP servers: 46.8K before, 35.3K after
  `agentic-council` and `skill-creator` off; `typescript-lsp` adds 0.
- Starter: nothing. `test/docs/` and `docs/ENVIRONMENT.md` are not in `.kit/starter.json`, so the test needs no class; the app has its own
  settings and its own `pull-request.md` in `starter/`.
- ADR 0120 point 9 fixes the wording of R-SEC-09 (threshold A4): a `Revised:` line, no new ADR, because the role gate does not change.
- `docs/roadmap.md` (the item "Context7 MCP"), `skills-plugin.md` §3 ("Still to decide") and plan §10 (the open list, and which plugins the owner has on at claude.ai): brought in line.
- Checks: `pnpm ratchet` (with `check-docs`), `pnpm check:budget`, and the tests that read the changed files by path, among them `test/rails/deliver-moved-rules.test.ts`.

## Out of scope

- The three `git diff` options in the role gate: spec [reviewer-opties](reviewer-opties.md) (AC-6 to AC-8), in its own PR; the form for a split change (AC-9 to AC-11) in the PR after that.
- The deliver page and settings of the app (`starter/`), a setup script, the package `typescript-language-server`, the one-off audits (D38).

## Test plan

- The tester writes `test/docs/external-plugins.test.ts` first; all four criteria are red on the real files before the build.
- PR step: a session with the three plugins off builds a small fix the normal way (24 December 2026, on a copy with one planted fault: skill `intake`, lite card,
  failing test, fix; $0.50).
- PR step: the fixed load before and after, as a number and not as a target.
- PR step: the trial scan of 24 December 2026, on a copy with the role gate active and one planted fault (a policy that let every signed-in user read
  every ready file): found, in 161 seconds, for $3.19, stamped `unverified` because the role gate then refused the plugin's `git diff` form.

## Open questions

- **OV-1** — R-SEC-09 asks for MCP "read-only, version pinned"; `context7` is a remote server that nobody can pin. Recommendation: `context7`
  stays and only the pin lapses, with the three clauses under "Rule on MCP": it only reads, the role gate asks per call, and the plan card of 24 December 2026 named
  the self-updating. The owner said yes to this exception the same day.
- **OV-2** — `adhd-ste100-eli5` was not on the plan card, and `skills-plugin.md` §4 says "off for this project". Recommendation: `stays`, as today. It is only an output
  style that the owner picks for their own sessions: no hooks, no skills, 0 tokens (`claude plugin details`).
