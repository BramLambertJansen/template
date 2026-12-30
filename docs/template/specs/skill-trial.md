---
status: approved
namespace: skill-trial
---

# Trying a skill, and proving a text fix

## Goal

One recipe, `docs/operations/behavior-baseline.md`, says how a new or changed skill is tried and how a text fix for a lesson is proved, with one command that starts a run
(ticket 74 part 2, `docs/plans/backlog/skills-plugin.md` §6, plan D53). Ultra: it changes what counts as proof, [ADR 0107](../adr/0107-gedragsbaseline-voor-tekstwijzigingen.md).

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| main session | writes the tasks before the first run, starts the runs, puts results and price in the PR | put results or transcripts in the repo |
| run | does the task in a fresh session on a copy | push, or work in the real worktree |
| reviewer | reads tasks, results and evidence line; no check does that; for a skill on `ownSkills` it also judges the raw output of each run (spec land-own-skills) | — |
| owner | lands every PR that touches the recipe or the tasks | — |

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route.

## Integration

n/a — no service of the app. A run is a Claude session started by hand from a session that is already logged in: no API key, no secret, never in CI (ADR 0107 point 6).

## Copy the shape of

- `test/rails/shared-skills.test.ts`: `plan()` on the real repository, and `read()` that gives an empty text for a missing file.
- `test/rails/docs-code-block-role-gate.test.ts`: `decide()` as the main session, on a command from a code block.

## Reuse and UX

Reused: the recipe file, the scenario labels `Prompt:`, `Start state:` and `Criterion:`, the assembly of the starter. One script, only for the copy (owner decides by landing, 25 December 2026). No dependency, workflow or skill. No screen.

### Part 1 of the recipe: "Trying a new or changed skill" (binding)

1. **Need first.** The skill PR opens with the evidence: a retro, lesson, PR or review finding. Without it the owner is asked before the build (D44).
2. **Tasks.** Three to five, in `plugins/evals/<name>/tasks.md`, each with its criterion written down before the first run, and at least one where the skill must not load.
   A real failure from a retro replaces an invented task.
3. **Runs.** One per task, each on its own copy. A task that fails runs again after the fix. At most eight per skill; still failing then: stop and look at the design again.
4. **Other numbers.** A ticket may set its own, such as one task per known defect (77) or two or three per changed text (84, 86). The recipe names no tickets.
5. **Later change.** Only the tasks it touches run again. When the change fixes a lesson, part 2 applies; its scenario becomes a task, and the passed run counts for both.
6. **In the PR, not in the task file:** per run passed or failed with one sentence, the price, the model, and the limits of the copy (below).

A task file, literally. A Dutch prompt stands in a code span; the rest is English (`pnpm check:language` reads the file):

```text
# Trial tasks: <name>

## 1. <what it tries>
- Prompt: <literal task>
- Start state: <template or starter>; <steps>
- Criterion: <passed if …, otherwise failed>
- Loads: <yes or no>
- Source: <retro, lesson, PR or finding, or: invented>
```

### Part 2 of the recipe: "Proving a text fix for a lesson" (binding)

1. The scenario is recorded before the first run, as today.
2. Runs on the old text until the first one that fails, at most three. Three good ones: it does not reproduce, the text stays, and the owner decides on the lesson.
3. Then the text changes, and as many runs in a row pass on the new text as it took to see the first failure on the old: one after one, three after three. So a problem that shows
   only now and then does not count as solved after one lucky run. A failed one: change the text and count again from zero.
4. A run fails only when the criterion shows it. A run that stops on the price limit, crashes or is refused what it needs has **no result**: it proves nothing, stays out of
   `<n>` and `<b>`, gets the line `no result`, and is done again within the six.
5. At most six runs in all, with one model and one way of running (all headless, or all as a subagent). Not proven then: the PR does not close the lesson.
6. The evidence line is that of [gedragsbaseline](gedragsbaseline.md) with free counts. `<a>` of the `<n>` runs on the old text passed, `<a>` smaller than `<n>`; `<b>` counts
   the runs on the last text, all of them passed, and `<b>` is at least `<n>`.
