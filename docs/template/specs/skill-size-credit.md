---
status: approved
namespace: skill-size-credit
---

# Size and credit of a skill

## Goal

A PR shows how many words a skill gained, and a skill built on someone else's work names its source, with the licence sent along (ticket 74 part 3,
`docs/plans/backlog/skills-plugin.md` §2 and §9). Needed for size: a shared skill is in the manifest, so its growth is no factory growth any more, while it reaches every app.
Ultra: it changes two safeguards.

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| author of a skill | names growth on the `Factory-growth:` line; adds the source entry, the notice and the credit line in one PR | treat the line as consent |
| reviewer | compares the licence text, NOTICE and change line with the source at the pinned commit, and judges `pattern` or `text` | — |
| owner | lands every PR that touches `plugins/`, a skill or the manifest | — |

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route.

## Integration

n/a — no external call. Comparing a source with its pinned commit is ticket 89.

## Copy the shape of

- `scripts/kit/budget.mjs`: `agentChanges()`, a pure function over both sides whose rows join the growth lines.
- `scripts/kit/check-docs.mjs`: `indexWithoutFile()` inside `docsShrink()`, a strict rule that never goes into the baseline.
- `test/rails/skill-trial.test.ts`: `plan()` and `pathLevel()` on the real repository.

## Reuse and UX

Reused: `check:budget` with its base, line and notices; the ratchet; the manifest. No new command, script file, dependency or screen.

### Size, in `scripts/kit/budget.mjs` (binding)

- A skill is a tracked `.claude/skills/<name>/SKILL.md`; its size is the number of words of the whole file, as `wc -w` counts. The start value is the base of the PR; no file holds totals.
- The descriptions row is the sum over those skills of the words in `description`, with indented lines below the key included and a lone `>` or `|` mark (also `>-`, `|-`) not.
- **It grows** when a skill has more words, a skill is new, or the descriptions together have more words. Growth is asked per skill, not net: every skill is loaded on its own.
- `starter/.claude/skills/` does not count. `starter/` is product (budget-per-pr/AC-1), a session here does not load those descriptions, and ticket 84 moves those skills to
  `.claude/skills/`. A skill that moves that way is new here, and the reason on the line says so.

Output, a row only when its two numbers differ, each with the prefix `check:budget: `, and `-` for a side without the skill:

- `skill <name>: <old> -> <new> words`
- `skill descriptions: <old> -> <new> words in total`
- When the factory itself does not grow: `a skill grows; <the same ending as for an agent>`. With a raised agent too, one line: `an agent is raised and a skill grows; …`.
- Growing rows follow the growth lines: `notice: ` outside a pull request and in an app, and also printed by `pnpm pr:preflight`, there without `notice: ` only when it refuses growth that the body does not declare (pr-body-preflight/AC-3). A row that shrinks is only in `check:budget` and has no `notice: `.
- With a skill that grows no line starts with `no growth: `.

### Credit (binding)

**In the skill** the section is exactly one line: the ids, separated by commas, and the path of the notices:

```text
## Sources

`supermatt`, `mattpocock-skills`. Licences: `plugins/THIRD-PARTY-NOTICES.md`.
```

**`plugins/sources.json`**: per source one pinned commit, and per skill the paths and the `use`: `pattern` (only ideas) or `text` (wording taken over, also in part). A new skill is
read at the pinned commit; moving the pin is a decision for every skill in the entry, or the repository gets a second entry with its own id. `version` is optional.

```json
{
  "sources": [
    {
      "id": "supermatt",
      "repository": "https://github.com/svyatov/supermatt",
      "version": "0.22.0",
      "commit": "6e83db0481765b6afbe7e855fd4d9e2281c8fd9e",
      "licence": "MIT",
      "copyright": ["Copyright (c) 2026 Matt Pocock", "Copyright (c) 2026 Leonid Svyatov"],
      "skills": { "intake": { "use": "pattern", "paths": ["skills/grilling"] } }
    },
    {
      "id": "mattpocock-skills",
      "repository": "https://github.com/mattpocock/skills",
      "version": "1.2.3",
      "commit": "6acc160e4e0cd062dbbbd7a1b26ae92855edf07e",
      "licence": "MIT",
      "copyright": ["Copyright (c) 2026 Matt Pocock"],
      "skills": { "intake": { "use": "pattern", "paths": ["skills/productivity/grilling"] } }
    }
  ]
}
```

