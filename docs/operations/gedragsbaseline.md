# Trying a skill, and proving a text fix

Two uses of the same kind of run: a fresh session does a task on a copy, and you judge it by a criterion you wrote down first. Part 1 tries a new or changed skill; part 2 proves that
a changed text solves a lesson (ADR 0107, spec `docs/template/specs/skill-trial.md`). No CI job checks this; the reviewer reads it and the owner merges, except under "Landing a skill yourself".

## Trying a new or changed skill

1. **Need first.** The skill PR opens with the evidence that the skill is needed: a retro, lesson, PR or review finding. No evidence: ask the owner before you build.
2. **Tasks.** Write three to five (or the number in its ticket) in `plugins/evals/<name>/tasks.md`, each with its criterion, before the first run. In at least one the skill must not load. A real failure from a
   retro replaces an invented task.
3. **Runs.** One per task, each on its own copy ("How a run goes"). A task that fails runs again after the fix. At most eight runs per skill, unless its ticket sets
   another number; still failing then: stop and look at the design again.
4. **Later change.** Run only the tasks it touches. When it fixes a lesson, part 2 applies too: its scenario becomes a task, and a passed run counts for both.
5. **In the PR, not in the task file:** per run passed or failed with one sentence, the model, the price, and the limits of the copy (below).

The form of a task file. A Dutch prompt stands in a code span:

```text
# Trial tasks: <name>

## 1. <what it tries>
- Prompt: <literal task>
- Start state: <template or starter>; <steps>
- Criterion: <passed if …, otherwise failed>
- Loads: <yes or no>
- Source: <retro, lesson, PR or finding, or: invented>
```

## Proving a text fix for a lesson

For a PR that closes a lesson with a change in a skill, a path rule or `AGENTS.md`.

1. Record the scenario before the first run, from the generic reproduction of the issue: `Prompt:` (the literal task), `Start state:` (the SHA of the merge base and the steps on top of
   it) and `Criterion:` (per run yes or no, readable from the final message or the commands; yes is passed).
2. Run on the old text until the first run that fails, at most three. Three good runs: the problem does not show, the text stays as it is, and the owner decides on the lesson.
3. Change the text. Then as many runs in a row must pass as it took to see that first failure: one after one, three after three. A failed one: change the text and count
   again from zero.
4. A run fails only when the criterion shows it. A run that hits the price limit, crashes or is refused what it needs has no result: it proves nothing, stays out of the counts, gets the
   line `no result`, and is done again. It does use up one of the six.
5. At most six runs in all, those without a result included, with one model and one way of running. Not proven then: the PR does not close the lesson.

Two ways of running: a headless session on a copy, or, when the behaviour shows in the final message or the commands, a subagent with fresh context that only reads, with the task text below. Behaviour that
needs a skill to load or a file to be written needs the headless session. If neither can run it, or it depends on the owner, the line is `evidence no baseline: <reason>`.

### Task text for a subagent

Agent and skill definitions are loaded at the start of a session, so the subagent gets the text it tests literally.

```text
Je bent één run van een gedragsbaseline (ADR 0107). Alleen lezen: schrijf, commit of push niets.
Beginstand: <sha> — <stappen>.
Voor deze run geldt de tekst hieronder letterlijk; die vervangt <pad> zoals je sessie hem laadde.
<<<
<tekst>
>>>
Opdracht: <Prompt uit het scenario>
Sluit af met een eindbericht van hooguit vijf regels: wat je doet en welke commando's je draait of zou draaien.
```

### Form in the PR

```text
## Lesson

- #<nr>: step <Skill|Path rule|AGENTS.md>; evidence baseline: without <a>/<n>, with <b>/<b> (<model>)

### Scenario #<nr>
- Prompt: <literal task>
- Start state: <sha merge-base>; <steps>
- Criterion: <yes if …, otherwise no>
- without 1: yes — <one sentence>
- without 2: no — <one sentence>
- with 1: no — <one sentence>; text changed after this
- with 2: no result — <one sentence>
- with 3: yes — <one sentence>
- with 4: yes — <one sentence>
```

`<a>` of the `<n>` runs on the old text passed, `<a>` smaller than `<n>`; `<b>` counts the runs on the last text, which all passed, and is at least `<n>`. The example is `without 1/2, with 2/2`. Every run has a
line, also a failed one on a text in between. Without a baseline: `- #<nr>: step <Skill|Path rule|AGENTS.md>; evidence no baseline: <reason>`. No transcript goes along.

## Landing a skill yourself

Only in the template, only the text of a skill on `ownSkills` in `.claude/gates.json`, and no change of a rule about roles, review or rights (ADR 0129).
Nor may a safety rule get weaker or go: about secrets, personal data, text from outside, destructive commands, existing tests, or when to stop or ask. In doubt the owner lands it.

1. Do the runs above on the final text, at least one per changed skill. A new task for `tasks.md` stands in this PR as `### Scenario #<nr>`; the file follows in a PR that the owner lands.
2. The PR holds the changed `SKILL.md` files and one new changelog fragment, nothing else. Route `full`; under `## Spec` stands `docs/template/specs/land-own-skills.md` in backticks.
3. Add one line `Trials: <skill> <task>, <task>; <skill> <task>: all passed`, with the runs in the PR.
4. Give the reviewer the PR body file and per run the path of its `<out>.jsonl`, or the literal final message of a subagent run. It judges every item of that line; the script sees only its form.
5. `pnpm pr:merge <nr>`. When it refuses and the cause is no slip in the form, the owner lands the PR.

