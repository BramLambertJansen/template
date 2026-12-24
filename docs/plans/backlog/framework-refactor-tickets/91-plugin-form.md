# 91: The skills as a plugin that other projects can use

**What to build:** the process skills in plugin form, so a project without the template can use them too. The content is there by then; this is the packaging.

**Blocked by:** 57, 74 to 84, 86, 87

**Lands:** the owner (`.claude/**`, `scripts/**`)

**Status:** waits for a second project that uses the skills (owner, 24 December 2026). Nothing is built; the reading line of ticket 57 stays until then

**Source:** D31, D35, D36; `../skills-plugin.md` §2

- [ ] `plugins/core`, `plugins/kit` and `plugins/factory` with a `marketplace.json`; `core` names nothing of the template, checked by a script
- [ ] The compose script, its linter and the sources of floor skills are owner paths; the closed list of ticket 88 moves to the new source paths
- [ ] `scripts/kit/skills-compose.mjs` writes `.claude/skills/` and `.claude/agents/` from the source; CI refuses a difference. Every session keeps running the skills of its own branch
- [ ] An app's extension becomes one text with its skill (D35); a linter allows only adding or narrowing, on a floor step only adding. It replaces the reading line of ticket 57. Composing
      inserts at the place an addition names (spec app-extensions); the spec of this ticket settles how the linter knows a floor step
- [ ] Guard, hooks and settings stay in `.claude/` (D36)
- [ ] Proof: the generated files equal those of before, and `core` works in an empty repository without the template

Last on purpose. Until a second project uses the skills, plain files with one source (ticket 74) do the same work, and moving finished skills costs less than building
every skill through a new script. The part stays in the plan (D44).

## Looked into on 24 December 2026

The owner chose to wait: the template and the apps already have the skills, so building now changes nothing for them. For whoever picks this up:

- **A smaller first step exists.** A marketplace file can point at the skills where they stand, without `plugins/core` and without the compose script: an entry with
  `"source": "./"`, `"strict": false` and `"skills": ["./.claude/skills/debug", ...]`. Tried in a copy with Claude Code 2.1.358: it passed `claude plugin validate`, and three
  skills installed into an empty project. Not tried: whether the skills work there, and installing through claude.ai.
- **It needs one change to the skills first.** The install copies the whole repository, `.claude/repo.md` included. The link `../../repo.md` in the skills below then points at the
  repo file of the template, not at that of the project. The other project also needs a repo file of its own to fill in.
- **Candidates for `core`:** `intake`, `plan`, `council`, `debug`, `tdd`, `handoff`, `merge-conflicts`. `deliver` has detail files written for the template.
- The rest of the list above (the move, composing, the linter for extensions) then follows when a project or app needs it.
