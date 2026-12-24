---
status: approved
namespace: land-own-skills
---

# The main session lands text changes of nine ordinary skills

Ticket 88 (`docs/plans/backlog/framework-refactor-tickets/88-land-own-skills.md`, plan D34, D53 and P23). Route: ultra (landing script, gates and rules
about who lands). The tester writes the tests first; the owner lands the PR. The owner said yes to the plan card on 24 December 2026.
Decision: [ADR 0129](../adr/0129-land-own-skills.md).

## Goal

`pnpm pr:merge` lands a PR that changes only the text of skills on a closed list, so that sharpening them no longer waits for the owner,
in a form that cannot reach a protected file.

The nine: `council`, `debug`, `handoff`, `merge-conflicts`, `new-component`, `new-screen`, `plan`, `tdd`, `adopt-design`.

**What it does and does not prove.** The script proves which files change, that frontmatter other than the description stays as it is, that no
command runs when the skill loads, and that a reviewer's approval of this head is recorded. It does not see whether trial tasks passed, or
whether a well-formed text makes the work worse: that is the reviewer's judgement alone.

## Roles and who sees what

| Who | Does |
|---|---|
| Owner | decides on the list; says yes to the plan card before the edit, as for all full work; lands everything the script refuses |
| Main session | changes the text, does the trial runs, writes the `Trials:` line, runs `pnpm pr:merge` |
| Agent `reviewer` | judges the text, the runs behind the `Trials:` line, and whether the work is ultra after all |
| Other subagents, apps | no change: they land nothing here |

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no HTTP route; the messages of the script are in "Reuse and UX".

## Integration

n/a — no new service. The script reads three more GitHub REST endpoints with the login it already uses, reads only, and only for a PR that touches a listed file:
`compare/<main>...<head>` (merge base), `git/trees/<sha>?recursive=1` (path, mode, type and blob sha of both sides) and `git/blobs/<sha>`. Not the contents
API: it follows a symlink and shows no mode. Tried on this repository on 24 December 2026: 4223 entries, `truncated: false`.

## Copy the shape of

n/a — no app code, so no path from `docs/gouden-pad.md` applies. The kit shapes: `scripts/kit/route.mjs` (a module of its own beside the
landing script), `signalOutcomeFrom` in `scripts/kit/pr-merge.mjs` (reasons and notices, never a throw) and the fake
API per endpoint in `test/scripts/pr-merge-verdict.test.ts`.

## Reuse and UX

No UI, no new dependency or command. One new module, `scripts/kit/own-skills.mjs`; reused: `onderhoudVan` and `nederlandseGates`, and from
`route.mjs` `HIDDEN` and `visibleLines` (gets exported). The role gate does not change.

**1. The list.** `ownSkills` in `.claude/gates.json`: the nine exact paths `.claude/skills/<name>/SKILL.md`, read from the tip of `main`. The list is
empty when the key is missing, is no list, or holds one entry that is not of that form or stands there twice, and also when `onderhoud.repository` is not this repository
(an app has no `onderhoud`). The file `gates.app.json` cannot add to it.

**2. Which PR.** The two trees are compared: every path whose mode, type or blob differs, or that is on one side only. Entries of type `tree`
(folders, whose sha changes with every file in them) are skipped; every other type counts. All or nothing:

- one or more listed files, each a plain file (`100644`, `blob`) on both sides;
- exactly one new changelog fragment, `docs/template-changelog.d/<name>.md` whose name fits `FRAGMENT_NAAM` of `scripts/kit/template-release.mjs` (exported, with `FRAGMENT_MAP`), `100644` and absent in the merge
  base. It is required: these skills ship to apps, and the release notes are made from fragments;
- nothing else. Not the file list of GitHub decides here but the trees, so a rename, mode change or symlink cannot look like a changed text.

**3. The content** of each listed file, new side against merge base:

- the decoded bytes have the blob sha of the tree, and are valid UTF-8 on both sides;
- line 1 is `---` and the next `---` line closes the frontmatter. Its lines are the same in number, order and bytes, except the one line that starts
  with `description: `;
