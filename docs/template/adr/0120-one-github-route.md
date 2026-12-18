# 0120 — One GitHub route: kit scripts that print a conclusion, `gh api` REST underneath

Status: accepted

Revises R-SEC-09, R-ROLE-07, R-ROLE-08, R-ROLE-10, R-ROLE-11, R-ROLE-12, R-WORK-12, R-WORK-13 and R-TOOL-02. R-ROLE-10 gets
three bounded exceptions: kit-script rows as in 0069, 0098, 0102 and 0119; the release from a registered worktree under a
hardened anchor check; and a refusal for every role of exactly the forms in the replaced-forms table of the spec (point 8). Replaces on GitHub writes [0078](0078-leerlus-met-bewijs.md) point 4, [0101](0101-leerpunt-bijwerken-en-sluiten.md)
points 1, 4 and 5 and the closing channel of [0109](0109-leerpunt-sluiten-met-verwijzing.md); revises
[0098](0098-botgesprekken-sluiten.md) points 1 to 4, 6 and 7 (point 5 stays). Extends the anchor check of
[0069](0069-agent-merge-niet-kritiek.md), 0098, [0102](0102-pr-log-buiten-de-sandbox.md) and
[0119](0119-pr-snapshot-outside-the-sandbox.md) to a registered worktree; adds commands to
[0061](0061-claude-sandbox-werkstraat.md) point 5. Threshold: A3 and A4. Decision of the owner, 2026-12-18 (plan
`framework-refactor`, candidate 12): as few tokens as possible on GitHub, equally strong locally and in the cloud; one REST
route, not a local-only route. Spec [github-route](../specs/github-route.md).

## Context

Locally agents use `gh` porcelain; in the cloud the proxy refuses GraphQL-backed porcelain and GraphQL, so GitHub MCP tools
take over, present in some sessions only, with fixed context and unfilterable payloads. Recurring actions are typed by hand,
and a title word on the command line trips the role gate. Kit scripts are released only from the session root. `pr:resolve`
resolves threads through GraphQL and therefore fails in the cloud, while the ruleset on `main` refuses a merge with an
unresolved thread; REST can answer a thread but not resolve it. Baseline run 3 (`docs/operations/token-baseline.md`): the
main session used 73.3 % of 46.3M tokens.

## Decision

1. **A kit script per recurring action** that prints only its conclusion: `pr:verify`, `pr:log`, `pr:merge`, `pr:snapshot`,
   `pr:reply` (replaces `pr:resolve`, which keeps no release), new `pr:create` (a normal PR, title and body from files;
   `pr:ready` lapses) and `issue:leerpunt`.
2. **REST only.** Scripts and ad hoc reads use `gh api` REST with `--jq`. No `gh` porcelain that calls the API, no GraphQL,
   no GitHub MCP, without exception.
3. **Threads: answer, and `pr:merge` guards.** `pr:reply <nr> <comment-id> <body-file>` answers a bot thread via REST and
   resolves nothing. `pr:merge` refuses unless every review thread was opened by a bot and either has an answer from a user
   with write access after its last bot comment or is outdated. This changes 0098 point 2: conditions (b) answered and (c)
   outdated become alternatives, and the rule is a merge condition instead of a resolve condition; an answered rejection of a
   bot suggestion no longer needs the owner. A thread opened by a human, or a bot thread neither answered nor outdated, is the
   owner's: the owner merges. The ruleset drops `required_review_thread_resolution`.
4. **Hardened anchor check, also from a worktree.** The role gate releases a kit script only in its exact form, only for the
   main session, from the session root or the root of a worktree that the root's `git worktree list` names. The check never
   trusts the worktree's own git data, runs git without replace objects, grafts, commit-graph, fsmonitor or hooks, and
   compares files by content hash against the merge-base tree, mise configuration included. It is never relaxed for a
   changed script: a branch that changes a checked file gets a refusal that names the fixed fallback, the same command from
   the session root, where the unchanged copy runs (spec, Reuse and UX).
