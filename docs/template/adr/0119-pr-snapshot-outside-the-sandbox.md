# 0119 — The main session fetches the generated schema files from CI with its own script, outside the sandbox

Status: proposed

Revised: 2026-12-18: point 3, `pnpm pr:snapshot *` is no longer in `permissions.ask` (owner decision, plan
`framework-refactor` Appendix B item 13): an `ask` rule prompts even where the role gate allows the command. It stays in
`sandbox.excludedCommands` and out of `allow`, so every form the role gate does not allow still prompts
Revised: 2026-12-22: changed by [0120](0120-one-github-route.md) point 4: the hardened anchor check, also from a registered worktree root
Revised: 2026-12-24: changed by [0124](0124-account-module-in-core.md) point 6: point 1, the script also writes `src/core/api/db/schema.ts`, the third generated file, under the same checks
Revised: 2026-12-26: by [0131](0131-schema-from-ci-in-an-app.md) points 2, 3 and 4: points 3 and 4 do not hold for an app from the starter, which has its own command; nothing changes for the template

Changes [0061](0061-claude-sandbox-werkstraat.md) point 5 (one more command outside the sandbox) and
[0069](0069-agent-merge-niet-kritiek.md) point 4 (the anchor check also applies to this script, without the mode), along the
lines of [0102](0102-pr-log-buiten-de-sandbox.md). Threshold: A3 (a new command outside the sandbox that writes files) and A4.
Decision of the owner, 2026-12-18: a separate script under the anchor check, so that a planned run is not stopped by a prompt.

## Context

A cloud session has no Docker, so `pnpm db:generate` cannot build `db/schema.snapshot.sql` and `src/api/db/schema.ts`. The
cloud route reads both files from the log of the red `gate:slow (check:snapshot)` job and checks their sha256
(`pnpm db:generate --van-pr <nr>`, `scripts/kit/snapshot-van-ci.mjs`). It needs `gh`, which reaches the token proxy only
outside the sandbox. `pnpm db:generate *` stays in `permissions.ask` because it starts Docker (WS-03). So the cloud route
asked every time, and the first baseline run (`docs/operations/token-baseline.md`) stood still on that prompt for hours.

## Decision

1. **One own script.** `pnpm pr:snapshot <nummer>` does what `db:generate --van-pr <nummer>` does: it reads the log of the
   red job through `gh api` without a writing option, checks the sha256 of each file and writes only
   `db/schema.snapshot.sql` and `src/api/db/schema.ts`. `db:generate --van-pr` keeps working and keeps asking.
2. **No write through a link.** Before it writes, the script refuses when a target or one of its parent directories is a
   symlink or anything other than a regular file or directory, checks that the real path stays inside the repository and
   opens the file without following a link. The anchor check covers the code, not the targets it writes to.
3. **Outside the sandbox, under the anchor check.** `pnpm pr:snapshot *` goes into `sandbox.excludedCommands` and into
   `permissions.ask`, like `pr:log`. The role gate lets only exactly `pnpm pr:snapshot <nummer>` through without a prompt,
   only for the main session, from the repo root, with scripts, rails and host files equal to the anchor and no `gh`,
   `git` or `node` in `node_modules/.bin` (0069 point 4 without the mode, as in 0102). Every other form that recognisably
   starts the script, it refuses for every role.
4. **Not subagents.** A subagent gets a refusal; the main session runs it.

## Alternatives

- **`db:generate` from `ask` to `allow`:** weakens WS-03; a script that starts Docker would run outside the sandbox without
  a prompt and without an anchor check.
- **The prompt stays:** a planned run stops on it (plan C13).
- **Running the script inside the sandbox:** `gh` does not reach GitHub there.

## Consequences

- The cloud route for a migration runs without a prompt when the anchor check holds.
- Accepted risk: content from the CI log of the own branch lands in two generated files. The sha256 only proves that the
  content arrived whole, not where it came from; the files are generated, CI regenerates and compares them
  (`check:snapshot`), and the owner merge stays the boundary.
- Accepted residual risk: a process running at the same moment can swap a parent directory for a link between the check
  and the open, and an existing target that is a hard link is written through. Both need a process of the own branch
  that already runs; `git commit` (lefthook) already runs branch code outside the sandbox (0061).
- Window: as with 0102, until a session has an anchor with this change, the role gate does not know `pnpm pr:snapshot` and
  the rule in `ask` gives a prompt.
- R-TOOL-02 names the command.
