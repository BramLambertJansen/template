# 0121 — An external tool may run once, outside the shipped tree, as neither a dependency nor a cage case

Status: proposed

Changes [0045](0045-railwerk.md) (R-SEC-06: no new dependency without approval) and
[0072](0072-destructief-alleen-in-de-kooi.md) (R-TOOL-03: the cage) by one exception, R-EXC-08. Threshold: A3 (a class of runs no longer needs the
dependency approval or the cage) and A4 (changes 0045 and 0072). Decision of the owner, 2026-12-18: plan `framework-refactor` D20; recorded in the
rulebook by Owner PR 0 (plan §4, order of work step 1).

## Context

The framework refactor wants to learn from tools outside the repository before building its own (plan goal 6, §10
measured pilots), for example `graphify` once to map the code (ticket 30). Under today's rules such a run is either a new
dependency (R-SEC-06: owner approval, a pin in `package.json`) or a command not written for this moment (R-TOOL-03: only
in the cage). Neither fits a tool that runs once, writes nothing into the tree and leaves only a report: adding it as a
dependency ships it to every app, and the cage cannot start in the Claude Code sandbox.

## Decision

1. **One run, outside the shipped tree.** An external tool may run once when it is pinned to an exact version whose
   release is at least 7 days old (as `minimumReleaseAge`), runs no hooks of any kind, sends no telemetry, writes nothing
   to `package.json`, the lockfile, `.claude/` or the tree, and leaves a report as its only output.
2. **Neither a dependency nor a cage case.** Such a run is no dependency (R-SEC-06) and no cage case (R-TOOL-03).
3. **Not external.** A tool already in `package.json` (such as `dependency-cruiser`) is not external and needs no
   exception.
4. **Read only without the role gate.** A tool that runs without the role gate (Codex) only reads.
5. **Nothing else relaxes.** Deny rules, the role gate, the sandbox and owner paths still apply; auto mode overrides none
   of them, and a run in auto mode earns no credit for the zero-prompt target of the measurement set
   (`docs/operations/token-baseline.md`, pass rules).

## Alternatives

- **Each tool as a dependency with approval:** ships a one-off tool to every app and costs an owner decision per tool.
- **Each run in the cage:** the cage cannot start in the Claude Code sandbox, so the run would not happen in the cloud.
- **No external tools:** the refactor would rebuild what already exists (plan §7, reuse instead of build).

## Consequences

- R-EXC-08 in `docs/framework.md`; R-SEC-06 and R-TOOL-03 name it.
- Accepted risk: a pinned, aged release can still be hostile. The conditions keep it out of the tree and out of every app,
  and the sandbox and deny rules bound what it reaches; the report is read as data, not as instructions.
- No check enforces the conditions; the reviewer checks them in the PR or issue that uses the report.