**`plugins/THIRD-PARTY-NOTICES.md`**: a title, one sentence, and per source a heading `## <id>`, a line with repository, commit and version if there is one, and the literal licence file in
a `text` block. For Apache-2.0 the block also holds the NOTICE of the source if it has one, and for `text` a line says what was changed (`docs/plans/backlog/skills-plugin.md` §9).

**Accepted licences**, each with the phrase that its block must hold: `MIT` ("Permission is hereby granted, free of charge") and `Apache-2.0` ("Apache License"). Any other is refused until
the owner adds it to that list. `copyright` may be an empty list for `Apache-2.0` only.

**The check** is a rule of `scripts/kit/check-docs.mjs`, in `docsShrink()` behind `inTemplate()`: strict, never in the baseline, and not in an app. It reads `.claude/skills/*/SKILL.md` and
`starter/.claude/skills/*/SKILL.md`; the key under `skills` is the name of the folder. Keys `docs:credit:<…>`.

**Shipping:** only the notices go to the starter, in `files` of `.kit/starter.json`, at the same path, class `kit`: an update replaces them together with the skills. Nothing in an app reads
`sources.json`.

## Acceptance criteria

Size: in a temporary repository through the command. Credit: on made-up files, and once on the real repository, where `intake` has three sources, so an empty set is red.

- **skill-size-credit/AC-1** — Given the template on a pull request, when a skill has more words than on the base, a skill is new, or the descriptions together have more words, then
  the check exits 1 with the rows above, also when the skill is in the manifest and the factory does not grow; with a `Factory-growth:` line it exits 0 with the same rows. A
  description over two lines counts whole. Test: `test/rails/budget.test.ts`
- **skill-size-credit/AC-2** — Given the same, when a skill has fewer words or is gone, then its row is there and it asks no line; when no skill changed, or only one under
  `starter/.claude/skills/`, there is no skill row. A renamed skill gives two rows, `skill <old name>: 100 -> - words` and `skill <new name>: - -> 100 words`; the second one asks the line, as a new skill in
  AC-1, and there is no descriptions row when that total is equal. Test: `test/rails/budget.test.ts`
- **skill-size-credit/AC-3** — Given a skill that grows and one that shrinks, when the check runs outside a pull request or in an app, then the growing row starts with `notice: `, the
  shrinking one does not, and it exits 0. Test: `test/rails/budget.test.ts`
- **skill-size-credit/AC-9** — `pnpm pr:preflight` prints the growing rows of the committed head, and not the shrinking ones. Test: `test/scripts/pr-preflight.test.ts`
- **skill-size-credit/AC-10** — Given a factory that does not grow, when a skill grows, then one line starts with `a skill grows; `, or with `an agent is raised and a skill grows; ` when an agent is
  raised too, and no line starts with `no growth: `. When the factory grows as well, only the factory line asks. Test: `test/rails/budget.test.ts`
- **skill-size-credit/AC-4** — Given a skill with `## Sources`, then it is refused when the section is not that one line, an id stands in it twice or has no entry, or the entry does not name this
  skill. Every file with the heading is checked, also when both trees have a skill of that name. A skill without the heading passes, except as in AC-5. Test: `test/rails/skill-credit.test.ts`
- **skill-size-credit/AC-5** — Given an entry, then it is refused when for a skill it names no file with that name, in either tree, has its id in `## Sources`. Test: `test/rails/skill-credit.test.ts`
- **skill-size-credit/AC-6** — Given `plugins/sources.json`, then it is refused when it is missing while a skill has `## Sources`, is not JSON, or has a double id, or an entry with a missing or empty
  field (except `version`, and `copyright` for `Apache-2.0`), a commit that is not 40 hexadecimal characters, a repository that does not start with `https://`, a licence outside the list or a
  `use` other than `pattern` and `text`. Two ids with one repository pass. Test: `test/rails/skill-credit.test.ts`
