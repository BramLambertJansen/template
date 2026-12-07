# 0084 — Shielding by the sandbox does not count as an effect

Status: accepted

Revised: 2026-11-12 (#705): alleen de plaatshouders voor `pr:verify` blijven; de afscherming voor de effecttoets vervalt (ADR 0091 punt 2)
Revised: 2026-11-16 (#745): ingekort tot wat nog geldt; de puntnummers zijn ongewijzigd, de oude tekst staat in git
Revised: 2026-11-19: verwijzingen naar verwijderde documenten wijzen naar de opvolger of zijn weg (spec vervallen-documenten-weg)
Revised: 2026-11-20: Alternatieven, `pr:verify` staat nu wel in `sandbox.excludedCommands`, besloten in
[0061](0061-claude-sandbox-werkstraat.md) punt 5 voor de cloud; het restrisico staat daar (spec cloud-pr-route)
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Changes [0083](0083-bewaking-met-minder-wrijving.md) point 2. Threshold: A3
(a safety net becomes narrower) and A4. Trigger: lesson #567 and measurement #591 (6 November 2026), earlier #582. Worked out in:
[spec sandbox-plaatshouders](../specs/sandbox-plaatshouders.md).

## Context

The sandbox puts a placeholder on shielded paths. Measured on 6 November 2026 (Claude Code 2.1.318) these take two
forms: a read-only bind mount of `/dev/null`, a character device 1,3 owned by `nobody` (read refusal, as for `.env`; also for
write paths such as `.bashrc`), and an empty regular file that Claude Code creates on the host for a write-refused path that
did not exist (`.bashrc`, `.mcp.json`, `.claude/commands`). The worktree check of `pr:verify` refused on those placeholders.

## Decision

1. *(withdrawn, see 0091)*
2. **Placeholders on a fixed list do not count.** For an untracked path on the fixed list of Claude Code placeholders
   (`rails/hooks/lib/sandbox-plaatshouders.mjs`), empty without an execute bit and character device 1,3 count as absent in the
   worktree check of `pr:verify`. Content, an execute bit or a path outside the list counts as a change. A new
   placeholder in a new version gives a false report and a lesson; the list grows only with owner approval.
3. **When in doubt, the path counts.** A tracked path or a detection that raises an error fails closed.
4. *(withdrawn, see 0091)*
5. **Only `pr:verify` of the main session counts as evidence** when shipping.

## Residual risk, accepted

`pr:verify` does not see a change to a path on the list that has the shape of a placeholder (a character device 1,3 or an
empty file without an execute bit). In the sandbox such a path cannot be written; CI, the ruleset and the owner merge remain the boundary.

## Alternatives

- **`pr:verify` in `sandbox.excludedCommands`.** It then runs code from the worktree (`scripts/`, `rails/`) outside the sandbox;
  what a subagent changes there, the main session runs without a boundary (0082 point 4). Chosen later after all, because `gh` in a
  cloud session inside the sandbox does not reach the token proxy; the residual risk is accepted in
  [0061](0061-claude-sandbox-werkstraat.md) point 5. This ADR (the placeholders) remains in force.
- **The lists from `.claude/settings.json`.** The write placeholders are built into Claude Code and are not listed there.
- **Owner `nobody` and an mtime from before the session as a marker.** Depends on the uid mapping and the version; the empty
  file in fact has a fresh mtime.
- **Extending `werkmapNegeer`.** Only for `.claude/`, and it also hides real changes.

## Consequences

- `docs/operations/agent-doorloop.md` describes the worktree check with the placeholders.
