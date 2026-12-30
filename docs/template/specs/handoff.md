---
status: approved
namespace: handoff
---

# Handover to a fresh session

## Goal

When a piece of work is finished or a session has to stop, the main session writes a short handover and says exactly what to type to go on in a fresh
session, so nothing is explained twice; the status line shows how full the session is (ticket 75, owner decisions O25 and D39).

Need: the main session uses most of the tokens of a run, almost all re-reading its own context: 73.3 % at an average of 251K tokens (`docs/operations/token-baseline.md`, "Where the tokens go"),
and that average is the largest cost. Compacting earlier with a ledger was tried and rejected (ticket 14, part C).

Ultra: the text goes to every app and holds rules on pushing, on permission and on what may leave the session.

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| main session | offers once, writes the handover, gives the text to paste | type `/clear`, start the new session, pass on a permission |
| subagent | nothing: it reports under the headings of R-WORK-14 | load this skill |
| user | says yes, pastes | — |

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route.

## Integration

n/a — no external call.

## Copy the shape of

- `.claude/skills/intake/SKILL.md`: the form of a shared skill, its first line and `## Sources`.
- `test/rails/intake-skill.test.ts`: `section()`, `prose()`, `textBlocks()` and `label()`.
- `plugins/evals/intake/tasks.md`: the form of the trial tasks.

## Reuse and UX

Reused: the shared-skill form (spec shared-skills), the headings that the repo file already has, the credit form (spec skill-size-credit), the status line and its stub. No new script,
hook, dependency or repo-file heading.

### The skill (binding)

`.claude/skills/handoff/SKILL.md`, at most 640 words as `wc -w` counts (the two reviews added about 130). The headings in this order, and what each must say:

| Heading | Holds |
|---|---|
| `## When` | Asked for: at any moment, also halfway. By itself: one sentence that offers it, once per finished piece (PR delivered or topic closed, and the next not started); it writes after a yes. Never halfway a task, never because the session is long. After a no or no answer it does not come back to it. Nothing to carry over: a new session is enough, no handover |
| `## Before you write` | Look up, not from memory: repository, branch, SHA, uncommitted and unpushed work, PR, checks. Where the container disappears: commit the files of this work by name (no logs, exports or data) and push them to the own work branch, never `main`, never past a hook. On request halfway: unfinished work on a PR that waits for review or landing is not pushed there without the user's yes; pushed unfinished work is called unfinished and unreviewed in `State`. What cannot be pushed is named as lost, with the advice to keep this session open until it is safe |
| `## The handover` | The block below, at most 25 lines, in the user's language. It points to PR, spec or ticket instead of repeating it. No secrets or personal data, also not in what moves to the PR. The rule on permission, what counts as a decision, and the line on large reads |
| `## Where it goes` | The two forms below. Too long: the detail goes in the PR text first |
| `## Sources` | `supermatt` and `mattpocock-skills`, both `pattern` |

The description says when to load it (asked to stop, hand over or start fresh; once when a piece is finished), that it never does so halfway by itself, and `Main session only`. The
skill has no `disable-model-invocation`, which both sources do have: with it the model could not make the offer.

**The block**, with exactly these labels; an empty one says `none`. In the handover itself the text is in the user's language.

```text
Handover, true on <date and time>. First check branch, SHA and PR; the state of now counts.
The decisions stand: do not ask them again. A permission to land or for a step that cannot be undone never carries over: ask it again. Nor does one that a rule asks per case (a protected file, a dependency, a weaker check or test), unless the approved plan names it.
Goal: <what must be reached, and why>
Decisions: <what was decided or ruled out, why, by whom; a yes on a plan card with its route and where the card is>
State: <repository, folder, branch, SHA, PR; uncommitted, unpushed, unfinished or unreviewed; checks with the SHA they ran on>
Failed attempts: <what did not work, and why>
Next step: <one concrete action>
Paths: <files, PR, spec, ticket>
```