- **skill-size-credit/AC-11** — An entry is refused when the notices have no heading `## <id>` with a code block that holds the phrase of its licence and every `copyright` line. Test: `test/rails/skill-credit.test.ts`
- **skill-size-credit/AC-12** — `docsShrink()` reports a credit violation in the template and none in an app with the same files. Test: `test/rails/skill-credit.test.ts`
- **skill-size-credit/AC-7** — In `plan()` of the assembly `plugins/THIRD-PARTY-NOTICES.md` is in `copy` with class `kit`, and `plugins/sources.json` is not in the starter. Test: `test/rails/skill-credit.test.ts`
- **skill-size-credit/AC-8** — `pathLevel()` on `.claude/gates.json` gives for both files in `plugins/` a `besluit` that is not `agent`; with a made-up row `"plugins/**": { "besluit": "agent" }` it
  is, so the test can fail. Test: `test/rails/skill-credit.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Text moves from one skill to another | the one that gains asks the line; the reason says it moved | n/a |
| A skill enters or leaves the manifest | no size row: the path stays the same | n/a |
| The factory shrinks, but one skill grows | asks the line; stricter than today, on purpose | n/a |
| Both the factory and a skill grow | one request, in the factory line, and the skill rows | n/a |
| A source rests on another one | every holder goes in `copyright`; a second licence goes in the same block | n/a |
| A borrowed skill without `## Sources` and without an entry | no script sees it; the reviewer asks where it came from | n/a |
| A source is no longer used by any skill | the entry goes, with its notice | n/a |

## Also affects

- **Specs, changed with this one:** `budget-per-pr` AC-3, AC-7 and the output list; `intake` AC-8 and its `## Sources` row; `skill-trial`, the sentence on the manifest under "Paths".
- **Existing tests (R-TEST-02, reason in the PR):** `test/rails/budget.test.ts:284`, the helper `side()` gets the new field of a side, without other changes to existing tests there;
  `test/rails/intake-skill.test.ts:219`, AC-8 asks both ids and no longer `MIT` and the holders, which stand in the notices now.
- **Skill:** `## Sources` of `.claude/skills/intake/SKILL.md` gets the form above. It becomes shorter, so it stays within 5120 bytes (intake/AC-1). The main session edits it, with the owner's approval.
  The path in it holds in both repositories (shared-skills/AC-3) because the notices keep their path.
- **Manifest:** `.kit/starter.json`, one line in `files` and one in `classes.kit`.
- **`disable-model-invocation`:** only for a skill that nobody but the user starts. The model cannot load it, and an agent cannot get it preloaded. One sentence in "Adding a shared skill", no
  check. `starter/.claude/skills/new-integration/SKILL.md:4` had it (that file is withdrawn, spec build-skills), while `starter/.claude/agents/architect.md:16` and `starter/.claude/agents/developer.md:15` told those agents to load
  that skill: the line went in that PR. `docs/plans/backlog/starter-design.md:202` and `:203` chose it because the skill is rarely used; that sentence goes too.
- **Texts about the check:** header, `HELP` and types in `scripts/kit/budget.mjs`, the description at `scripts/kit/gates.mjs:71`, `docs/operations/agent-walkthrough.md:114`, the hint at
  `.github/pull_request_template.md:14`, and a rule 25 in the header of `scripts/kit/check-docs.mjs`.
- **Docs:** `docs/operations/maintaining-skills.md`, "Adding a shared skill": the growth line, the three places of a credit and the sentence above. A changelog fragment.
- **Paths:** no rule in `.claude/gates.json`. A path without one is already the owner's (`node scripts/kit/facts.mjs pad plugins/sources.json`), so a rule would change nothing; AC-8 turns red
  when a wider rule hands it over.
- **Budget:** the PR needs a `Factory-growth:` line: `sources.json` and the scripts count. `intake` ends with fewer words than on the base.
- **Plan:** ticket 74: tick "Size" and "Credit". The last box moves to ticket 57, whose second box gets "for a shared skill once, in `starter/.claude/repo.md`" (spec shared-skills); so 74
  closes and no longer blocks 75 to 84. Ticket 77 gets a line: credit for an agent that takes text is decided there. `docs/plans/backlog/skills-plugin.md:113` says one entry per source, with the
  paths per skill.

No migration, route, permission or resource: `check:migrations`, `check:secdef`, `test:db` and `test/security/resources.ts` are not touched.

## Out of scope

- A ceiling on words, and the size of other files in a skill folder.
- `LICENSE` (ticket 45), the weekly comparison (89), credit for an agent file (77 decides that when it takes text).
- Checking that `use` is right, or that a licence text is complete: the reviewer reads both.

## Test plan

- The `tester` writes the tests first: AC-1 to AC-3, AC-9 and AC-10 next to the existing ones, the rest in the new file. AC-8 holds from the start and guards a later change.
- The credit rule is one exported pure function over the file list and a reader, so each refusal is a small table on one good set. One test runs it on the real repository.
- By hand, in the PR: `pnpm check:budget` on this branch, and `diff` of both blocks in the notices with the licence files at the pinned commits.
- The skill `security-review` runs next to the reviewer (R-WORK-04).

## Open questions

None.
