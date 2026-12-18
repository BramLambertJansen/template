# 0120 — One GitHub route: kit scripts that print a conclusion, `gh api` REST underneath

Status: accepted

Revises R-SEC-09, R-ROLE-07, R-ROLE-08, R-ROLE-10, R-ROLE-11, R-ROLE-12, R-WORK-12, R-WORK-13 and R-TOOL-02. R-ROLE-10 gets
three bounded exceptions: kit-script rows as in 0069, 0098, 0102 and 0119; the release from a registered worktree under a
hardened anchor check; a refusal for every role of exactly the forms in the replaced-forms table (point 8). Replaces on
GitHub writes [0078](0078-leerlus-met-bewijs.md) point 4, [0101](0101-leerpunt-bijwerken-en-sluiten.md) points 1, 4 and 5
and the closing channel of [0109](0109-leerpunt-sluiten-met-verwijzing.md); revises [0098](0098-botgesprekken-sluiten.md)
points 1 to 4, 6 and 7 (point 5 stays). Extends the anchor check of [0069](0069-agent-merge-niet-kritiek.md), 0098,
[0102](0102-pr-log-buiten-de-sandbox.md) and [0119](0119-pr-snapshot-outside-the-sandbox.md) to a registered worktree; adds
commands to [0061](0061-claude-sandbox-werkstraat.md) point 5. Threshold: A3 and A4. Decision of the owner, 2026-12-18 (plan
`framework-refactor`, candidate 12): as few tokens as possible on GitHub, equally strong locally and in the cloud. Specs
[github-route](../specs/github-route.md) and [issue-leerpunt](../specs/issue-leerpunt.md).

## Context

Locally agents use `gh` porcelain; in the cloud the proxy refuses GraphQL, so GitHub MCP tools take over, with fixed context
and unfilterable payloads. Recurring actions are typed by hand. Kit scripts are released only from the session root.
`pr:resolve` resolves threads through GraphQL, which fails in the cloud, while the ruleset refuses a merge with an unresolved
thread; REST can answer a thread but not resolve it.

## Decision

The route serves three owner principles: stable first (the same form locally and in the cloud; where a measurement shows
it cannot be, one named fallback); no terminal work for the owner (owner actions are clicks only); one reachable toolbox
(`docs/operations/recepten.md`, to which the session start and every refusal point).

1. **A kit script per recurring action** that prints only its conclusion: `pr:verify`, `pr:log`, `pr:merge`, `pr:snapshot`,
   `pr:reply` (replaces `pr:resolve`, which keeps no release), new `pr:create` (a normal PR from title and body files;
   `pr:ready` lapses) and `issue:leerpunt`.
2. **REST only.** Scripts and ad hoc reads use `gh api` REST with `--jq`: no porcelain that calls the API, no GraphQL, and
   no GitHub MCP except the one fallback of point 4.
3. **Threads: answer, and `pr:merge` guards.** `pr:reply` answers a bot thread via REST and resolves nothing. `pr:merge`
   refuses unless every review thread was opened by a bot and either has an answer from an account in `leerpunt.accounts`
   after its last bot comment or is outdated. This changes 0098 point 2: answered (b) and outdated (c) become alternatives,
   and the rule becomes a merge condition. Every other thread is the owner's: the owner merges. The ruleset drops
   `required_review_thread_resolution`.
4. **Hardened anchor check, also from a worktree.** The role gate releases a kit script only in its exact form, only for the
   main session, from the session root or a worktree root that the root's `git worktree list` names. The check trusts no git
   data of the worktree, runs git without replace objects, grafts, commit-graph, fsmonitor or hooks, and compares files by
   content hash against the merge-base tree. It is never relaxed for a changed checked file. The fixed fallback: the same
   command from a separate session root, where the unchanged copy runs; where none exists (cloud, or the session root is
   that worktree), `pr:create` alone falls back to GitHub MCP `create_pull_request`, released only for the main session and
   only in that case.
5. **Inputs from files, repository fixed.** No PR or issue text on the command line; files are read once under the file
   rules, without a word check. The repository comes from the anchor.
6. **Output budget.** The new scripts and `pr:reply` print one line; never a response body, JSON or stack. The existing
   scripts get theirs in plan item B6.
7. **Roles and sandbox.** New scripts are for the main session only; existing scripts keep their roles. They run through
   `sandbox.excludedCommands` with the allow from the role gate (as 0102, 0119).
8. **Releases go; one bounded refusal.** Out: the MCP exceptions of 0078, 0101 and 0109 (except point 4), the `gh issue`
   releases, the porcelain allow rules and porcelain reads (except `gh alias list`, `gh version`), GitHub tools in
   `mcpLezen`. The role gate refuses exactly the forms of the replaced-forms table (spec github-route) for every role, the
   main session included, naming the replacement literally: a prompt does not reliably show the model the route. This
   deliberately revises R-ROLE-10 and the earlier "no new refusals" (OV-6), limited to that table (OV-13).
9. **R-SEC-09** becomes: "the GitHub API only through the kit scripts and `gh api` REST with `--jq`; no `gh` porcelain, no
   GraphQL; GitHub MCP only `create_pull_request` as the fallback of ADR 0120 point 4; `git push` and `git fetch` stay; other
   MCP read-only, version pinned". R-ROLE-08 loses the `pr:resolve` exception: closing a conversation is refused for every role.
10. **Later scripts** of the same shape need only a spec and a role-gate row.
11. **Measure first, then three build PRs.** A measurement PR runs the route's REST calls locally and in the cloud; any
    refused: stop, this ADR returns to the owner. Then (a) `pr:create`, `pr:reply`, anchor check, thread rule; (b) releases
    go, texts follow; (c) `issue:leerpunt`. The owner lands each PR and switches off conversation resolution when (a) lands.

## Alternatives

- **Local only (WSL).** Porcelain and GraphQL work there, but the owner also works in the cloud.
- **Keep GraphQL resolving, local only.** One exception stays; in the cloud the owner resolves by hand.
- **A route per runtime, or GitHub MCP everywhere.** Two routes to teach; MCP costs fixed context and is not always there.
- **Ad hoc `gh api` writes.** Long commands, payloads in context, the role gate judging every endpoint.
- **A worktree check through the worktree's own git data.** A forged `.git` file, index or replace ref would pass.

## Consequences

- One route, fewer tokens per action; measured as run 4 against run 3 with GitHub calls counted apart.
- Accepted by the owner: own merges on GitHub lose the open-thread refusal; a bot comment can land between the thread read of
  `pr:merge` and its merge call; the first real cloud `pr:merge` is the measurement of that REST call, and if refused,
  landing from the cloud stays with the owner.
- Where a GitHub MCP server is configured its fixed context remains, for the one fallback; that write is a permission
  prompt for the owner in the cloud.
- The scripts run outside the sandbox and write to public PRs and issues; residual risk as in 0119.
