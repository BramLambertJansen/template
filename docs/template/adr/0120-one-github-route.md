# 0120 — One GitHub route: kit scripts that print a conclusion, `gh api` REST underneath

Status: accepted

Revised: 2026-12-18 (#1513, measurement `docs/operations/github-rest-meting.md`): point 3, a thread is outdated when its root has
`subject_type` `line` and `line` null; `position` is not read (it was 1 on an outdated comment).
Revised: 2026-12-18 (#1513): point 4, files come only from the worktree (`git ls-files`), never from `TMPDIR` (an excluded
command sees `/tmp`, not the sandbox's directory); the root-copy fallback lapses; `pr:create` falls back to MCP in the
cloud and, locally, to one `gh pr create` command that the owner runs in a terminal (owner decision, 2026-12-18; the one exception to "no terminal work for the owner").
Revised: 2026-12-18 (#1513): point 2, reads may carry `--allow-escape-sequences`, without which `gh` refuses a failed log.
Revised: 2026-12-22 (cloud measurement, owner decision): point 2, `--allow-escape-sequences` only when `gh` asks for it (`gh` 2.89
in the cloud does not know it); point 11, build PR a lands in two parts, a1 (`pr:create`) and a2 (`pr:reply`);
point 5, the repository is that of `origin`, which must equal the one `.claude/gates.json` in the anchor names; an app names none, so
there `origin` decides (accepted risk: the role gate refuses a changed remote, a write it does not see it misses).
Revised: 2026-12-22 (owner decision): point 3, the ruleset of the starter keeps `required_review_thread_resolution` until the
starter's own merge script checks the threads.
Revised: 2026-12-23 (measured run #1668): point 1, `pr:create` takes `--draft` as its last word; without it the PR is a normal one;
the cloud fallback of point 4 may carry `draft: true`.
Point 5, a text file directly in the ignored `.pr-text/` is accepted too: a file that `git status` shows made `pr:verify` refuse.
Revised: 2026-12-23 (build PR b): point 8, the starter's settings keep their `gh pr` and `gh run` allow rules, because the starter has none of
the replacing scripts and refuses none of these forms; a GitHub MCP tool without a row of its own gets the unknown-task row of the card.
Revised: 2026-12-24 (ticket 90, spec external-plugins, owner decision): point 9, `context7` need not be version pinned, because its server cannot be;
it stays read-only and the role gate keeps asking per call.
Revised: 2026-12-24 (ticket 63, owner decision): point 5 has one exception, `pnpm starter:release` with its own fixed second repository
([0130](0130-release-to-the-starter-repository.md)); point 10 covers only scripts on the repository of the anchor.
Revised: 2026-12-27 (#1785, confirmed by the owner landing it): points 2 and 4 and the principle "one named fallback": for
opening a PR the cloud fallback has a second form. In a cloud session without the MCP tool the main session opens the PR with the one
`gh api` command that the refusal of `pr:create` prints (spec github-route, AC-26), not through a kit script. The role gate adds no question:
a prompt depends on the permission mode of the session, as `pr:create` itself opens a PR without one.
Revised: 2026-12-30 (spec read-design-link, confirmed by the owner landing it): point 9, `claude-artifacts` need not be version pinned either, because its server
cannot be; it is for reading only: `.claude/settings.json` refuses its known writing tools and the role gate keeps asking per call.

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
and unfilterable payloads. Kit scripts run only from the session root.
`pr:resolve` resolves threads through GraphQL, which fails in the cloud, while the ruleset refuses a merge with an unresolved
thread; REST can answer a thread but not resolve it.

## Decision

The route serves three owner principles: stable first (the same form locally and in the cloud; where a measurement shows
it cannot be, one named fallback); no terminal work for the owner (owner actions are clicks only, except the local `pr:create` fallback); one reachable toolbox
(`docs/operations/recepten.md`, to which the session start and every refusal point). The card grows from use: a needed form
that worked becomes a card row, otherwise a missing-recipe lesson.

1. **A kit script per recurring action** that prints only its conclusion: `pr:verify`, `pr:log`, `pr:merge`, `pr:snapshot`,
   `pr:reply` (replaces `pr:resolve`, which keeps no release), new `pr:create` (a normal PR from title and body files;
   `pr:ready` lapses) and `issue:leerpunt`.
2. **REST only.** Scripts and ad hoc reads use `gh api` REST with `--jq`: no porcelain that calls the API, no GraphQL, and
   no GitHub MCP except the one fallback of point 4. The main session reads freely: every read-only `gh api` call on its
   own repository gets the role gate's allow, so it keeps the read power MCP gave; writes go only through the kit scripts.
3. **Threads: answer, and `pr:merge` guards.** `pr:reply` answers a bot thread via REST and resolves nothing. `pr:merge`
   refuses unless every review thread was opened by a bot and either has an answer from an account in `leerpunt.accounts`
   after its last bot comment or is outdated. This changes 0098 point 2: answered (b) and outdated (c) become alternatives,
   and the rule becomes a merge condition. Every other thread is the owner's: the owner merges. The ruleset drops
   `required_review_thread_resolution`.
4. **Hardened anchor check, also from a worktree.** The role gate releases a kit script only in its exact form, only for the
   main session, from the session root or a worktree root that the root's `git worktree list` names. The check trusts no git
   data of the worktree, skips replace objects, grafts, commit-graph, fsmonitor and hooks, and compares files by content
   hash against the merge-base tree; it is never relaxed for a changed checked file. Fallback: each script has one fixed REST,
   MCP, UI or terminal step (spec); a copy from a separate session root lapses (revised 2026-12-18): `pr:create` uses MCP
   `create_pull_request` in the cloud, which the role gate does not refuse there for the main session (the permission
   prompt stays), and locally the owner runs one `gh pr create` command in a terminal (owner decision, the one exception to "clicks only"), and `issue:leerpunt` puts the lesson in the PR body, filed after landing.
5. **Inputs from files, repository fixed.** No PR or issue text on the command line; files are read once under the file
   rules, without a word check. The repository comes from the anchor.
6. **Output budget.** New scripts and `pr:reply` print one line, never a body or stack; existing scripts in plan B6.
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
11. **Measure first, then build PRs a, b, c** (spec github-route); any refused measurement: stop, back to the owner.

## Alternatives

- **Local only, or GraphQL resolving locally.** Works in WSL, but the owner also works in the cloud.
- **A route per runtime, or GitHub MCP everywhere.** Two routes to teach; MCP costs fixed context and is not always there.
- **Ad hoc `gh api` writes.** Long commands, payloads in context, every endpoint judged by the role gate.
- **A worktree check through the worktree's own git data.** A forged index or replace ref would pass.

## Consequences

- One route, fewer tokens per action; measured as run 4 against run 3 with GitHub calls counted apart.
- Accepted by the owner: own merges on GitHub lose the open-thread refusal; a bot comment can land between the thread read of
  `pr:merge` and its merge call; the first real cloud `pr:merge` is the measurement of that REST call, and if refused,
  landing from the cloud stays with the owner.
- Where a GitHub MCP server is configured its fixed context remains, for the one fallback (a permission prompt).
- Safety net: more than 3 GitHub refusals or retries in a run (counted by `pnpm meting:tokens` from run 4) and the owner is
  asked whether to bring back the MCP read tools as a second route.
- The scripts run outside the sandbox and write to public PRs and issues; residual risk as in 0119.
