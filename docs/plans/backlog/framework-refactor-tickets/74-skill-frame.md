# 74: How we make and try a skill

**What to build:** the fixed form in which every next skill is written, tried, credited and shipped, so the tickets after this one only add content.

**Blocked by:** None

**Lands:** the owner (`starter/**`, `.kit/starter.json`, `scripts/**`, an ADR). Ultra: it changes what counts as proof for a text

**Status:** done

**Source:** D31, D32, D53; `../skills-plugin.md` §2 and §6; ADR 0107; `docs/operations/gedragsbaseline.md`

- [x] **One file for template and starter.** Today `intake` exists twice with small differences, and every next skill would too. The assembly takes a skill from
      `.claude/skills/<name>/`; what differs per repository (commands, routes, who lands) stands in one repo file (`.claude/repo.md`, spec shared-skills) that the skill reads. `intake` is the first one moved
- [x] **Trial.** The recipe says: three to five tasks, written down with their pass criterion before the first run, at least one where the skill must not load, one run each in a
      fresh session on a copy that cannot push. A task that fails runs again after the fix. At most eight runs per skill (exceptions: 77 has one task per known defect, 84 and 86 have two or three per changed text); still failing then: stop and look at the design again
- [x] The trial tasks are kept in `plugins/evals/<name>/`, outside what ships; that folder is an owner path for every skill, so a later change of that skill runs the ones it touches. A real failure from a retro replaces an invented task
- [x] ADR 0107 (three runs without and three with a text fix) gets lighter, but keeps at least one run on the old text that fails: that proves the problem was real.
      The owner accepts this by landing the ADR
- [x] One command starts a run and prints the final message, the commands and the price, with a price limit per run. Not built when two skills in a row show that by hand is as easy.
      Done as one line and one filter in the recipe, not as a program (`docs/operations/gedragsbaseline.md`); a program comes back when that turns out to be awkward
- [x] **Need first.** A skill PR opens with the evidence that it is needed: a retro, lesson, PR or review finding. Without evidence the owner is asked before it is built (D44)
- [x] **Size.** Words per skill and the total length of the descriptions become rows in `check:budget`, with the base of the PR as the start (spec skill-size-credit). Only a skill that
      nobody but the user starts gets `disable-model-invocation`: the model cannot load it at all, so not `plan` or `merge-conflicts`. Check the current docs first
- [x] **Credit.** `plugins/sources.json` (source, path, commit, licence; an owner path
      without a rule in `.claude/gates.json`, because a path without a rule is the owner's) and `plugins/THIRD-PARTY-NOTICES.md`; the notices ship with the starter. A check refuses a skill whose credit
      line has no source entry. `LICENSE` itself is ticket 45
- [x] The line that reads an app's extension moved to ticket 57: for a shared skill it stands once, in `starter/.claude/repo.md`

Several PRs: the shared file with `intake`, the trial recipe with the ADR, then size and credit. 75 and 79 to 84 can start after the first two.
