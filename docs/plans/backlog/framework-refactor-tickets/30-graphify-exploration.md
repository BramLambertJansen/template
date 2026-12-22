# 30: Tool exploration: graphify once under D20

**What to build:** graphify runs once outside the shipped tree and its report ranks the cleanup candidates of plan §9
for stages D and G.

**Blocked by:** 02 (the D20 exception must be in the rulebook first)

**Lands:** the main session (a report in the plan folder; nothing in the tree)

**Status:** ready-for-agent; can run any time, at the latest before stage G

**Source:** D20, plan §4 step 4 (tool exploration), §10 measured pilots, goal 6

- [ ] Pinned release at least 7 days old, no hooks, no telemetry, nothing written to `package.json`, `.claude/` or the
      tree
- [ ] Report: per §9 candidate, what the graph shows (callers, dead parts, coupling) and a proposed rank
- [ ] One line on what graphify gave beyond the existing `dependency-cruiser`; adopt nothing without a measured gain
