# 0061 — Daily work inside the Claude Code sandbox

Status: accepted
Revised: 2026-11-04 (#555): point 3, `git merge origin/main` and fast-forward fail in the sandbox when they bring along a shielded
self-loading path ([0082](0082-zelfladend-sandbox-en-leeslijst.md))
Revised: 2026-11-07 (#623): alternative "Set up project store, cache and state again", revised by
[0085](0085-worktree-installatie-in-de-sandbox.md): in a worktree the agent installs `node_modules` frozen, with store,
cache and state under the temporary directory; point 4 stays
Revised: 2026-11-16 (#745): shortened to what still applies; the point numbers are unchanged, the old text is in git
Revised: 2026-11-20: point 5 and Alternatives, `git commit *`, `git push origin HEAD`, `gh api *` and `pnpm pr:verify *`
run outside the sandbox, the first two and `pr:verify` without a prompt, with an accepted residual risk (owner; spec
[cloud-pr-route](../specs/cloud-pr-route.md))
Revised: 2026-11-25: Consequences, "normal sessions ask for no new toolchain installation" does not hold in a new cloud session
(`startup`) when the environment cache is from before a pin bump: then a hook installs without asking, only when the
installation input equals `main` ([0112](0112-cloud-toolchain-herstel-bij-startup.md) points 1 and 4)
Revised: 2026-11-21: changed by [0102](0102-pr-log-buiten-de-sandbox.md) point 2, point 5: `pnpm pr:log *` also runs outside
the sandbox, in `ask`, and the role gate releases only exactly `pnpm pr:log <nr>` under the anchor check
Revised: 2026-11-23 (#899): point 5, `pnpm meting *` also runs outside the sandbox, so that `pnpm meting --trend` in the cloud
fetches PRs and CI runs through `gh`; not in `allow`, so according to the permission rules (owner)
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-18: changed by [0119](0119-pr-snapshot-outside-the-sandbox.md) point 3, point 5: `pnpm pr:snapshot *` also runs
outside the sandbox, in `ask`, and the role gate releases only exactly `pnpm pr:snapshot <nr>` under the anchor check
Revised: 2026-12-22: changed by [0120](0120-one-github-route.md) point 7, point 5: `pnpm pr:create *` also runs outside the sandbox; the role gate
releases only its exact form under the anchor check
Revised: 2026-12-22: changed by [0120](0120-one-github-route.md) point 7, point 5: `pnpm pr:reply *` runs outside the sandbox and replaces the close
script of 0098, which leaves the list and `ask`; the role gate releases only its exact form under the anchor check
Revised: 2026-12-23: changed by [0120](0120-one-github-route.md) points 2 and 8, point 5: the allow rules for `gh pr` and `gh run` go; the role gate
refuses those forms and releases the main session's own `gh api` reads

Revised: 2026-12-24: point 5, `node scripts/kit/signal-search.mjs *` and `node scripts/kit/retro.mjs *` also run outside the sandbox, so that their `gh` reads
work in the cloud; not in `allow` (owner; spec [retro](../specs/retro.md) AC-13)

Threshold: A3, making agent permissions explicit and widening them in a targeted way. Elaboration: [spec](../specs/claude-sandbox-werkstraat.md).

## Context

The owner wants Claude Code on Ubuntu/WSL to run pnpm, ordinary commits, feature branch pushes and PR creation without
recurring owner tasks. The friction was measured earlier in
the study of 13 October (S-1, G-3). This is the trigger from framework §1.

The current mise selection `pnpm = "11"` gives 11.28.5 locally, while `packageManager` prescribes 11.28.2.
A targeted bwrap trial with only the own temporary directory writable gave a SQLite warning with 11.28.5 during
the automatic version switch, followed by 11.28.5 with exit code 0. The already present 11.28.2, started directly,
did give 11.28.2 with exit code 0; that exact pnpm gave 3.9.9 with exit code 0 for `exec prettier --version` in the same trial.
`mise exec -- betterleaks version` gave 1.9.0 with exit code 0. These are limited probes,
not proof of a full Claude Code session. So opening the global pnpm caches has not turned out to be necessary.

A real Git fixture with a local bare remote and a read-only `.git/config` and `.git/hooks` let `git push origin HEAD`
succeed. The upstream variant gave two config write errors despite exit code 0. So for Git, too, the exit code alone
proves too little; the daily form avoids registering an upstream.

## Decision

1. `package.json` stays the only source of the exact pnpm version. Mise derives its selection from it without a shell;
   the existing setup installs that version in advance. Daily work uses the installed version directly.
   An invalid pin or a wrong actual version stops; silently falling back does not count as success. This decision
   authorizes no mise upgrade.
2. Claude gets an explicit `autoAllowBashIfSandboxed: true` and targeted permissions for ordinary Git and gh commands.
   `ask`, `deny`, the role gate, hooks from `main`, CI and GitHub still apply. Subagents get no push or PR write permission.
3. The daily push form is `git push origin HEAD` from a feature branch. PR creation uses an explicit `--head`
   with the work branch and `--body-file`. A push from `main`, deleting main, force, `--all`, `--mirror`,
   skipping hooks, a PR merge through gh/API and self-review are still not allowed. A local `git merge origin/main`, fast-forward and
   the existing safe cleanup of task branches stay allowed. If they bring along a path that the sandbox shields, they fail
   in the sandbox ([0082](0082-zelfladend-sandbox-en-leeslijst.md)). Setting an upstream gets no new automatic
   permission.
4. Git metadata writes in the main checkout and the worktree use exclusively Claude's built-in support.
   Do not make a `.git` allowlist, the global pnpm store or mise installations writable. Only if a real gh log trial
   turns out to need cache writes may exactly `~/.cache/gh` become writable; never `~/.config/gh`.
5. The sandbox duty, the existing runner exceptions, network domains, the shielding of secrets, supply chain settings,
   `verifyDepsBeforeRun` and all quality checks are kept. The change applies to Claude Code, not to Codex.
   In addition, `git commit *`, `git push origin HEAD`, `gh api *` and `pnpm pr:verify *` run outside the sandbox, locally and
   in the cloud. Reason: in a cloud session the sandbox does not reach the platform's signing service and token proxy;
   `gh` gave 401 and a commit could not be signed (spec `cloud-pr-route`, F1 and F2). Commit, push and `pr:verify`
   are in `allow`, so no prompt appears; `gh api` is not there and follows the permission rules. `deny`, `ask` and the role gate
   still apply.

## Alternatives

- Making the global pnpm cache or toolchain writable: enlarges the executable content that can later be loaded outside the
  sandbox, while direct use of the pinned version already succeeds.
- Setting up the project store, cache and state anew: extra installation and configuration work without a shown need.
- Skipping hooks: at odds with the existing boundaries.
- Recurring manual version corrections, pushes and PR creation: leaves the measured friction in place.

## Consequences

One-time setup runs through the existing setup; normal sessions need no new toolchain installation.
The owner review and the merge stay the acceptance. Protected paths and task mandates do not change.

Residual risk, accepted (point 5): `git commit` starts lefthook and `pnpm pr:verify` starts `scripts/` from the worktree, both
outside the sandbox and without asking first, also on the owner's machine. What a subagent changes under `scripts/` or `rails/`,
the main session runs unprotected at the next commit. Only the role gate up front stands in between
([0082](0082-zelfladend-sandbox-en-leeslijst.md) point 4); CI, the ruleset on `main` and the owner merge stay the boundary.
`gh api` outside the sandbox also applies to subagents; there the role gate lets only reading REST calls through.
