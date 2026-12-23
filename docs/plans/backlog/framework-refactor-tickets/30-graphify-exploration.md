# 30: Tool exploration: graphify once under D20

**What to build:** graphify runs once outside the shipped tree and its report ranks the cleanup candidates of plan §9
for stages D and G.

**Blocked by:** 02 (the D20 exception must be in the rulebook first)

**Lands:** the main session (a report in the plan folder; nothing in the tree)

**Status:** done (`../graphify-run.md`); brought forward by the owner on 23 December 2026, together with ticket 71

**Source:** D20, plan §4 step 4 (tool exploration), §10 measured pilots, goal 6

- [x] Pinned release at least 7 days old, no hooks, no telemetry, nothing written to `package.json`, `.claude/` or the
      tree
- [x] Report: per §9 candidate, what the graph shows (callers, dead parts, coupling) and a proposed rank
- [x] One line on what graphify gave beyond the existing `dependency-cruiser`; adopt nothing without a measured gain