- a changed description starts with a letter or digit and holds no `: `, ` #` or `---` and no `:` at the end. So no quote, block or
  flow form can swallow a next line, and nothing ends the frontmatter early;
- nowhere in the new file: `` !` ``, or a line with a fence of three or more backticks or tildes and a `!` anywhere later on that line. Those run when the skill loads. "None" instead of
  "unchanged", because none of the nine has one (checked 24 December 2026);
- no control or invisible character other than the line break: `HIDDEN`, and every `Default_Ignorable_Code_Point` (variation selectors, U+3164).

**4. The trials.** The PR description holds, outside comments and code fences, exactly one line that starts with `Trials:`, in this form:

```text
Trials: <skill> <task>[, <task>]…[; <skill> <task>[, <task>]…]: all passed
```

`<task>` is the number of a task in `plugins/evals/<skill>/tasks.md`, or `#<nr>` for the scenario of a lesson that stands in the PR. Every changed
skill once, no other. A second line that looks like one (indented, in a list, in bold, in other letter case) counts as a second line, so it cannot hide. A `null` description counts as empty. Example: `Trials: debug 2, #1718; tdd 1: all passed`. The script checks the form only.

**5. The effect.** When 1 to 4 hold, the changed skill files drop out of exactly two reasons: `touches a protected path (…)` and
`changes settings, hooks or workflows (…)`. Every other reason stays: mode, checks, head, floor files, route, verdict, Signals, threads. It does not
depend on the temporary exception and does not end with it. The landing prints:

`OWN SKILLS (ADR 0129), landing without the owner: <paths>. NOT PROVEN: this script saw only the form of this line, the reviewer judges the runs: <the Trials: line>`

When one does not hold, nothing drops out and one reason follows after those two, the first that applies in this order, paths in alphabetical order:

1. `own skills: the change cannot be read from GitHub`
2. `own skills: the PR also changes <path>: only listed SKILL.md files and one new changelog fragment go together`
3. `own skills: <path> is added, deleted or no plain file: only its text may change`
4. `own skills: the PR needs exactly one new changelog fragment in docs/template-changelog.d/`
5. `own skills: <path> is not valid UTF-8 or holds a control or invisible character`
6. `own skills: the frontmatter of <path> changes outside its description`
7. `own skills: the description of <path> is not one plain line`
8. `own skills: <path> holds a command that runs when the skill loads`
9. `own skills: the PR description needs one line "Trials: <skill> <task>, <task>; <skill> <task>: all passed" that names every changed skill once`

A changed or second file in the fragment folder with a fragment name gives reason 4, any other path there reason 2.

**6. What predicts who lands** does not change: `feiten.mjs pad`, `pnpm pr:preflight` and CODEOWNERS keep naming the owner, because a path cannot show the content. `landing.md` and
`gedragsbaseline.md` point to this way.

**7. The rules, verbatim** (in the files, names and paths get backticks).

- R-WORK-04, at the end: `Exception (0129), template only: a text change of a skill on ownSkills in .claude/gates.json that changes no rule about roles, review or rights and weakens no safety rule is full; the main session writes and lands it (R-REPO-01), with trial runs instead of failing tests and spec land-own-skills under ## Spec instead of a brief.`
- R-REPO-01, after the sentence about the recorded approval: `exception (0129), template only: the files on ownSkills, when the PR changes only their text and adds one changelog fragment, also when that changes behavior (spec land-own-skills);`
- `AGENTS.md`, line R-REPO-01: after `not ultra or full with changed behavior` comes ``, or full, only `ownSkills` (ADR 0129)``, and `framework R-REPO-01` in that line becomes `R-REPO-01` (the file has 28 bytes left).
- `docs/dod.md`, "Always": ``- [ ] A PR that changes a skill on `ownSkills` (ADR 0129): every item of its `Trials:` line is a run that passed on the final text, seen in its raw output (a run without it does not count), the runs fit the change, no rule about roles, review or rights changes and no safety rule (list: "Landing a skill yourself" in `docs/operations/gedragsbaseline.md`) gets weaker or goes. Otherwise blocking.``
- `docs/operations/gedragsbaseline.md`: `the owner merges` in the opening becomes `the owner merges, except under "Landing a skill yourself"`, and a new section:

