---
status: approved # #478
namespace: rolhek-dicht
template: mini
---

# Role gate fails closed on a failure

## Goal

A role gate that does not start, crashes or hits its timeout no longer lets the tool call through: `onFailure: "block"` on the
PreToolUse entry of the role gate ([ADR 0045](../adr/0045-railwerk.md) point 3, revised). Trigger: finding P9 of the
review of 3 November 2026.

## Roles and who sees what

n/a — tooling for the main session and subagents in Claude Code; no app users.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|

n/a — no routes.

## Copy the shape of

- `test/hooks/workflow-script.test.ts` — read `.claude/settings.json` and pin a hook entry
- `test/hooks/role-gate-script.test.ts` — run the role gate as a process with real stdin
- `scripts/kit/toolchain.mjs` — pre-check with a message that names the fix

## Acceptance criteria

- **rolhek-dicht/AC-1** — Given `.claude/settings.json`, then `"onFailure": "block"` is on the hook object
  (`hooks[0].onFailure`) of the PreToolUse entry that starts `.claude/hooks/role-gate.mjs`. No other hook object, under
  any event, has the key. The test reads all events and entries. Test: `test/hooks/role-gate-closed-settings.test.ts`
- **rolhek-dicht/AC-2** — The timeout of the role gate stays 10 seconds. The build PR measures the whole chain, `node
  .claude/hooks/role-gate.mjs` with a real anchor (stub, loader, hash check), with a warm cache and with a cold cache (first
  call after a new anchor), and puts the median and maximum with the machine in the PR description. If the maximum is above
  2 seconds, the build stops and a new decision PR comes first. Test: `test/docs/role-gate-closed-docs.test.ts`
- **rolhek-dicht/AC-3** — Version check on Claude Code 2.1.314 or newer. `onFailure` arrived in 2.1.295; the minimum is set
  higher, so the message names the minimum itself and not what a version can do:
  `scripts/doctor.sh` in full and with `--machine` gives exit 1 for an older or unreadable version, with
  `✗ Claude Code <versie> is too old: the minimum is 2.1.314` or
  `✗ Claude Code version unreadable: the minimum is 2.1.314`, and below it `  → update Claude Code`. Without `claude` on the
  path (CI) the doctor skips the check with a line that says so.
  `werkstraat session-start` puts the same message in the context for a version that is too old or unreadable. A table test covers
  older (2.1.313 too), equal, newer, unreadable and absent. `scripts/doctor.sh`, `docs/ENVIRONMENT.md` and R-ROLE-09 name the
  same number as `MIN_CLAUDE_VERSION`. Only the first build (#478) records in its description what a version below 2.1.295 does
  with the unknown key, and stops for a decision PR if that version rejects the hook or the whole file; a PR that only raises the
  minimum does not measure this again. Test: `test/hooks/claude-version.test.ts`, `test/scripts/doctor-claude-version.test.ts`,
  `test/docs/role-gate-closed-docs.test.ts`
- **rolhek-dicht/AC-4** — With `block`, invalid output is also a failure. A test runs every output form of the role gate
  as a process (deny, ask, allow, context only, empty) and requires: exit code 0 or 2, and stdout empty or one JSON object with only
  the field names from the Claude Code docs for PreToolUse (`hookSpecificOutput.hookEventName`, `permissionDecision`,
  `permissionDecisionReason`, `additionalContext`, and only next to `allow` also `updatedInput`, spec cloud-netwerkvorm AC-28). Test: `test/hooks/role-gate-output.test.ts`
- **rolhek-dicht/AC-5** — Docs that would be untrue after the build go along: R-ROLE-09 in `docs/framework.md` (role gate closed on
  every failure; workflow and effect open on timeout; metrics hook, notification, status line always open), the comment in
  `.claude/hooks/loader.mjs` ("timeout … fail-open"), `docs/ENVIRONMENT.md` (minimum version and why). The rulebook does not
  grow net: bytes of `docs/framework.md` before and after in the PR. Historical places (ADR 0046, spec `agent-merge`) stay
  as they are; this revision of 0045 takes precedence. Test: `test/docs/role-gate-closed-docs.test.ts`

## Reuse and UX

n/a — no UI. Message of the doctor verbatim as in AC-3.

## Data changes (with grants)

n/a — no table or migration.

## Open questions

- **OV-1 ✅ decided** — `onFailure` on the workflow (Stop, SubagentStop)? No: according to the Claude Code docs the field has
  no effect there, and PostToolUse cannot stop anything after the fact.
- **OV-2** — Make the fallback measurable with a threshold, or through lessons? Recommendation: lessons (every block by a failure
  is one, at the third the owner decides); it needs no new metrics code, and the metrics hook does not see such a block now.