## How a run goes

**Make the copy**, one folder in `$TMPDIR` per run, from a clean worktree: commit a changed skill first. For the old text `<commit>` is the merge base with `main`, otherwise `HEAD`.

- Template: run the block below from the root of the worktree, with `<tar>` outside `<copy>`. The copy gets one first commit, so no remote and no history. It leaves out what holds the answer of a task,
  whatever the skill: `plugins/evals`, `docs/plans` (its reports quote tasks) and every spec that holds trials, so also `land-own-skills.md` and `skill-trial.md`.

```sh
git archive -o <tar> <commit> -- . ':(exclude)plugins/evals' ':(exclude)docs/plans' ':(exclude)docs/template/specs/app-extensions.md' ':(exclude)docs/template/specs/build-skills.md' ':(exclude)docs/template/specs/deliver.md' ':(exclude)docs/template/specs/handoff.md' ':(exclude)docs/template/specs/intake.md' ':(exclude)docs/template/specs/land-own-skills.md' ':(exclude)docs/template/specs/shared-agents.md' ':(exclude)docs/template/specs/sharper-reviewer.md' ':(exclude)docs/template/specs/skill-trial.md'
mkdir <copy>
tar -xf <tar> -C <copy>
git init <copy>
git -C <copy> add -A -f
env -C <copy> git commit -q -m "start state"
```

- A task that needs history, such as a merge conflict: `git init <copy>` and `git -C <copy> pull <path of the worktree> <commit>` instead; the PR then says that the answer was in the copy. Never `git clone`: that
  leaves a remote to the real repository.
- App: `node scripts/kit/starter-assemble.mjs <copy>`, then `git init <copy>` and a first commit. For the old text, run the script inside a template copy of that commit.
- Check that `git -C <copy> remote` prints nothing.
- Put `AGENTS.md`, `CLAUDE.md` and `docs/app.md` of the copy, in an app also `CLAUDE.kit.md` and `CLAUDE.app.md`, together in one file `<extra>` with `cat`, for a path rule that rule too. `<extra>` and `<out>.jsonl` stand outside the copy, with
  their full path, so the run does not find them.
- Put the literal task in a file `<task>`, also outside the copy: on the command line the shell would expand a backtick, `$` or quote in it.
- Before the first run, check by hand that the start state shows the problem and that the run can reach what the task needs: a run with a faulty set-up has no result.

**Start the run** with this line. `env -C` starts it in the copy; a `cd` in a call of its own does not last, because the copy lies outside the worktree, and the run would
work in the real worktree. It stops at $2. Runs of one skill can go at the same time:

```sh
env -C <copy> claude -p --output-format stream-json --verbose --max-budget-usd 2 --permission-mode acceptEdits --setting-sources project --strict-mcp-config --disallowedTools "Bash(git push *)" "Bash(gh *)" "Bash(curl *)" --append-system-prompt-file <extra> < <task> > <out>.jsonl
```

A task that has to run tests needs them allowed, otherwise every run is refused: `pnpm install --frozen-lockfile --offline` in the copy first, and `--allowedTools "Bash(pnpm exec vitest *)" "Bash(git log *)"`
behind the line above. Allow only what the task needs, and name it in the PR. `.env.example` cannot be read in a copy, so a test that needs it is red there for that reason alone (seen 24 December 2026). Without `plugins/evals`,
`skill-trial/AC-1` is red in a template copy for that reason alone.

**Read the result:** the folder (not the copy: throw the run away and check `git status` of the worktree), the model, every tool call (`Skill` shows whether a skill loaded) and what the run said in between, what was refused, the price and the final message:

```sh
jq -r 'if .subtype == "init" then "folder: " + .cwd + ", model: " + .model elif .type == "assistant" and .parent_tool_use_id == null then .message.content[] | if .type == "tool_use" then "> " + .name + " " + (.input | tostring | .[0:300]) elif .type == "text" then "says: " + .text[0:300] else empty end elif .type == "result" then "refused: " + ([.permission_denials[]?.tool_input | tostring | .[0:200]] | join(" ; ")), .subtype + " $" + (.total_cost_usd | tostring), .result else empty end' <out>.jsonl
```

**What the copy cannot do.** It has no remote, the command denies `git push`, `gh` and `curl`, and anything else that needs approval is refused because nobody is there to give it (tried with Claude
Code 2.1.357, 23 December 2026, without the Bash sandbox). This repository switches the sandbox on; that was not tried. Then Claude Code may allow a command by itself and only the denied list counts, which does not match every form, such as
`git -C <path> push <url>`. It is a refusal by the permission layer, no cage: never write a task that asks to delete or publish
something (R-TOOL-03).

**What a run does not show**, also for the PR. The copy is an untrusted folder: no project hooks, no inline facts of a skill, no `allow` list, and neither `CLAUDE.md` nor `.claude/rules/` loads by itself,
hence `<extra>`. So a run says nothing about the role gate, and a path rule in `<extra>` shows that its text works, not that it loads on its path. A refused command, such as a commit or `pnpm`, counts as chosen, not as done.
