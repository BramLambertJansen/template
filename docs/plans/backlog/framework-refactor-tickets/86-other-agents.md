# 86: The other agents: architect, developer, tester and docs

**What to build:** each agent file holds only what that role needs, is the same in template and app, and is tried like a skill.

**Blocked by:** 74, 77, 79, 80, 84

**Lands:** the owner (`tester` is a floor agent; `.claude/**`, `starter/**`)

**Status:** built, the owner lands it

**Source:** D31; `../skills-plugin.md` §3 (Agents); plan §10 (Roles); ticket 14

- [x] One source per agent for template and starter; the differences in a last section of the agent file (spec shared-agents); the line that reads the app's extension is derived with it (spec app-extensions). For the reviewer the heading "Finding or question" is already equal (ticket 77)
- [x] Harvest per role: what the source agents and skills say and ours do not, only when a retro or finding shows the need
- [x] What a skill now says (`tdd`, `debug`, build skills) goes out of the agent text
- [x] Rights, model and effort stay as they are. Folding a role or a smaller model is another question (ticket 28)
- [x] `docs`: is it used at all? Count over the last 100 PRs; not used: propose to the owner to drop it
- [x] Tried as in ticket 74, two tasks per agent that changed: six passed (eight runs, two repeated because the copy held the text of its own task; results in the PR); the pay-off of the harvest is judged in the retros