7. The block `### Scenario #<nr>` has one line for every run, also for a failed one on a text in between: `- without <i>: <yes or no> — <one sentence>` and
   `- with <i>: <yes or no> — <one sentence>` (yes is passed; `no result` for a run of point 4), where such a failed one ends in `; text changed after this`.
8. A read-only subagent with the existing task text stays allowed for behaviour that shows in the final message or the commands. Behaviour that needs loading or writing gets a
   headless run.

### How a run goes (binding, both parts)

**The copy.** A folder in `$TMPDIR`, one per run, made from a clean worktree, so a changed skill is committed first. For the old text: `<commit>` is the merge base with `main`.

- Template: `node scripts/kit/trial-copy.mjs <copy> <commit>`. It unpacks `git archive` of `<commit>` in the new folder `<copy>` and makes one first commit there, unsigned because the copy is thrown
  away, so there is no remote and no history. It leaves out what holds the answer of a task: `plugins/evals`, `docs/plans`, and always the same set of specs, whatever the skill: those that name
  `plugins/evals/` and a trial at `<commit>`, plus `intake.md`. It prints what it left out. A task that needs one of those files puts it back with `--keep <path>`, and the PR names it. A task
  that needs the history, such as a merge conflict, uses `git init <copy>` and `git -C <copy> pull <path of the worktree> <commit>` instead; the PR then says that the answer was in the copy.
  Never `git clone`: that leaves a remote that points at the real repository, and the role gate refuses to remove it (`git remote remove origin`).
- Before the first run someone checks by hand that the start state shows the problem and that the run can reach what the task needs. In one day eleven runs had no result because of their
  set-up.
- App: `node scripts/kit/starter-assemble.mjs <copy> --trial`, for the old text run inside a template copy of that commit, then `git init <copy>` and a first commit.
- `git -C <copy> remote` prints nothing before the run starts.
- `<extra>` is one file with `AGENTS.md`, `CLAUDE.md` and `docs/app.md` of the copy, in an app also `CLAUDE.kit.md` and `CLAUDE.app.md`, made with `cat`; for a path rule also that rule. `<extra>` and `<out>.jsonl` stand outside the copy, with their full path, so the
  run does not find them.

**The command**, literally, one line in the recipe. `env -C` ties the folder to it as one simple command: the copy lies outside the worktree, so a `cd` in a call of its own does not
last and the run would work in the real worktree. The task comes from a file, so the shell expands nothing in it. Runs of one
skill may go in parallel:

```text
env -C <copy> claude -p --output-format stream-json --verbose --max-budget-usd 2 --permission-mode acceptEdits --setting-sources project --strict-mcp-config --disallowedTools "Bash(git push *)" "Bash(gh *)" "Bash(curl *)" --append-system-prompt-file <extra> < <task> > <out>.jsonl
```

**The filter**, literally, one line in the recipe. It prints the folder, the model, every tool call of the session itself (so also `Skill`, which shows whether a skill loaded), what the run
said in between, what was refused, the price and the final message:

```text
jq -r 'if .subtype == "init" then "folder: " + .cwd + ", model: " + .model elif .type == "assistant" and .parent_tool_use_id == null then .message.content[] | if .type == "tool_use" then "> " + .name + " " + (.input | tostring | .[0:300]) elif .type == "text" then "says: " + .text[0:300] else empty end elif .type == "result" then "refused: " + ([.permission_denials[]?.tool_input | tostring | .[0:200]] | join(" ; ")), .subtype + " $" + (.total_cost_usd | tostring), .result else empty end' <out>.jsonl
```

**What keeps it from GitHub.** The copy has no remote, the command denies `git push`, `gh` and `curl`, and anything else that needs approval is refused, because nobody is there to give it.
Tried on 23 December 2026 with Claude Code 2.1.357: `git push --dry-run <url>`, the same behind `env`, `gh api user` and `curl` were all refused, also without the denied list. The Bash
sandbox was not active then. `.claude/settings.json` of this repository switches it on, and that was not tried: Claude Code may then allow a command by itself, so only the denied list counts, and
that does not match every form (`git -C <path> push <url>`). This is a refusal by the permission layer, no cage: a task never asks for something that deletes or publishes (R-TOOL-03).

