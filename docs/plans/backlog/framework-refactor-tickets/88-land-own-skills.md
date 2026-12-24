# 88: The agent lands its own changes to ordinary skills

**What to build:** a change to a skill or agent outside the floor no longer waits for the owner, in a form that cannot reach a protected file.

**Blocked by:** 37, 40, 87

**Lands:** the owner (landing script, path table). Ultra

**Status:** done (#1732; spec [land-own-skills](../../../template/specs/land-own-skills.md), ADR 0129); the box on the first real landing is open

**Source:** D34, P23, D53; `../skills-plugin.md` §7

- [x] This ticket did not exist: D34 waits since 21 December for "a safe form" that nobody had planned
- [x] A closed list of skills and agents that the agent may land; everything else under `.claude/` stays refused, a new file too
- [x] The script checks that the PR touches only the text of those skills (and adds one changelog fragment): no trial task, no rights, hooks, tools or model in the frontmatter
- [x] Conditions: the trial tasks pass (the script sees only the line that says so; the reviewer judges the runs), a `reviewer` approved that head (ticket 37), CI is green
- [x] Never on that list: `security-review`, `deliver`, `migration`, `new-route`, `new-integration`, `spec`, `dependency-vetting`, `reviewer`, `tester`, `skill-sharpen`, every trial task and the trial recipe: who may loosen the test may not land what passes it
- [x] Changes that ship to apps are named in the release notes
- [x] Tests: a floor skill, a changed trial task, a changed `tools` line and a second file in the PR are each refused
- [ ] After landing: the first real change of a listed skill lands this way; name its PR here. It needs a session with the project hooks
