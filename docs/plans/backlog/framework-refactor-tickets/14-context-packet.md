# 14: Context packet after compaction

**What to build:** a helper, or the consultant after a compaction, picks up from a short packet made by `reviewpakket`
with a role option, instead of re-reading the branch.

**Blocked by:** 07

**Lands:** the main session

**Status:** ready-for-agent

**Source:** B3, §7, R-WORK-14. Pattern: Pocock `handoff`

- [ ] A role option (builder, reviewer, consultant) selects what the packet holds
- [ ] Packet size is capped and tested
- [ ] The consultant compaction step names the packet