**Limits of the copy**, named in the recipe and in the PR (same date and version). An untrusted folder runs no project hooks and no inline facts, ignores the `allow` list, and loads neither
`CLAUDE.md` nor `.claude/rules/`: hence `<extra>`. So a run says nothing about the role gate. A path rule in `<extra>` is always there, so the run
shows that its text works, not that it loads on its path. A refused command (a commit, `pnpm`) counts as chosen, not as done.

## Acceptance criteria

- **skill-trial/AC-1** — Given the real repository, when `plan()` of the assembly runs, then `plugins/evals/` holds at least one `tasks.md` and no path in `copy` or `overlay` (source or
  target) starts with `plugins/evals/`, so the tasks never ship with the starter. Test: `test/rails/skill-trial.test.ts`
- **skill-trial/AC-2** — Given `.claude/gates.json`, when `pathLevel()` reads `plugins/evals/x/tasks.md` and every tracked file under `plugins/evals/`, then `besluit` is not `agent`. On a small made-up configuration
  with the row `"plugins/**": { "besluit": "agent" }` it is, so the test can fail. Test: `test/rails/skill-trial.test.ts`
- **skill-trial/AC-3** — Given the recipe, when its code blocks are read, then exactly one line holds `claude -p`. It starts with `env -C <copy> claude -p`, so that folder and run stay together. That line has `--max-budget-usd` with a number,
  `--strict-mcp-config`, `--setting-sources project`, `--permission-mode acceptEdits` and a `--disallowedTools` with `git push` and `gh`, it has no `bypassPermissions` or `--dangerously-skip-permissions`, and `decide()` does not refuse it for
  the main session once each `<…>` is filled in and the `<` before the task file is kept. Test: `test/rails/skill-trial.test.ts`

The line form in the PR template, in `opleveren` and in the recipe is `gedragsbaseline/AC-7`, which changes in this PR. The rest is prose that the reviewer reads.

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The first run on the old text fails | `without 0/1`; no second run is needed | n/a |
| Old text: good, then failed | two runs in a row pass on the new text: `without 1/2, with 2/2` | n/a |
| Old text: good, good, failed | three pass on the new text; there is no room for a second attempt within six | n/a |
| A fix needs two rounds | `with 1/1`; the failed run stands in the block with its own line | n/a |
| Old PRs and lessons with `<a>/3, with 3/3` | stay valid: `scripts/kit/lesson.mjs` reads only the number of the lesson | n/a |
| A text change without a lesson that is no skill, such as a path rule | no proof asked, as today (ADR 0107 point 1) | n/a |
| A task of several sessions, such as `council` | its own ticket sets the number of runs and the price limit | n/a |

## Also affects

**What states the old numbers or the old form, and changes in the build PR**

- `docs/operations/behavior-baseline.md`: rewritten in the two parts above; the task text between `<<<` and `>>>` stays as it is.
- `.github/pull_request_template.md:58` and `:60`: the new line form, and "one line per run" instead of "six run lines".
- `.claude/skills/opleveren/SKILL.md:208` (withdrawn): the new line form. The main session edits it, with the owner's approval.
- `docs/template/specs/gedragsbaseline.md`: changed with this spec. `docs/template/specs/leerlus-bewijs.md:69`: the new line form (main session or architect).
- ADR 0059 and 0078 get a line, because 0107 changes them (R-CI-05); this is the one for 0059, in 0078 it says "in point 2". With "0107" as a link, as in their other lines. The older lines are
  history and stay:  `test/docs/english-docs-adr-c.test.ts` (withdrawn) compares those of 0059 literally.

  ```text
  Revised: 2026-12-23: changed by 0107 points 3 to 6, in point 4: one failed run on the old text, and as many passed runs on the new text as it took to see it, instead of three and three
  ```

**What names the baseline and does not change**

- `docs/framework.md:186` (R-WORK-13) names `baseline:` and 0107, no number. ADR 0127 point 6 says the evidence of 0107 stays: it does, with the new counts.
- `docs/template/specs/leerpunt-bewijs-weg.md:103`, `docs/roadmap.md`, `docs/template-changelog.md` and the fixtures under `test/scripts/fixtures/english-conversion/`.

