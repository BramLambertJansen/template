# 11: Fixed load

**What to build:** the fixed load of a cloud session is measured, trimmed and given a target, so every consultant call
re-reads less.

**Blocked by:** 07

**Lands:** the owner (settings, token baseline)

**Status:** ready-for-human (the owner runs `/context` in a cloud session and hands over the output); first on the frontier

**Source:** B2, §5, lesson #1182; O24 (`../framework-refactor-review.md`): one session on 16 December showed about 90K
fixed load, of which 46.1K MCP tools, 5.4K MCP instructions and 7.8K skill descriptions. The same mix in a measurement
run is likely, not proven, and it is not known which MCP servers the platform adds that the owner cannot switch off.

- [ ] The `/context` dump of a session started as a measurement run is (`create_session`) in the token baseline
- [ ] Unused MCP servers, connectors and plugins switched off; subagents get narrow `tools`
- [ ] `Min ctx` measured again; the fixed-load target filled in in §5
- [ ] `AGENTS.md` back under 90 % of its byte budget (#1182); this part does not wait for the dump
