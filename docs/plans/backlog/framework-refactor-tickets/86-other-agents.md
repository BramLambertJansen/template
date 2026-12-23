# 86: The other agents: architect, developer, tester and docs

**What to build:** each agent file holds only what that role needs, is the same in template and app, and is tried like a skill.

**Blocked by:** 74, 77, 80

**Lands:** the owner (`tester` is a floor agent; `.claude/**`, `starter/**`)

**Status:** waits

**Source:** D31; `../skills-plugin.md` §3 (Agents); plan §10 (Roles); ticket 14

- [ ] One source per agent for template and starter; the differences in the adapter file (ticket 74)
- [ ] Harvest per role: what the source agents and skills say and ours do not, only when a retro or finding shows the need
- [ ] What a skill now says (`tdd`, `debug`, build skills) goes out of the agent text
- [ ] Rights, model and effort stay as they are. Folding a role or a smaller model is another question: see "Planned, no ticket yet" in the README
- [ ] `docs`: is it used at all? Count over the last 100 PRs; not used: propose to the owner to drop it
- [ ] Tried as in ticket 74, two tasks per agent that changed; the pay-off of the harvest is judged in the retros
