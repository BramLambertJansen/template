# 11: Fixed load

**What to build:** the fixed load of a cloud session is measured, trimmed and given a target, so every consultant call
re-reads less.

**Blocked by:** 07

**Lands:** the owner (settings, token baseline)

**Status:** ready-for-human (after the settings land, the owner runs `/context` in a new cloud session and hands over the output)

**Source:** B2, §5, lesson #1182

- [x] The `/context` dump in the token baseline
- [ ] Unused MCP servers, connectors and plugins switched off; subagents get narrow `tools`
- [ ] `Min ctx` measured again; the fixed-load target filled in in §5
- [ ] `AGENTS.md` back under 90 % of its byte budget (#1182)