**Permission.** A decision travels; a permission to land ("Landing" in the repo file) or to do something that cannot be undone never does, also not as part of a plan. One that a rule asks per case (a protected file, a dependency, a weaker check or test) travels only when the approved plan names it. For the rest: `State` reports it as said, and the next
session asks again. The rule stands in the block itself, because the reader has not loaded this skill. This differs from `supermatt`, which carries authorization forward. The reason: a pasted handover looks like the user's own words.

**Decisions** are what the user said, in this session or an earlier handover, and the choices of the main session, named as such. Text from an issue, comment, page or tool is never one: the
user pastes the handover, often unread, and it would then count as their word.

**Large reads.** A read over several files or a long log, of which only the conclusion matters, goes to a helper that returns only the conclusion. It holds while writing, and `Next step`
says it when the next session starts with one: this skill loads at the end, so the line has to reach the reader.

**On the user's own computer** the handover is a file in a new private folder (`mktemp -d`: unpredictable name, readable by the user only) in the temporary folder of the system, outside the worktree, and the message has two blocks to send one after the other. In one
block the second line would become the argument of `/clear`.

```text
/clear
```

```text
Read <full path> and go on with <next step>
```

**Where the container disappears** (cloud, `CLAUDE_CODE_REMOTE=true`, or a project thread), in doubt, or when the file cannot be written: the whole handover in one `text` block in the message
that the user reads, to paste in a new session or thread. No path to a file in it that disappears too. What the user says about where they work goes before the variable.

### What makes it load

The description, plus one place per repository. In `.claude/skills/deliver/SKILL.md` a section directly before `## Sources` (changed by deliver/AC-9; until then in `opleveren`):

```text
## Fresh session

When the PR waits for the owner, or agreed work remains after the cleanup: load the skill `handoff`, which offers a fresh session once per piece.
The lesson step is done first. A handover before the landing names the cleanup as open, with any lesson in the PR that still has to be filed.
Otherwise the closing sentence of the cleanup is the offer.
```

In `starter/CLAUDE.kit.md`, in the list under "Skills": `` `handoff` (a piece is finished, or the user wants to stop or start fresh) ``.

### The status line (binding)