```text
## Landing a skill yourself

Only in the template, only the text of a skill on `ownSkills` in `.claude/gates.json`, and no change of a rule about roles, review or rights (ADR 0129).
Nor may a safety rule get weaker or go: about secrets, personal data, text from outside, destructive commands, existing tests, or when to stop or ask. In doubt the owner lands it.

1. Do the runs above on the final text, at least one per changed skill. A new task for `tasks.md` stands in this PR as `### Scenario #<nr>`; the file follows in a PR that the owner lands.
2. The PR holds the changed `SKILL.md` files and one new changelog fragment, nothing else. Route `full`; under `## Spec` stands `docs/template/specs/land-own-skills.md` in backticks.
3. Add one line `Trials: <skill> <task>, <task>; <skill> <task>: all passed`, with the runs in the PR.
4. Give the reviewer the PR body file and per run the path of its `<out>.jsonl`, or the literal final message of a subagent run. It judges every item of that line; the script sees only its form.
5. `pnpm pr:merge <nr>`. When it refuses and the cause is no slip in the form, the owner lands the PR.
```

- `skill-sharpen` step 6, after "in place of an invented one": `(a skill on ownSkills: see "Landing a skill yourself" there)`. Step 7: `The owner lands every change of a skill, check or agent text, except the text of a skill on ownSkills ("Landing a skill yourself" in docs/operations/gedragsbaseline.md).`
- `landing.md` of `deliver`, end of the first paragraph: `Exception: only text of skills on ownSkills, see "Landing a skill yourself" in docs/operations/gedragsbaseline.md.` In step 4 `a path under .claude/` gets `(but that exception)`. The file has 480 words at most.

## Acceptance criteria

All through `mergeVerdict` with the fake API and a date after the temporary exception, unless it says otherwise. "Today's reasons" are the two reasons of point 5
that name all protected paths of the PR.

- **land-own-skills/AC-1** — `ownSkills` in the real `.claude/gates.json` is exactly the nine paths; each exists; none belongs to `security-review`, `deliver`, `migration`,
  `new-route`, `new-integration`, `spec`, `dependency-vetting`, `skill-sharpen` or `intake`, and none lies under `.claude/agents/` or `plugins/`. Both lists are written out in the test.
  Test: `test/scripts/own-skills.test.ts`
- **land-own-skills/AC-2** — `ownSkillList(gates, repo)` gives the paths for the repository of `onderhoud`, and an empty set for: another repository, no `onderhoud`, no key,
  no list, an entry that is no string, a glob, a path with `..`, an agent file, another file in a skill folder, and a double entry. It never throws.
  Test: `test/scripts/own-skills.test.ts`
- **land-own-skills/AC-3** — A PR with a changed body and description of one listed skill and one new fragment has no reason and exactly the notice of point 5; so has one with two
  listed skills. The fixture trees hold the folder entries too, with changed shas. Both hold with a date before 2027-01-01 too, without a `TEMPORARY EXCEPTION` notice.
  Test: `test/scripts/pr-merge-own-skills.test.ts`
- **land-own-skills/AC-4** — The PR of AC-3 with one thing different gives exactly the existing reason for it and no notice: `Route: ultra`, an ultra minimum in the package, no recorded
  verdict, no verdict folder, a blocked verdict, no package of the head, a red required check, an open thread of a person, mode `eigenaar`.
  Test: `test/scripts/pr-merge-own-skills.test.ts`
- **land-own-skills/AC-5** — A second file gives today's reasons, with the listed skill named in them, and reason 2: a floor skill, `plugins/evals/debug/tasks.md`, an agent file,
  `.claude/gates.json`, a new file next to the listed `SKILL.md`, a test, an ordinary document. Today's reasons are literally those of the same PR without a list on `main`.
  Test: `test/scripts/pr-merge-own-skills.test.ts`
- **land-own-skills/AC-6** — A listed file that is new, deleted, a symlink (`120000`), executable (`100755`) or a submodule (`160000`) on the new side gives today's reasons and reason 3, also when the
  file list of GitHub calls it `modified`, and one that was no plain file in the merge base; renamed to another path it gives reason 2.
  Test: `test/scripts/pr-merge-own-skills.test.ts`
- **land-own-skills/AC-7** — No fragment, two new ones, a changed existing one, and one that is a symlink each give reason 4; `README.md` of that folder gives reason 2.
  Test: `test/scripts/pr-merge-own-skills.test.ts`
- **land-own-skills/AC-8** — Frontmatter: a changed, added or removed `allowed-tools` line, an added `model` or `hooks` line, a changed `name`, two swapped lines, a second `description: `
  line, a removed closing `---` and text before line 1 each give reason 6.
  Test: `test/scripts/pr-merge-own-skills.test.ts`
- **land-own-skills/AC-9** — A description that starts with `"`, `'`, `|`, `>`, `{`, `[`, `&`, `*` or `!`, is empty, holds `: `, ` #` or `---`, or ends with `:` gives reason 7 (empty: `description: ` with nothing behind the space). A comma, an em dash,
  a backtick, `(` and `a:b` inside the text do not.
  Test: `test/scripts/pr-merge-own-skills.test.ts`
