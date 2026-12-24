# 87: Sharpening skills from real work

**What to build:** what the retros show twice leads to a changed, shorter or removed skill. This is the loop that takes the place of the measurement rounds for skills.

**Blocked by:** 17, 69, 74

**Lands:** the owner (`.claude/**`)

**Status:** part 1, the skill, done (#1713); part 2, the line in the retro that names the skills used, built, the owner lands it (#1718)

**Source:** P7, D34, D50, D53; `../skills-plugin.md` §5 loop 2; superpowers `writing-skills`, `diagnosing-superpowers`; supermatt `retro`, `writing-for-agents`, `triage`; `prompt-design`

- [x] `skill-sharpen` reads the retro lines, the friction numbers (D28) and open proposals since the last time, groups what came back, and proposes the lowest form that holds: remove, check, skill, agent text
- [x] No `file:line` or PR, no finding. The change fits the failure: a forgotten step asks for something else than a wrong choice
- [x] A changed skill runs the trial tasks it touches, plus the failure that caused the change
- [x] Proposals are lesson issues (label `leerpunt`, the only one R-WORK-13 allows, so no `skill-voorstel`); before the work each is checked: true, not already solved, not rejected before
- [x] It also asks what can go: a skill that nobody loaded (the retro names the skills used, spec retro/AC-9), a rule that caught nothing (V5)
- [x] When: at each kit release, or earlier when the same problem came back twice. The PR names the retro in which the effect should show; if it does not, the change is undone
- [x] Prompts that keep coming back go through the built-in `fewer-permission-prompts`; its proposal is a settings change, so the owner lands it
- [x] It takes over the grouping of the retros from ticket 69
- [x] The retro of ticket 69 stays the only retro; the source skills only sharpen its questions

`skill-creator` is not used: the trial recipe of ticket 74 does this work (answer for ticket 90).