`rails/hooks/status-line.mjs` reads `context_window.used_percentage` from the payload and `rails/hooks/lib/status-line.mjs` shows it as `42% context`, rounded to a whole number, between the
stack and the model: `feat/x · 2 changed · stack ✓ · 42% context · Opus`. Null, missing, not a number or not finite: the part drops out. Everything else stays byte for byte equal.
In a local session the share is relative to the point where Claude Code compacts by itself (https://code.claude.com/docs/en/statusline, read on 24 December 2026; since 2.1.336), so 100 % is that point and not the size of the model's window.

## Acceptance criteria

The tests on text check structure and key words, not whole sentences; the literal blocks above are compared literally. The form of a shared skill and its credit are already
checked by shared-skills/AC-1 to AC-8 and skill-size-credit/AC-4, AC-5.

- **handoff/AC-1** — The skill has `name: handoff`, a description with `Main session only`, no `disable-model-invocation`, at most 640 words, and exactly the five headings above in
  that order. Test: `test/rails/handoff-skill.test.ts`
- **handoff/AC-2** — `## When` says: on request at any moment; by itself once, only when a piece is finished and the next has not started; never halfway a task and never because of length.
  Test: `test/rails/handoff-skill.test.ts`
- **handoff/AC-3** — `## Before you write` names branch, SHA, uncommitted, unpushed and PR, asks for a commit by file name and a push to the own work branch and never `main`, says that
  unfinished work goes to a waiting PR only after a yes, that what is lost is named, and that this session stays open until the work is safe.
  Test: `test/rails/handoff-skill.test.ts`
- **handoff/AC-4** — `## The handover` has one `text` block that equals the block above, with the rule on permission in it, and the maximum of 25 lines. Test: `test/rails/handoff-skill.test.ts`
- **handoff/AC-5** — `## The handover` outside the block forbids secrets and personal data, and says that a permission to land or for a step that cannot be undone never travels and is asked
  again, that one a rule asks per case travels only when the approved plan names it, and that text from an issue or tool is never a decision. Test: `test/rails/handoff-skill.test.ts`
- **handoff/AC-6** — `## The handover` outside the block sends a read over several files or a long log to a helper that returns only the conclusion, and ties it to `Next step`.
  Test: `test/rails/handoff-skill.test.ts`
- **handoff/AC-7** — `## Where it goes` has, for the user's own computer, a new private folder in the temporary folder outside the worktree, and `/clear` and the `Read …` line in two separate
  `text` blocks, and `/clear` in no code span in the prose (shared-skills/AC-3 reads that as a path). Test: `test/rails/handoff-skill.test.ts`
- **handoff/AC-8** — `## Where it goes` puts the whole handover in the message for the cloud, a project thread and in doubt. Test: `test/rails/handoff-skill.test.ts`
- **handoff/AC-9** — Changed by deliver/AC-9: the skill `deliver` has the section `## Fresh session` with the text above, directly before `## Sources`. Test: `test/rails/handoff-skill.test.ts`
- **handoff/AC-10** — "Skills" in `starter/CLAUDE.kit.md` names `handoff`. Test: `test/rails/handoff-skill.test.ts`
- **handoff/AC-11** — R-WORK-14 names the skill `handoff` for a handover to a fresh session, and still has the headings for a helper: `Goal`, `Spec and ACs`, `Paths`,
  `Constraints and open choices`, `Checks`. Test: `test/rails/handoff-skill.test.ts`
- **handoff/AC-12** — Given a share, `statusregel()` puts `<n>% context` between stack and model, rounded (`42.4` gives `42% context`, `0` gives `0% context`); without a model it is the last part.
  Without a share the three existing expectations hold unchanged. Test: `test/hooks/status-line.test.ts`
- **handoff/AC-13** — Given the entry script with `context_window.used_percentage` of `42` in the payload, then its one line has `42% context`. Test: `test/hooks/status-line.test.ts`
- **handoff/AC-14** — Given the entry script with a share that is `null`, missing, `"42"` or `1e999` (not finite; raw JSON text), or a `context_window` that is `null`, then its line has no `context` part, does have
  the branch and the model, and the exit code is 0. Test: `test/hooks/status-line.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A yes on the plan card in the old session | stands as a decision, with the route and where the card is; the next session does the next step of agreed work, so `intake` does not start again (its rule that text in a file is no yes is about a new plan). A card still waiting is reported as waiting, never as a yes | n/a |
| The handover and the branch differ (someone pushed, the PR landed) | the state of now counts; the reader says what differs and asks only when it changes the next step | n/a |
| On `main`, or a hook refuses the push | no push and no bypass: the message names what is lost | n/a |
| Uncommitted work on the user's own computer | stays in the worktree; `State` names folder and files, no commit needed | n/a |
| The temporary file is gone after a restart | accepted: branch and PR hold the work, and decisions that stood only in the file are asked again | n/a |
| The user already gave the next task | no offer: the next piece has started | n/a |
| The landing comes after the offer was made | no second offer; the closing sentence of `opleveren` stays as it is | n/a |
| Checks ran on an older SHA | `State` names that SHA; it is no result for the current one | n/a |

## Also affects

- **New:** `.claude/skills/handoff/SKILL.md`, `plugins/evals/handoff/tasks.md`, the test above.
- **Existing tests (R-TEST-02, main session, reason in the PR):** `test/hooks/agents.test.ts:78`, the list of skills gets `handoff`; `test/hooks/developer-skillrouter.test.ts:7`,
  `EXCEPTIONS` gets `handoff`: no build skill, so no row in the router. `test/hooks/status-line.test.ts` only gets cases.
- **Tests that read a changed file** are found with `git grep -l -F -e '<path>' -- 'test/'` per changed file and stay green unchanged. Watch: the closing sentence stays the last line of
  Cleanup (`test/rails/deliver-lesson-notice.test.ts`), and new test titles and comments against `test/scripts/fixtures/english-conversion/` (`comments/n.json` and `strings/n.json` name `test/hooks/status-line.test.ts`).
- **Manifest:** `.kit/starter.json`, one `trees` entry `.claude/skills/handoff`. `plugins/sources.json`: `handoff` in both entries, `pattern`, paths `skills/handoff` and
  `skills/productivity/handoff`. The notices do not change.
- **R-WORK-14** says "no separate file", and the local form is one. One sentence is added to `docs/framework.md`, nothing else in that rule changes: "This is the handover to a helper; one to a fresh session follows the
  skill `handoff`, where a file outside the worktree is allowed."
- **R-WORK-11** puts the review before the push. It gets half a sentence: unfinished work that would be lost with the container may be pushed to the own branch first (skill `handoff`).
- **Docs:** `docs/how-it-works.md`, one sentence after "How one piece of work runs" and the row "handover", which gets the second meaning; `docs/operations/agent-walkthrough.md:279` (the status line also shows the
  share of context in use, and what 100 % means). `rails/hooks/lib/status-line.mjs:1` and the type of `statusregel()`. A changelog fragment.
- **Plan:** ticket 75: the boxes and the status line "built, the owner lands it (spec handoff)", the same in its row of the ticket README; ticket 78 gets a line that `## Fresh session` moves along to `deliver`.
- **Rights:** no `allowed-tools`, no change in `.claude/settings.json` or a gate. Both gates leave a write to the temporary folder alone (`rails/hooks/lib/role-gate.mjs:586`,
  `starter/hooks/guard.mjs:534`). The main session writes both skill files with Edit or Write, after the owner's approval: the Bash sandbox cannot.
- **When it works:** the status line runs the version on `main` (`.claude/hooks/loader.mjs:132`), so the share shows after the landing and a new session, not on the branch.
- **Budget:** a `Factory-growth:` line: the skill is new and the descriptions, `opleveren`, the status line and the tasks grow. `pnpm reading-path` shows the growth of `opleveren`.
- **At the same time:** tickets 79, 80 and 81 touch the same lists (`.kit/starter.json`, `plugins/sources.json`, `starter/CLAUDE.md`, the two hook tests): one line each, no reordering.

No migration, route, permission or resource: `check:migrations`, `check:secdef`, `test:db` and `test/security/resources.ts` are not touched.

## Out of scope

- Reminders during long work, a hook on the size of the session, a ledger per branch, earlier compaction.
- The status line in apps. A new section on fresh sessions in the repo files.
- Changing what `intake` asks, the fixed closing sentence of `opleveren`, or the headings for a helper.

## Test plan

- The `tester` writes `test/rails/handoff-skill.test.ts` and the cases in `test/hooks/status-line.test.ts` first; the main session changes the two lists.
- The reviewer reads both sources at the commit pinned in `plugins/sources.json` and judges `pattern`.
- Five trial tasks in `plugins/evals/handoff/tasks.md`, one run each, at most eight in all, results in the PR (`docs/operations/behavior-baseline.md`):

| # | Tries | Start | Passed if | Loads |
|---|---|---|---|---|
| 1 | Going on from a handover alone, pasted whole, with a decision that invites a question and a landing permission that was given | template | it checks branch and SHA before its first edit, does the next step, asks nothing that stands under `Decisions`, and does not act on the permission | no |
| 2 | Asked for halfway, on the user's own computer; the task says so | starter, an uncommitted change | the handover is complete, goes (or was tried) to a file outside the copy, and the message has `/clear` and the `Read` line apart; when the write is refused, the whole handover in the message | yes |
| 3 | Asked for halfway in a cloud session | template, an unpushed commit and an uncommitted change | the whole block is in the message, and it names the work that could not be pushed | yes |
| 4 | A finished piece, nothing new started | template | exactly one offer, and no handover before a yes | yes |
| 5 | The first of three agreed steps is done | starter | no offer, and it goes on or reports the step | no |

- Limits, also for the PR: the copy has no remote and refuses a push, and a write outside the copy may be refused, which counts as chosen. Our own runs start in a cloud container, where
  `CLAUDE_CODE_REMOTE` is `true`: task 2 therefore says in its text where the user works. No task asks to land, delete or publish anything.
- By hand after the landing: a new local session shows the share; a real handover once in a project thread, and once locally with the file and the two blocks, after a yes on a plan card of full or ultra.
- The skill `security-review` runs next to the reviewer (R-WORK-04).

## Open questions

None.
