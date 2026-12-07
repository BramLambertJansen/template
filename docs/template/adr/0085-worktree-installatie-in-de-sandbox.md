# 0085 — The agent installs dependencies in a worktree, inside the sandbox

Status: accepted
Revised: 2026-11-10 (#672): gewijzigd door [0088](0088-tests-naar-vermogen.md): het gevolg over de unit-tests die in de sandbox
falen (ze slaan over met een melding; CI blijft het bewijs)
Revised: 2026-11-24 (leerpunt #944): punt 1, in een cloudsessie (`CLAUDE_CODE_REMOTE=true`) installeert de agent ook in de
hoofdcheckout, met `--config.confirm-modules-purge=false`; lokaal blijft de hoofdcheckout bij de eigenaar. Het gevolg over
Stop-hooks op een `node_modules` die de agent kan beschrijven geldt daar dus ook ([spec cloud-werkmap-herstel](../specs/cloud-werkmap-herstel.md))
Revised: 2026-11-25: alternatief "Installeren vanuit een SessionStart-hook buiten de sandbox", in de cloud alleen bij
`startup` gekozen door [0112](0112-cloud-toolchain-herstel-bij-startup.md) punt 1–4: de hookcode komt van het anker, eigen
timeout, en installeren alleen als de installatie-invoer gelijk is aan `main`; lokaal en bij hervatten blijft het afgewezen
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Revises the trade-off in [0061](0061-claude-sandbox-werkstraat.md) (alternative "Setting up the project store, cache and
state anew"); the global pnpm store stays unwritable. Threshold: A3 (a command is allowed automatically) and A4.
Trigger: measured friction (7 November 2026). Worked out in: [spec claude-sandbox-werkstraat](../specs/claude-sandbox-werkstraat.md)
AC-10 up to and including AC-12.

## Context

Sessions via Remote Control each run in a worktree under `.claude/worktrees/`, without `node_modules`. In the sandbox
`pnpm install` fails (global store outside the write boundary: `ERR_SQLITE_ERROR`), every `pnpm <script>` refuses on
`verifyDepsBeforeRun: error` and `feiten.mjs` refuses ("toolchain ontbreekt … draai bootstrap.sh"). Agents tried pnpm
again and again and improvised; in five worktrees there were three workarounds (a real directory, a symlink to the main checkout,
nothing). The trial in a worktree, inside the sandbox: `pnpm install --frozen-lockfile` with store, cache and state under `$TMPDIR`
succeeded in 12.7 s; after that `typecheck`, `lint`, `format:check` and `feiten.mjs` succeeded with verification on. The files
are copies (1 link), nothing shared with the global store or the main checkout; about 0.5 GB of store and 0.27 GB per worktree.

## Decision

1. **In a linked worktree the agent installs `node_modules` itself**, exclusively frozen according to the committed
   lockfile, inside the sandbox, with store, cache and state under `os.tmpdir()`. Node, pnpm, mise and the git hooks stay with
   the owner (`scripts/bootstrap.sh`, R-TOOL-01); so does the main checkout.
2. **One script, with node:** `scripts/kit/worktree-install.mjs` refuses outside a linked worktree and when `node_modules`
   is a symlink, and then runs `pnpm install --frozen-lockfile` with those three directories. Not via a `pnpm` script: that
   fails without dependencies on `verifyDepsBeforeRun`.
3. **A literal allow rule** for `node scripts/kit/worktree-install.mjs` in `.claude/settings.json`. `pnpm install *`
   and the other install forms stay on the ask list.
4. **The gate is `feiten.mjs`**, the first step of every session: the message of `scripts/kit/toolchain.mjs` names, in a
   worktree, that command instead of `bootstrap.sh`.

## Alternatives

- **Global store writable:** the hard links share files with all projects (measured: 14 links on one `package.json`).
- **Installing from a SessionStart hook outside the sandbox:** clashes with 0061; lifecycle scripts and pnpm configuration come
  from a worktree that the agent can write; the hook also runs on resume and the timeout is already largely used up.
- **Symlink to the `node_modules` of the main checkout and verification off:** turns off a check, shares mutable state,
  and fails with `EROFS` on temporary directories.
- **Literal `pnpm install …` in the allow list:** the ask rule `pnpm install *` takes precedence, and `$TMPDIR` differs per
  user.
- **Doing nothing:** `feiten.mjs` and the stop hooks then do not work in a worktree.

## Consequences

- The Stop hooks run `pnpm exec …` outside the sandbox in the worktree, so code from a `node_modules` the agent can
  write; that already applies in the main checkout and with this decision also comes to apply in worktrees.
- In the sandbox about 382 unit tests fail because of the sandbox itself (nested bubblewrap, temporary directories outside the
  write boundary); they stay unchanged and CI is the evidence.
- The store under the temporary directory is disposable; cleaning up a worktree also cleans up its `node_modules`. The cloud
  (`scripts/cloud-setup.sh`) does not change. The build PR updates the docs that now name a shorter install form.
