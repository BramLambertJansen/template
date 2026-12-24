# 83: Skill `dependency-vetting`

**What to build:** before a package or tool is proposed to the owner, it is proven to be the real one, starting from the project itself and not from a search result.

**Blocked by:** 74

**Lands:** the owner (floor skill)

**Status:** ready-for-agent

**Source:** `../skills-plugin.md` §3; supermatt `dependency-vetting`; R-SEC-06; plan §10 (admission check)

- [ ] Trust runs from the project's own site or repository to the exact install command; a mismatch stops it
- [ ] It also covers a plugin, a skill from elsewhere and an MCP server, with the admission check of plan §10
- [ ] The result is a short advice for the owner: need, alternative without a dependency, licence, age, upkeep. The owner's approval stays needed
- [ ] The same skill in the starter: an app adds packages more often than the template does
- [ ] Tried as in ticket 74, one with a look-alike package name; nothing is installed
