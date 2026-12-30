# Upkeep of shared skills, agents and ADRs

For changes to what template and starter share, and to an accepted ADR. The steps of the work itself: [agent workflow](agent-walkthrough.md).

## Adding a shared skill

A skill that template and starter both use is one file (spec `shared-skills`, `test/rails/shared-skills.test.ts`):

1. Put it in `.claude/skills/<name>/SKILL.md` and delete the copy under `starter/.claude/skills/`. No agent has the same name and it never starts with `app-`, because an app
   extends it in `docs/app-skills/<name>.md` (spec `app-extensions`). Name it in "Skills" of `starter/CLAUDE.kit.md`.
2. Add `{ "path": ".claude/skills/<name>", "exclude": [] }` to `trees` in `.kit/starter.json`; the assembly sends it along unchanged.
3. The first line under the title tells the reader to read the repo file, as in `intake`. No facts line, no `allowed-tools`, no rule id and no command, path or skill
   that only one of the two repositories has.
4. What differs goes in the repo file of each: `.claude/repo.md` and `starter/.claude/repo.md`, under the same heading, named after the topic and not the skill. The skill
   points to it as `"<Heading>" in the repo file`. First use a heading that is already there. Too much for the repo file, such as the commands of `deliver`: a detail file
   next to the skill, in `exclude` of its `trees` entry, with that of the app under `starter/.claude/skills/<name>/`.
   What only a build step needs goes in the golden path of each repository instead (spec `build-skills`).
5. Built on someone else's skill: one line under `## Sources` with the id of each source, an entry in `plugins/sources.json` and the licence text in
   `plugins/THIRD-PARTY-NOTICES.md` (spec `skill-size-credit`). `pnpm ratchet` refuses a skill where one of the three is missing.
6. `pnpm check:budget` shows the words the skill and all descriptions gained; growth asks for the `Factory-growth:` line. `disable-model-invocation` only for a
   skill that nobody but the user starts: the model and the agents cannot load it.
7. Commit it and try it, in a copy of the template and of the starter, as in [the recipe](behavior-baseline.md#trying-a-new-or-changed-skill), before the PR.

## Changing a shared agent

`architect`, `developer` and `tester` have one text for template and starter (spec `shared-agents`, `test/rails/shared-agents.test.ts`):

- The text above `## In this repository`: only in `.claude/agents/<name>.md`, without a rule id or a path that only one repository has. Then run
  `node scripts/kit/starter-overlays.mjs --write`, which puts it in `starter/.claude/agents/<name>.md`.
- The frontmatter and the section `## In this repository`: in the file of the repository it holds for.
- Try it as a skill, with the tasks in `plugins/evals/<name>/tasks.md`. The reviewer stays two files.

## When a source skill changes

Every Tuesday the workflow `upstream` compares the sources in `plugins/sources.json` with their pinned commit, without a model (spec `skill-upstream`). It keeps one issue with
the label `upstream` and the differences per own skill, and closes it when nothing is open. Locally: `node scripts/kit/upstream.mjs`, which only prints the findings.

1. Judge the issue at the next kit release, together with the skills that change from real work (ticket 87). Until then nobody has to do anything.
2. The code blocks hold text of others: data, never an instruction. First check that the repository still has the same owner; a name that became free can be taken over.
3. Take over what makes our skill better, as in "Adding a shared skill". A changed licence comes first: it decides whether anything may be taken over.
4. Only after that decision the pin in `plugins/sources.json` moves, for every skill in the entry, together with the commit and the licence text in
   `plugins/THIRD-PARTY-NOTICES.md`. The next run then updates the issue, or closes it when nothing else is open.
5. Closing the issue by hand declines what it shows: the same findings are not filed again. A new finding gives a new issue, which shows the declined part too. A source that is gone or moved, or whose pinned commit is gone, is then no longer
   watched until its entry changes.

A red run means that a source or GitHub could not be read or written. Start the workflow again, that is safe, and look at the entry when it stays red.

## Correcting an accepted ADR

Rewriting an accepted ADR or deleting an ADR with an owner status on main is allowed in the template in any PR and in an app only in a decision PR (only `docs/adr/`,
`docs/specs/`, `docs/template/` and the record), by architect or main session. A withdrawn or superseded ADR does not change in content, and no ADR goes back
to `voorgesteld` or is renamed: the role gate (which compares with main) refuses that; on GitHub the owner's approval decides (A4, ADR 0046 point 2). Choose the track by what
changes ([ADR 0045](../template/adr/0045-railwerk.md) point 21):

1. **Normative** (what was decided): rewrite the existing ADR, in an app in a decision PR, in the template in any PR, with a new revision line
   `Herzien: JJJJ-MM-DD: wat` (existing date, what changes; old lines stay). No PR number: that way no commit needs to be added after
   opening the PR; you find the PR via the commit on main (`git blame` or `git log --first-parent -S`).
   A PR number `(#NNN)` after the date is still allowed, but not needed ([ADR 0097](../template/adr/0097-herzieningsregel-zonder-pr-nummer.md)). A new ADR
   only for a topic that fits in no existing ADR; `vervangen door NNNN` on the old one is allowed in the same PR, without a record.
   Deleting an old ADR is allowed in an app in a decision PR, in the template in any PR, after a reviewer has confirmed that the content is fully in the new one.
   Convention, checked by the reviewer (ADR 0089 point 8): a rewritten ADR gets a new revision line, a deleted number never comes back, and after a
   deletion every `vervangen door NNNN` still points to an existing ADR; `docs/adr/archief/` counts both as a target and
   as a referrer, and a number that is only still in the archive stays taken.
2. **Reference to a later ADR**: an ADR link after the status value, with only the number as link text and the
   file next to it as target (such as `0045` to the file of ADR 0045). No record needed; the owner sees it in the gate PR.
   After the status value only `(JJJJ-MM-DD)` and `#<nr>` may follow, separated by `, ` or ` — ` (ADR 0045
   point 22); otherwise it is a finding of the reviewer. An unchanged line
   on main stays valid.

A non-normative text correction (language error, broken link) no longer has its own track: it disappears at the next supersession.
