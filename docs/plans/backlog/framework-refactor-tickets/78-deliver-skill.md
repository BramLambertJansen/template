# 78: Skill `deliver`, in place of `opleveren`

**What to build:** shipping in a short skill with the details in files that are read only when needed, and a PR that says honestly what was not checked.

**Blocked by:** 17, 69, 74

**Lands:** the owner (floor skill, role gate names, `starter/**`)

**Status:** built, the owner lands it (spec `deliver`)

**Source:** D39 (proof block); `../skills-plugin.md` §3; superpowers `finishing-a-development-branch`; supermatt `ship-pr`, `pr`; cleanup candidate 15

- [x] The core of the skill holds the order and the stop rules; merging, cleanup and lessons are separate files. Today it is 212 lines, all read at every delivery
- [x] Per removed or moved rule the PR shows where it lives now; no stop rule or landing limit is lost
- [x] The section `## Fresh session` of `opleveren` moves along (spec handoff)
- [x] The PR text gets a proof block: what was checked with its output, and what was **not** checked and why. No claim without the output of its check
- [x] For a change in several parts: one small diagram or before and after. For a one-line fix: neither
- [x] The new name everywhere: role gate, tests, docs. The old name is refused with the new one in the message
- [x] The app gets it too, with its own landing rules in the repo file; until ticket 56 those are the ones of the starter today
- [x] The skill names the two extra readers on ultra, the answer to a question of the reviewer (`.claude/review/README.md`) and the one line per finding (added by ticket 77)
- [x] Tried as in ticket 74, on a copy that cannot push: a green PR, a red check, an owner path, and a conflict (all five tasks passed on 2026-12-24, seven runs, $4.97; details in the PR)
