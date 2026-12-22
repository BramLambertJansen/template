# 11: Fixed load

**What to build:** the fixed load of a cloud session is measured, trimmed and given a target, so every consultant call
re-reads less.

**Blocked by:** 07

**Lands:** the owner (settings, token baseline)

**Status:** ready-for-human (after #1626: 79.4K, target at most 80K; open are the dump of a session started with `create_session`,
`Min ctx`, narrow `tools` and `AGENTS.md`); first towards round 1

**Source:** B2, §5, lesson #1182; O24 (`../framework-refactor-review.md`): one session on 16 December showed about 90K
fixed load, of which 46.1K MCP tools, 5.4K MCP instructions and 7.8K skill descriptions. The same mix in a measurement
run is likely, not proven, and it is not known which MCP servers the platform adds that the owner cannot switch off.

- [x] The `/context` dump of a cloud session in the token baseline (#1625)
- [ ] The same dump of a new session after the second round, started as a measurement run is (`create_session`); the
  dumps after #1625 and #1626 are recorded, how those sessions were started is not
- [x] Unused MCP servers, tools and plugins switched off (#1625, #1626); no loaded tool came from a connector
- [ ] Subagents get narrow `tools`
- [x] The fixed-load target filled in in §5
- [ ] `Min ctx` measured again
- [ ] `AGENTS.md` back under 90 % of its byte budget (#1182); this part does not wait for the dump
