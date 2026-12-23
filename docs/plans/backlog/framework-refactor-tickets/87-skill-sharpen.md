# 87: Sharpening skills from real work

**What to build:** what the retros show twice leads to a changed, shorter or removed skill. This is the loop that takes the place of the measurement rounds for skills.

**Blocked by:** 17, 69, 74

**Lands:** the owner (`.claude/**`)

**Status:** waits

**Source:** P7, D34, D50, D53; `../skills-plugin.md` §5 loop 2; superpowers `writing-skills`, `diagnosing-superpowers`; supermatt `retro`, `writing-for-agents`, `triage`; `prompt-design`

- [ ] `skill-sharpen` reads the retro lines, the friction numbers (D28) and open proposals since the last time, groups what came back, and proposes the lowest form that holds: remove, check, skill, agent text
- [ ] No `file:line` or PR, no finding. The change fits the failure: a forgotten step asks for something else than a wrong choice
- [ ] A changed skill runs the trial tasks it touches, plus the failure that caused the change
- [ ] Proposals are issues with the label `skill-voorstel`; before the work each is checked: true, not already solved, not rejected before
- [ ] It also asks what can go: a skill that nobody loaded (the retro of ticket 69 names the skills used; add that line when it does not), a rule that caught nothing (V5)
- [ ] When: at each kit release, or earlier when the same problem came back twice. The PR names the retro in which the effect should show; if it does not, the change is undone
- [ ] Prompts that keep coming back go through the built-in `fewer-permission-prompts`; its proposal is a settings change, so the owner lands it
- [ ] It takes over the grouping of the retros from ticket 69
- [ ] The retro of ticket 69 stays the only retro; the source skills only sharpen its questions