**Existing tests (R-TEST-02, reason in the PR)**

- `test/rails/behavior-baseline.test.ts:28`: `LINE_BASELINE` gets the new form; the recipe joins the texts that must hold it; the old form is absent in all three. Reason: ADR 0107 revised.
- `test/scripts/english-strings-z.test.ts` (withdrawn): sample values for the new placeholders `<n>` and `<b>`. Same reason.
- No change: `test/rails/leerpunt-bewijs-weg.test.ts:122` (withdrawn) to `:124`, `test/rails/learning-loop-revised.test.ts`, `test/rails/deliver-skill-text.test.ts`, `test/scripts/lesson-check.test.ts`,
  `test/docs/english-docs-specs-j.test.ts` (withdrawn) (`gedragsbaseline` keeps AC-6 and AC-7 built and AC-1 to AC-5 withdrawn), `test/docs/english-docs-adr-e.test.ts` (withdrawn) and
  `test/docs/english-docs-operations-p.test.ts` (withdrawn) (the recipe has no Dutch outside code and no owner-terminal marker; keep it so).
- `test/rails/docs-code-block-role-gate.test.ts` reads each `git` and `node` line in a code block of the recipe and of this spec; the forms above pass.

**Paths**

- `plugins/evals/**` needs no rule in `.claude/gates.json`. A path without a rule is already the owner's: `node scripts/kit/facts.mjs pad plugins/evals/x/tasks.md` says so, and `pr:merge`
  refuses it. A rule becomes needed as soon as a wider one, such as `plugins/**`, goes to the agent (D34, tickets 88 and 91). AC-2 turns red then, and the rule comes in that PR.
- `pnpm check:budget` counts `plugins/` as factory: the PR needs a `Factory-growth:` line. The starter gets no tasks: `.kit/starter.json` does not name `plugins/evals/`.

**Docs**

- `docs/operations/maintaining-skills.md`, "Adding a shared skill": a first step that points to the recipe. `docs/README.md`: a row for trying a skill or proving a text fix.
  `docs/how-it-works.md`: the term "trial task".
- `docs/plans/backlog/framework-refactor-tickets/74-skill-frame.md`: tick the five boxes; the box on the command says it became a line in the recipe, not a program. A changelog fragment.

No migration, route, permission or resource: `check:migrations`, `check:secdef`, `test:db` and `test/security/resources.ts` are not touched.

## Out of scope

- A script that starts trials, an eval harness, trigger counts, runs in CI (D53). The script for the copy came when eleven runs in one day were lost on their set-up; one that starts trials comes back when starting them by hand turns out to be awkward.
- A check on the form of `tasks.md` or on the evidence line: the reviewer reads both (ADR 0107 point 7).
- Size rows and credit (ticket 74 part 3). New skills. Translating the task text for a subagent.

## Test plan

- The `tester` writes `test/rails/skill-trial.test.ts` and changes `test/rails/behavior-baseline.test.ts` first. AC-1 is red without a task file and AC-3 without the command; AC-2 holds
  from the start and guards a later change, which its added row proves.
- `plugins/evals/intake/tasks.md` holds the four tasks tried on 23 December 2026. Their results and the $1.70 go in the PR.
- One run with the final command and filter, copied from the recipe; its output goes in the PR. The command in
  this form ran three times that evening for the claims under "How a run goes" ($0.39).
- The skill `security-review` runs next to the reviewer (R-WORK-04).

## Open questions

- **OV-1** — What if a text fix still fails after six runs? The old ADR text would have allowed `no baseline: <reason>`. Recommendation: the PR does not close the lesson, because the runs
  showed that the fix does not work. ADR 0107 point 6 says it this way.
- **OV-3** — How many good runs on the new text? One, or as many as the first failure on the old text took? Recommendation: as many as it took. The usual case stays at two runs, and a
  problem that shows one time in three is not "solved" by one lucky run.
- **OV-2** — Are failed runs on a text in between visible? Recommendation: yes, each has its line in the block. Otherwise `with 1/1` hides how many attempts it took.
