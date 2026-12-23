# 0125 — The main session follows a PR without a prompt

Status: accepted
Revised: 2026-12-23: decisions 5 and 6 added, the main session sets and cancels its own check-in without a question; decision 4 and the reasons follow (owner's decision after the measured run of ticket 38)
Revised: 2026-12-23: decision 6, the string `"true"` counts as `true` and the role gate passes on the boolean (second run of ticket 38; within the same decision of the owner)

Threshold: A3 (the role gate lets more tools through) and A4 (adds to [0078](0078-leerlus-met-bewijs.md) point 4: MCP stays
read-only apart from named exceptions). Decision of the owner, 23 December 2026, on ticket 38 of the plan `framework-refactor`.
Trigger: defect 13 in `docs/operations/token-baseline.md`. Worked out in
[cloud-netwerkvorm](../specs/cloud-netwerkvorm.md) points 9 and 10, AC-18 to AC-28. Supplements R-ROLE-12 and R-SEC-09.

## Context

The cloud platform tells a session to subscribe to its PR after opening it. The role gate asks the owner about every MCP tool
outside `mcpLezen`, so each measured cloud run had at least one prompt and could not reach the target of 0 prompts. One of those
prompts stayed unanswered until the platform restarted the session.

The first run with decisions 1 to 4 on `main` (23 December 2026, draft PR #1651) had no prompt for following its PR. Two remained: the
session set a check-in for itself with `send_later`, in case CI stayed silent, and cancelled it with `delete_trigger`.

## Decision

1. **Two names.** The role gate allows `mcp__claude-code-remote__subscribe_pr_activity` and
   `mcp__claude-code-remote__unsubscribe_pr_activity` for the main session, without a question. Exact names, this server only.
2. **An allow, not silence.** The role gate answers `allow`. Without an answer the permission rules decide, and they have no rule
   for these tools.
3. **Its own list, in the role gate code.** `mcpLezen` holds read-only tools and applies to every role; these two change a
   subscription and are for the main session only.
4. **Unchanged.** A subagent is refused, also for the tools of decisions 5 and 6; every other tool, also of the same server, still
   asks.
5. **Setting an own check-in.** The role gate allows `mcp__claude-code-remote__send_later` for the main session.
6. **Cancelling only an own check-in.** For the main session, `mcp__claude-code-remote__delete_trigger` is allowed only with
   `own_check_in: true`. Without that field the role gate refuses and names the form (a design choice, not the owner's words),
   because a question would bring back the prompt for a call that only misses a field. With any other value the owner gets the
   question. One exception: exactly the string `"true"`, which Claude Code sends when the session holds an older tool schema (spec,
   F20). The role gate allows it and replaces it with the boolean; the other fields stay as they were.

## Why this is safe

The tools of decision 1 change only which events the session itself receives. They write nothing to the repository or the PR.
Text from an event is outside input, as it is when the session reads the same comment through `gh api`; it gives no right the
session did not have.

`send_later` delivers a message once, only back into the same session: the session writes to itself, and the role gate judges
every call that follows. With `own_check_in: true` the server checks that this session set the check-in itself and otherwise
deletes nothing. The role gate cannot check that itself. Measured on 23 December 2026: a task with another `initiation`
stays (spec, F18). Documented, not measured: a task of another session or of the owner stays.
Replacing the string with the boolean gives the server the same call as `own_check_in: true`, so the same check applies.

## Alternatives

- **One line in `opleveren` that forbids the tools.** The platform instruction still asks for them, so two instructions would
  contradict each other and a run that follows the platform still stops on a prompt.
- **The names in `mcpLezen`.** Also lets subagents through, and makes "read-only" untrue.
- **A rule in `permissions.allow`.** The role gate still asks, and its question wins over an allow rule.
- **Forbid check-ins.** Then a session that misses the CI event stays silent until someone looks.
- **A plain question for `delete_trigger` without the field.** The measured run left the field out, so the prompt would stay.
- **Allow the string without replacing it.** No prompt, but in the second run the server then deleted nothing.
- **Release `delete_trigger` whole.** A session could then delete a scheduled task of the owner or of another session unseen.

## Consequences

- It takes effect after the merge: a session reads the role gate from `main`.
- An event can wake a session after its work is done, which costs tokens; `opleveren` keeps waiting with `pnpm pr:verify --watch`.
- A call without a role counts as the main session, as everywhere in the role gate, so it passes too.
- If the platform renames the server or a tool, the prompt comes back; nothing opens. The field `own_check_in` is
  different: if the server ever stops checking it, `true` deletes any task without a question. Then the allow for
  `delete_trigger` has to be withdrawn.
- A check-in wakes the session once more, which costs tokens. Nothing limits how often a session sets a new one.
