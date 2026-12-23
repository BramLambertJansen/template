# 74: How we make and try a skill

**What to build:** the fixed form in which every next skill is written, tried, credited and shipped, so the tickets after this one only add content.

**Blocked by:** None

**Lands:** the owner (`starter/**`, `.kit/starter.json`, `scripts/**`, an ADR). Ultra: it changes what counts as proof for a text

**Status:** ready-for-agent

**Source:** D31, D32, D53; `../skills-plugin.md` §2 and §6; ADR 0107; `docs/operations/gedragsbaseline.md`

- [ ] **One file for template and starter.** Today `intake` exists twice with small differences, and every next skill would too. The assembly takes a skill from
      `.claude/skills/<name>/`; what differs per repository (commands, routes, who lands) stands in one adapter file that the skill reads. `intake` is the first one moved
- [ ] **Trial.** The recipe says: three to five tasks, written down with their pass criterion before the first run, at least one where the skill must not load, one run each in a
      fresh session on a copy that cannot push. A task that fails runs again after the fix. At most eight runs per skill; still failing then: stop and look at the design again
- [ ] The trial tasks are kept outside what ships, so a later change of that skill runs the ones it touches. A real failure from a retro replaces an invented task
- [ ] ADR 0107 (six runs for one text fix) follows the same lighter form, or the ADR says why a lesson keeps its own
- [ ] One command starts a run and prints the final message, the commands and the price, with a price limit per run. Not built when two skills in a row show that by hand is as easy
- [ ] **Need first.** A skill PR opens with the evidence that it is needed: a retro, lesson, PR or review finding. Without evidence the owner is asked before it is built (D44)
- [ ] **Size.** Words per skill and the total length of the descriptions become rows in `check:budget`, with today's values as the start. Skills that a route or another skill calls get
      `disable-model-invocation`, so they cost no fixed load
- [ ] **Credit.** `plugins/sources.json` (source, path, commit, licence) and `plugins/THIRD-PARTY-NOTICES.md`; the notices ship with the starter. A check refuses a skill whose credit
      line has no source entry. `LICENSE` itself is ticket 45
- [ ] Each new skill starts with the line of ticket 57 that reads an app's extension, when 57 is on `main`
