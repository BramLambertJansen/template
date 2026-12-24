# 75: Skill `handoff`: stop and go on in a fresh session

**What to build:** when a piece of work is done or a session has to stop, the consultant writes a short handover by itself and says exactly what to type to go on. The design calls this skill `context`.

**Blocked by:** 74

**Lands:** the owner (`.claude/**`, `starter/**`)

**Status:** done (#1706; spec handoff), except one check by hand

**Source:** D39, O25; `../skills-plugin.md` §3; supermatt `handoff`; ticket 14

- [x] The handover holds goal, decisions, state with branch and SHA, next step and paths, and points to what is already in the PR instead of repeating it
- [x] It names when a large read goes to a helper that returns only the conclusion (the "subagent reads" of D39), in one or two lines
- [x] Offered once, only when a piece is really finished; never in the middle of a long task. Asked for, it works at any moment
- [ ] It works in a local session, a cloud session (tried) and a project thread, local and thread by hand after the landing; where the container disappears, the handover goes where it survives
- [x] The headings for a helper (R-WORK-14) stay where they are. The ledger and earlier compaction do not come back: tried and rejected (ticket 14, part C)
- [x] The status line shows the share of the context in use (O25), from the landing on and in a new session
- [x] Tried as in ticket 74. One task: a fresh session goes on from the handover alone and asks nothing that was already decided
