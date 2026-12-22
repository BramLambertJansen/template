# 0102 — The main session reads the log of a red CI job with its own script, outside the sandbox

Status: accepted

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Revised: 2026-12-18: point 2, `pnpm pr:log *` is no longer in `permissions.ask` (owner decision, plan
`framework-refactor` Appendix B item 13): an `ask` rule prompts even where the role gate allows the command, which
stopped baseline run 3. It stays in `sandbox.excludedCommands` and out of `allow`, so every form the role gate does not
allow still prompts
Revised: 2026-12-22: changed by [0120](0120-one-github-route.md) point 4: the hardened anchor check, also from a registered worktree root

Changes [0061](0061-claude-sandbox-werkstraat.md) point 5 (one more command outside the sandbox) and
[0069](0069-agent-merge-niet-kritiek.md) point 4 (the anchor check also applies to this script, without the mode). Threshold: A3 (a
new command outside the sandbox) and A4. Elaboration: [spec](../specs/ci-log.md). Decision of the owner, 2026-11-21:
anchor check, just like `pr:merge` and `pr:resolve`.

## Context

On a red CI run the agent fetches the log of the red job. `gh run view --log-failed` does not work inside the sandbox
(lesson #679) and `gh pr …` goes via GraphQL in the cloud, which the proxy refuses. Since spec `agent-recepten` the route is in
the recipe card: three separate `gh api` calls (runs of the commit, red jobs, log). A log is tens of kilobytes in size
(measured: 54 KB for one job); the agent reads the saved file and searches for `##[error]` itself. That costs every CI round
several turns and a lot of context. `gh` reaches the token proxy only outside the sandbox (`sandbox.excludedCommands`); `gh api *`
is already allowed there (R-TOOL-02), so the extra exposure is one script that only reads.

## Decision

1. **One own script.** `pnpm pr:log <nummer>` reads from GitHub the head of the PR, the runs on that commit, the red jobs and
   their log, and shows per red job only the lines around each `##[error]`, bounded. It writes nothing: no comment,
   no status, no file. Every call is `gh api <endpoint>` without a writing option, with `node_modules/.bin` removed from the
   PATH (like the merge script).
2. **Outside the sandbox, under an anchor check.** `pnpm pr:log *` goes into `sandbox.excludedCommands` and into `permissions.ask`, like
   `pr:merge` and `pr:resolve`.
   The role gate lets only exactly `pnpm pr:log <nummer>` through without a prompt, only for the main session, from the repo root, with
   scripts, rails and host files equal to the anchor and no `gh`, `git` or `node` in `node_modules/.bin` (the check of
   0069 point 4, without the mode: reading does not depend on who merges). Every other form that recognisably starts the script,
   it refuses for every role.
3. **Not subagents.** A subagent gets a refusal; the main session supplies the result, as with `pr:verify`.

## Alternatives

- **Only the recipes from the card:** works, but costs three calls per CI round and a log of tens of kilobytes in
  the context.
- **Without an anchor check, like `pr:verify`:** smaller, but then a script changed on the own branch runs outside the
  sandbox; the owner chose the anchor check.
- **Also requiring the mode `niet-kritiek`:** ties a read action to the choice of who merges; in an app with mode `eigenaar`
  the agent could no longer read its own CI log.
- **Letting the reviewer run the script (#898):** a subagent that starts code outside the sandbox is a new boundary; that
  requires its own decision.

## Consequences

- A red CI run costs the main session one call and a bounded output instead of three calls and a full log.
- Accepted risk: the script reads via `gh` in its own process out of sight of the role gate, just like the merge script and the
  close script. The boundary is the anchor check: a script changed on the own branch gets no right.
- Accepted risk: via an interpreter or its own script any role can call `gh` without an anchor check; the role gate does not see that
  (R-ROLE-10).
- Window: until a session has an anchor with this change, the role gate does not know `pnpm pr:log`, while the
  `settings.json` from the worktree already puts it outside the sandbox. The rule in `ask` then gives a prompt: that is the boundary until
  the anchor has the change. In the build PR the agent runs the script once, after that prompt (decision of the owner,
  2026-11-21; accepted risk: that one time the branch code runs outside the sandbox without an anchor check). That applies to every new command outside the sandbox: the rule in the
  role gate only comes with the anchor.
- R-TOOL-02 names the command; R-DOC-09 applies: the new exception gets a table test.
