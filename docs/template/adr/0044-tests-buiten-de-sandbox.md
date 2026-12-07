# 0044 — Tests outside the sandbox: the runner

Status: accepted
Revised: 2026-11-20: punt 5, de uitzondering op "Overige opdrachten buiten de sandbox houden hun prompt" voor drie
commando's uit [0061](0061-claude-sandbox-werkstraat.md) punt 5 (spec [cloud-pr-route](../specs/cloud-pr-route.md))
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Supersedes 0009, with the corrections from 0025 point 4 and
0027 point 6. Threshold: A4. Consolidation without a change in substance
(owner decision 2026-10-21, 0038 Consequences).

## Context

On Linux/WSL2 the sandbox of Claude Code is the security boundary (`docs/framework.md` §8). Commands that need the local stack
run outside it, with the privileges of the owner and without a proxy. They load files that the agent can write locally:
tests, configs of Vitest, Playwright and Drizzle, `node_modules`, `package.json`, `.npmrc`, `mise.toml`, compose files and
`.env.local`. `ask` and CODEOWNERS do not stop that, because local writing happens before any review. From the sandbox,
`localhost` is not reachable, and on Linux opening a Unix socket is only possible for all sockets at once.

## Decision

1. **Runner container** (was 0009 option a). Everything that loads agent code and needs the stack (database, UI and
   generator checks and `gate:slow`) runs via `scripts/runner.sh` in a container with fixed arguments: only `compose.yaml`
   and `db/test.env`, never an override file or `.env.local`. CI runs the same script, so local = CI.
2. **Isolation** (was 0009 option a). The runner (pinned image, the same Node major as `mise.toml`; for e2e the Playwright image
   of exactly the version in use) sits only on an internal network with its own test Postgres without ports, which refuses `postgres`
   from that network. Repo and `node_modules` read-only, no capabilities, `no-new-privileges`, caches in tmpfs, one
   output directory that the host never executes.
3. **Host files protected** (was 0009). What the host executes before the container (scripts, package and install files,
   `mise.toml`, compose files, `db/test.env` and the runner configs) is protected. The script refuses to start if one
   of them differs: locally from the merge base with `origin/main` (unreadable → refuse with the message `git fetch origin`), in
   CI from `HEAD` (was 0025 point 4). The exact list is in `scripts/runner.sh`.
4. **Way out only for the owner** (was 0009, 0025 point 4, 0027 point 6). The owner can skip the host check with a flag
   after reading the change. The agent never uses that flag, nor a local `CI=true` or a direct
   Docker command.
5. **Fixed runner checks without a prompt** (was 0027 point 6). `pnpm test:db`, `pnpm ui:check` and `pnpm gate:slow` may run exactly like this
   without a repeated run prompt when main allows `autoRunner` and all host files are unchanged. Other
   commands outside the sandbox keep their prompt, except `git commit`, `git push origin HEAD` and `pnpm pr:verify`
   ([0061](0061-claude-sandbox-werkstraat.md) point 5).
6. **Changed host code in the disposable CI** (was 0027 point 6). The main session waits with `pnpm pr:verify`, reads the actual
   results and fixes red checks; missing runner evidence does not go to the owner as a routine chore.
7. **Isolation proven** (was 0009). A test proves that from the runner a connection to the internet and to the host,
   logging in as `postgres` and writing in the repo fail.

## Alternatives

- **Deliberate risk, review only** (was 0009 option b): the owner approves every run after reading tests and configs. In
  practice the prompt is approved without reading; a prompt injection then has full access.
- **Postgres via a Unix socket in the sandbox** (was 0009 option c): `allowAllUnixSockets` also opens the Docker socket (root on
  the host) and does not solve UI checks and e2e.
- **Having the owner start every runner** (was 0027): replaced by fixed checked commands and CI.

## Consequences

- The runner commands are in `excludedCommands` (with ` *` for arguments) and in `ask`; the role gate explicitly allows the fixed
  runner checks with unchanged host code (was 0009, 0027).
- A run costs a few seconds extra; e2e starts Vite and Hono in the container, and `node_modules` must have Linux binaries.
- Residual risk: the runner runs tests written by the agent without a prompt. The container is the boundary for that; the
  host check beforehand covers only the host files, not the tests themselves.
