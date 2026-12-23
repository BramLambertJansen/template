# 11: Fixed load

**What to build:** the fixed load of a cloud session is measured, trimmed and given a target, so every consultant call
re-reads less.

**Blocked by:** 07

**Lands:** the owner (settings, token baseline)

**Status:** done (#1625, #1626, #1629): 79.4K by `/context` (was 99.2K), `Min ctx` 78K (was 93K)

**Source:** B2, §5, lesson #1182; O24 (`../framework-refactor-review.md`): one session on 16 December showed about 90K
fixed load, of which 46.1K MCP tools, 5.4K MCP instructions and 7.8K skill descriptions. The same mix in a measurement
run is likely, not proven, and it is not known which MCP servers the platform adds that the owner cannot switch off.

- [x] The `/context` dump of a cloud session in the token baseline (#1625)
- [x] A new session after the second round, started as a measurement run is (`create_session`): only its total was
  measured (`Min ctx` 78K), no `/context` split per part
- [x] Unused MCP servers, tools and plugins switched off (#1625, #1626); no loaded tool came from a connector
- [x] Subagents get narrow `tools` (`developer`, `tester`, `docs`; the other two had them)
- [x] The fixed-load target filled in in §5
- [x] `Min ctx` measured again: 78K, was 93K
- [x] `AGENTS.md` back under 90 % of its byte budget (#1182); 89.9 %; the notice starts at 85 % and stays
