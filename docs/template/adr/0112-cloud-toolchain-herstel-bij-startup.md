# 0112 — In the cloud a startup hook repairs the toolchain after a pin bump

Status: accepted

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-23 (measured run #1668): points 3 and 5, the hook also completes the history of a shallow clone, with one
`git fetch --unshallow` of `main` and at most one more line, only when that fails. The clone is made after the cached setup, so the fetch in
`scripts/cloud-setup.sh` does not reach it.

Revises [0085](0085-worktree-installatie-in-de-sandbox.md) (alternative "Installing from a SessionStart hook outside the
sandbox"), [0061](0061-claude-sandbox-werkstraat.md) (consequence "normal sessions need no new toolchain installation")
and R-TOOL-01, only for new cloud sessions. Also revises the decision on OV-1 of the spec
[cloud-zelfinstallatie](../specs/cloud-zelfinstallatie.md) (23 November 2026). Threshold: A3 (a hook runs an
installation outside the sandbox without asking) and A4 (changes 0061 and 0085). Trigger: incident of 25 November 2026.
Elaboration: [spec cloud-toolchain-zelfherstel](../specs/cloud-toolchain-zelfherstel.md).

## Context

The environment on claude.ai/code runs the setup script (`scripts/cloud-omgeving.sh`, which runs
`scripts/cloud-setup.sh`) once, on the state of that moment, and then reuses a snapshot. That snapshot only expires when
the field or the allowed hosts change, not when a pin in `mise.toml` or `package.json` goes up. After the bumps to pnpm
12.21.0 and Node 26.13.0 every new cloud session started with Node 26.11.1 and pnpm 11.28.2; `feiten.mjs` refused, and
the repair was manual work of the owner. Every Renovate bump repeats that. Agents blamed the script or the network,
because the message does not name the cache.

## Decision

1. **A SessionStart hook repairs the toolchain**, only with `CLAUDE_CODE_REMOTE=true` and only on `source: startup`.
   Locally and on `resume`, `clear`, `compact` and `fork` everything stays as in 0085 and 0061.
2. **The hook code comes from the anchor** (`rails/hooks/` on `main`, ADR 0045), in its own SessionStart entry with a
   timeout of 600 s; the existing `session-start` stays at 30 s. For this hook the loader refreshes the anchor and on
   parallel unpacking never deletes an intact folder.
3. **Detection without worktree code**: the hook reads the pins as text and applies the same rules as
   `scripts/kit/toolchain.mjs`. If everything is right, it does nothing, without network.
4. **Installing only if the input of the installation equals the anchor**: `scripts/cloud-setup.sh`, `scripts/kit/` and
   the configuration of mise, pnpm and lefthook in every form their documentation names, tracked and untracked and
   ignored, compared on content (blob hashes without filters, not via the index or the working-tree diff of git) and
   without fsmonitor or external diff from the worktree. Then it runs
   `scripts/cloud-setup.sh` from the worktree, synchronously, and stops it with its whole process group before its own
   timeout. If the input differs, it does not install.
5. **One line in the context**, only on repair, a reason not to repair, or failure; the session always starts. In the
   cloud the message of `feiten.mjs` names the cache as the likely cause, with one repair route.
6. R-TOOL-01: the owner installs the toolchain locally with `scripts/bootstrap.sh`; in the cloud via the environment, and
   after a pin bump via this hook.

## Alternatives

- **Do nothing; the owner changes the field after every bump** (OV-1 option a): manual work on every Renovate bump, and
  until then no cloud session can work.
- **Repair on every session start** (option c): after `resume` the worktree has been written by the agent; the reason
  why 0085 rejected it still holds.
- **Installing on every fresh clone, without comparison with `main`**: the field ran once, not per session on the chosen
  branch. A hook that does do that runs, as root outside the sandbox, the configuration of every branch, also one an
  agent pushed.
- **The session runs the script itself, without asking**: the Bash tool cannot write `~/.local` (sandbox, measured
  19 November), and it shifts the boundary to the agent.

## Consequences

- In a cloud session that starts with an outdated cache, only installation input equal to `main` runs as root and
  outside the sandbox: work that went through CI, the ruleset and the owner merge. `node_modules` and the mise
  installations from the cache are not compared. `pnpm install` with the lockfile of `main` does not recheck the files
  when `node_modules/.modules.yaml` is right, and `pnpm exec lefthook install` then runs `node_modules/.bin/lefthook` as
  root. Accepted residual risk: the cache comes from the owner's field, and an agent can only write `node_modules` in the
  sandbox in its own session, not in the cache of a next one. The same holds for the git configuration in `.git/` during
  the script itself: only the comparison is hardened against it, not every git call of mise, pnpm or lefthook. `.git/` is
  not pushed; on `startup` it comes from the platform's clone, before the agent does anything. Between the comparison and
  the script (at most a second) another process can still change the input; on `startup` no agent process runs yet, so
  that stays an accepted residual risk.
- The comparison only protects against differing installation input outside `.claude/`. The SessionStart hooks
  themselves (the stubs in `.claude/hooks/`, among them `laden.mjs`) and the `env` from `.claude/settings.json` come from
  the worktree of the chosen branch and already run as root, before this comparison. That risk already existed before
  this ADR (ADR 0045, 0061) and does not change here; the boundary for it stays CI, the ruleset and the owner merge, and
  the owner's choice of the branch on which he starts a cloud session.
- On a branch with a pin bump that is not yet on `main`, the hook does not repair; then the field stays the route.
- Until the field changes, every new session repeats the installation (about one and a half minutes with Node present).
- A hook or loader change only works after the merge (0045); the hook code must run on Node 22 (cold VM).
- 0061 and 0085 get a `Herzien:` line in the same PR (R-CI-05).
