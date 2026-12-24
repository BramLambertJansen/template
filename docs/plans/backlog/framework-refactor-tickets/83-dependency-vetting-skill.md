# 83: Skill `dependency-vetting`

**What to build:** before a package or tool is proposed to the owner, it is proven to be the real one, starting from the project itself and not from a search result.

**Blocked by:** 74

**Lands:** the owner (floor skill)

**Status:** done (#1708), except the trial with a real package

**Source:** `../skills-plugin.md` §3; supermatt `dependency-vetting`; R-SEC-06; plan §10 (admission check)

- [x] Trust runs from the project's own site or repository to the exact install command; a mismatch stops it
- [x] It also covers a plugin, a skill from elsewhere and an MCP server, with the admission check of plan §10
- [x] The result is a short advice for the owner: need, alternative without a dependency, licence, age, upkeep. The owner's approval stays needed
- [x] The same skill in the starter: an app adds packages more often than the template does
- [ ] Tried as in ticket 74, one with a look-alike package name; nothing is installed. Three of the four tasks passed. The task with a real package has no result: the project's page was out of reach in every run, so "proven" was never seen; the first real package shows it
