# 0125 — The main session follows a PR without a prompt

Status: accepted

Threshold: A3 (the role gate lets two more tools through) and A4 (adds to [0078](0078-leerlus-met-bewijs.md) point 4: MCP stays
read-only apart from named exceptions). Decision of the owner, 23 December 2026, on ticket 38 of the plan `framework-refactor`.
Trigger: defect 13 in `docs/operations/token-baseline.md`. Worked out in
[cloud-netwerkvorm](../specs/cloud-netwerkvorm.md) point 9, AC-18 to AC-20. Supplements R-ROLE-12 and R-SEC-09.

## Context

The cloud platform tells a session to subscribe to its PR after opening it. The role gate asks the owner about every MCP tool
outside `mcpLezen`, so each measured cloud run had at least one prompt and could not reach the target of 0 prompts. One of those
prompts stayed unanswered until the platform restarted the session.

## Decision

1. **Two names.** The role gate allows `mcp__claude-code-remote__subscribe_pr_activity` and
   `mcp__claude-code-remote__unsubscribe_pr_activity` for the main session, without a question. Exact names, this server only.
2. **An allow, not silence.** The role gate answers `allow`. Without an answer the permission rules decide, and they have no rule
   for these tools.
3. **Its own list, in the role gate code.** `mcpLezen` holds read-only tools and applies to every role; these two change a
   subscription and are for the main session only.
4. **Unchanged.** A subagent is refused; every other tool, also of the same server, still asks.

## Why this is safe

The tools change only which events the session itself receives. They write nothing to the repository or the PR. Text from an event
is outside input, as it is when the session reads the same comment through `gh api`; it gives no right the session did not have.

## Alternatives

- **One line in `opleveren` that forbids the tools.** The platform instruction still asks for them, so two instructions would
  contradict each other and a run that follows the platform still stops on a prompt.
- **The names in `mcpLezen`.** Also lets subagents through, and makes "read-only" untrue.
- **A rule in `permissions.allow`.** The role gate still asks, and its question wins over an allow rule.

## Consequences

- It takes effect after the merge: a session reads the role gate from `main`.
- An event can wake a session after its work is done, which costs tokens; `opleveren` keeps waiting with `pnpm pr:verify --watch`.
- A call without a role counts as the main session, as everywhere in the role gate, so it passes too.
- If the platform renames the server or a tool, the prompt comes back; nothing opens.