5. **Inputs from files, repository fixed.** No PR or issue text on the command line; files are read once under the file
   rules of the spec, without a word check. The repository comes from the anchor. `issue:leerpunt` checks the target (an open
   issue labelled `leerpunt`) before every write and the account against `leerpunt.accounts` before a closing.
6. **Output budget.** `pr:create`, `issue:leerpunt` and `pr:reply` print one line on success and one on failure; never a
   response body, JSON or stack. The existing scripts get theirs in plan item B6.
7. **Roles and sandbox.** New scripts are for the main session only; existing scripts keep their roles. They run through
   `sandbox.excludedCommands` with the allow from the role gate, not `allow` or `ask` (as 0102, 0119).
8. **Releases go; one bounded refusal.** Out: the MCP exceptions of 0078, 0101 and 0109, the `gh issue` releases, the
   porcelain allow rules, the porcelain reads of subagents and the reviewer (except `gh alias list` and `gh version`, which
   call no API), GitHub tools in `mcpLezen`. The reviewer reads CI from `commits/<sha>/check-runs`. The role gate refuses
   exactly the forms of the spec's replaced-forms table for every role, the main session included, with a message that
   names the replacement literally: a prompt would not reliably show the model the route, a refusal does. This deliberately
   revises R-ROLE-10 and the earlier owner choice "no new refusals" (OV-6), limited to that table; any other form keeps the
   existing default (owner decision OV-13, 2026-12-18).
9. **R-SEC-09** becomes: "the GitHub API only through the kit scripts and `gh api` REST with `--jq`; no `gh` porcelain, no
   GraphQL, no GitHub MCP; `git push` and `git fetch` stay; other MCP read-only, version pinned". R-ROLE-08 loses the
   `pr:resolve` exception for closing a conversation: closing stays refused for every role.
10. **Later scripts** of the same shape (such as `pr:cleanup`, `pr:preflight`) need only a spec and a role-gate row.
11. **Measure first, then three build PRs.** A small measurement PR runs the REST writes and thread reads of the route
    locally and in a cloud session; all pass: the build follows, any refused: the build stops and this ADR returns to the
    owner. Then, in order: (a) `pr:create`, `pr:reply`, the anchor check, the thread rule of `pr:merge`, settings and
    ruleset files; (b) the releases go and the texts are rewritten; (c) `issue:leerpunt`. The owner lands each PR.

## Alternatives

- **Local only (WSL).** Porcelain and GraphQL work there, but the owner also works in the cloud; rejected by the owner.
- **Keep GraphQL resolving, local only.** One exception stays; in the cloud the owner resolves every bot thread by hand.
- **A route per runtime, or GitHub MCP everywhere.** Two routes to teach; MCP costs fixed context and is not always there.
- **Ad hoc `gh api` writes.** Long commands, payloads in context, the role gate judging every endpoint.
- **Keep porcelain reads where they are better.** Per form in use, none is better in every runtime (spec, Roles).
- **A worktree check through the worktree's own git data.** A forged `.git` file, index or replace ref would pass.

## Consequences

- One route in every runtime and fewer tokens per action; measured with `pnpm meting:tokens`, run 4 against run 3, with
  GitHub calls counted apart.
- Accepted by the owner (2026-12-18): the owner switches off "Require conversation resolution before merging" in the `main`
  ruleset directly after build PR (a) lands; the owner's own merges on GitHub lose GitHub's open-thread refusal; residual
  risk of a bot comment that arrives between the thread read of `pr:merge` and its merge call.
- `pr:merge` already lands via REST (`PUT …/pulls/{n}/merge`); whether the cloud proxy allows it is unmeasured, because a
  test merge would land on `main`. The first real `pr:merge` from a cloud session is that measurement; if it is refused,
  landing from the cloud stays with the owner. Nothing else in the route depends on it.
- The scripts run outside the sandbox and write to public PRs and issues; the file rules replace the sandbox's protection.
  Residual risk as in 0119: a process of the own branch can change a file between the check and the start.
- Until a session has an anchor with this change, the role gate refuses the new forms.