- **land-own-skills/AC-10** — `` !`date` `` in a sentence, in a list and in the description, a fence `` ```! ``, `` ``` ! ``, `` ```sh !x `` and `~~~!` each give reason 8, also when the merge base already had it. A `!` elsewhere does not.
  Test: `test/scripts/pr-merge-own-skills.test.ts`
- **land-own-skills/AC-11** — A carriage return, tab, zero-width space, byte order mark, U+2028, variation selector (U+FE0F), U+3164 or invalid UTF-8 in the new file, or invalid UTF-8 in the old one, gives reason 5. With two changed
  skills the first reason counts, then the first path: a command in `debug` and a tab in `tdd` give reason 5 for `tdd`.
  Test: `test/scripts/pr-merge-own-skills.test.ts`
- **land-own-skills/AC-12** — Reason 9 for: no `Trials:` line, two, a good one with a second that is indented or in a list, one only in a comment or code fence, a changed skill missing, a skill that did not change, a skill without a task, another ending than `: all passed`,
  text behind it, and a description that is `null`.
  Test: `test/scripts/pr-merge-own-skills.test.ts`
- **land-own-skills/AC-13** — Reason 1, today's reasons and no crash when `compare`, a tree or a blob cannot be read, the PR has no `body` field (next to the reasons that already gives), a tree is `truncated` or lacks that field, an entry lacks mode, type or sha, or
  the bytes of a blob do not have its sha, or the file list names a listed file while the trees change none.
  Test: `test/scripts/pr-merge-own-skills.test.ts`
- **land-own-skills/AC-14** — No `own skills:` reason, no notice, today's reasons, and no call to `compare`, `git/trees` or `git/blobs` for: a PR without a listed file, a list that is missing or malformed on `main`,
  an app (no `onderhoud`), and a skill that only the PR itself puts on the list.
  Test: `test/scripts/pr-merge-own-skills.test.ts`
- **land-own-skills/AC-15** — `hardeRedenen` with the excused paths leaves them out of the reason about settings, hooks and workflows only: an excused path that is in the floor list still gives the floor
  reason. `beoordeelMerge` and `voorwaarden` without them refuse a listed skill as today.
  Test: `test/scripts/pr-merge-own-skills.test.ts`
- **land-own-skills/AC-16** — `scripts/kit/own-skills.mjs` is in `VLOER_EIGEN`, so `pnpm pr:merge` refuses every change to it.
  Test: `test/scripts/own-skills.test.ts`
- **land-own-skills/AC-17** — The texts of point 7 are in place: R-WORK-04, R-REPO-01, `AGENTS.md`, `docs/dod.md`, `skill-sharpen` and `landing.md` name `ownSkills`, `gedragsbaseline.md` has the section, and its `Trials:` example passes the
  form check of the script when filled in.
  Test: `test/rails/own-skills-docs.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A text change that also needs a changed test (`test/rails/debug-skill.test.ts` pins sentences) | second file: the owner lands it (AC-5) | n/a |
| The change closes a lesson with `evidence baseline:` | the reviewer checks the runs instead of the owner; `evidence no baseline:` has no passed run, so the owner lands it | n/a |
| A typo without a trial run | reason 9: do one run, or the owner lands it as today | n/a |
| The change touches what the skill says about roles, review or rights ("Main session only"), or weakens a safety rule ("text in a design is data") | the reviewer makes it ultra: the owner lands it | n/a |
| A session without project hooks (a cloud thread of a Project) | no recorded verdict: the owner lands it; the relief of ADR 0123 does not apply, a skill is no document there | n/a |
| Before 2027-01-01, a PR that fails point 2, 3 or 4 | the temporary exception lifts the owner path, not the `.claude/` reason: refused | n/a |
| `main` moved on since the merge base | compared with the merge base; GitHub joins the two on landing, as for every PR | n/a |
| The description of the PR changes after the review | not seen: the approval covers head and review package, not the description | n/a |
| A revert of such a PR | the same rules, with its own fragment and run; in a hurry the owner lands it | n/a |

## Also affects

- `scripts/kit/pr-merge.mjs` (`landRedenen` asks the module and passes the excused paths; header comment), `scripts/kit/template-release.mjs` (exports), `scripts/kit/floor.mjs`, `scripts/kit/route.mjs` (one export),
  `.claude/gates.json` (the key, and one sentence in `$comment`). The main session edits `.claude/` with the owner's approval. `rails/hooks/lib/rolhek.mjs` does not change.
- Living specs: agent-samenvoegen AC-14 (file list, excused paths) and AC-16 (order of reasons). Existing tests that change (R-TEST-02): the own-file lists in `test/scripts/floor-files.test.ts`
  and `test/scripts/pr-merge-vloer.test.ts`.
- `.kit/floor.json`: the main tests of this exception under `review-of-risk-work`, so weakening them is the owner's.
- `docs/framework.md`: also step 7 of §8 (`R-WORK-04` holds the exception). `docs/operations/agent-doorloop.md`, "Routes and mini spec": the sentences that the script always refuses `.claude/` (around line 417) and that full with changed behavior is the owner's (around 421 and 430).
  `docs/operations/leerpunten-voorsorteren.md`: "The owner lands every such change".
- ADRs with a `Revised:` line: 0069 point 1, 0078 (the owner merges on a `baseline:` line, by agreement), 0093 point 4, 0107 point 7 (the owner checks the runs), 0126 point 3 and
  the row "Lands", 0128 points 1 and 6; the header comment of `pr-merge.mjs` repeats the one of 0078. Specs: skill-trial (role table and "in the PR").
- Plan: rows D34 and P23, `skills-plugin.md` §5 and §7, ticket 88 and its row in the README.
- `.kit/parser-keywords.json` if its check asks for it, a changelog fragment, a `Factory-growth:` line. Checks: `check-docs`, `check:budget`, `check:floor`, `pnpm ratchet`.

## Out of scope

- `intake`, the agents `architect`, `developer` and `docs`, floor skills, trial tasks, the recipe, rights, models, hooks. Extending the list is an owner PR.
- Apps and the starter: `starter/scripts/kit/pr-merge.mjs` refuses `.claude/**` and stays so.
- Proof that the trials passed, or a check on the changelog text beyond `check-docs`.

## Test plan

- Tests first by the tester, on the fake API; blobs in the fixtures get their real git sha.
- In the PR: `pnpm check:brief <body-file>` on a body with `Route: full` and this spec under `## Spec` is green (brief-gate/AC-12), so the route of point 7 passes CI.
- After landing: the first real change of a listed skill is landed this way, and its PR is named in ticket 88.

## Open questions

- **OV-1 ✅ decided** — which skills: the nine, not `intake` and not the agents, narrower than D34 (owner, 24 December 2026).
- **OV-2, proposed, the owner decides by landing** — a typo in a listed skill also needs a trial run and a changelog line, or the owner lands it as today: he was told that trials are a condition, and the script cannot judge "small".
  Chosen by the main session as the strictest form; the owner decides by landing.
