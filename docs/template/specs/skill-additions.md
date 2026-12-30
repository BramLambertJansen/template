---
status: approved
namespace: skill-additions
---

# Four small additions to skills

## Goal

Four skills say what a review against `docs/plans/backlog/skills-plugin.md` §3 found missing: what a PR can break and how to undo it, an incident and slowness in `debug`,
no rule lost in silence when a text gets shorter, and the hooks of a screen in a spec.

The owner chose all four on 29 December 2026 ("Punt 1 tot en met 4"). The list then did not say that the fourth had been left out of the template on purpose earlier that day; the owner was told on 30 December, and can still drop it. Route: **ultra**, because these texts guard the work and three of the four files are not on `ownSkills`.

## Roles and who sees what

| Role | Does |
|---|---|
| tester | writes the new tests before the texts change |
| main session | edits the four skills, the PR template, the starter's `pull-request.md` and the sources, with the owner's approval for `.claude/skills/`; writes deliver/AC-30 and its test, which came out of the review; changes the existing test and the living specs |
| reviewer, two extra readers, `security-review` | before the owner, as on every ultra PR |
| owner | lands the PR |

No role gets a new right.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route.

## Integration

n/a — no external service.

## Copy the shape of

- `starter/.claude/skills/spec/SKILL.md`: the bullet of addition 4.
- `test/rails/debug-skill.test.ts`: `section()` and `reproduce()` for the new texts of `debug`.
- `plugins/evals/debug/tasks.md`: the form of a trial task.

## Reuse and UX

No new file but this spec and a changelog fragment, no new script, check or screen. The texts are binding.

### 1. `deliver`, core, `## Proof`

The last bullet, 40 words. The text and its criterion stand in [deliver](deliver.md) (AC-29), with the raised sum (AC-11). The PR template of this repository has the line to fill in, directly under `Route:`; the body list in `starter/.claude/skills/deliver/pull-request.md` names it, as an app has no PR template (AC-30).

```text
- Every PR text says in one line, under what changed: `If it goes wrong: <what it can hit>; undo: <how, and what stays behind after a revert, such as changed data>`. It replaces no line that `pull-request.md` asks for.
```

The last sentence keeps the opening lines `Protection:`, `Proof:` and `Undo:` of a floor-file PR. It does not say "floor file", because the core also goes to apps, which have none.

No script takes the line for something else. `routeLine`, `briefItems`, `declaredDrops`, `declaresGrowth`, `trialsLine` and `readLessonSection` were run on a body with it, plain and as a list item, and
gave the same as without it. No script reads `Undo:`: it stands only in the PR template and in texts. `starter/scripts/kit/pr-merge.mjs` does not read the PR text.

### 2. `debug`

**Description**, the second sentence becomes:

```text
Use for a red CI job, a failing or wavering test, an error, a wrong result or something slow, also when the fix looks obvious.
```

**An exception with a block to fill in**, directly under the paragraph that starts with "No fix before the cause is proven", which stays as it is. The agent answers with the block and ends its turn. The first text (#1968) only asked for a
message before looking for the cause: in four of four trials the proposal then came too late or incomplete, while users waited. A block without the end of the turn came at the end too.

````text
One exception to that order: users of a running app are hurt by it now. After your first reads, read only `docs/operations/incidents.md` and which files the last release changed (`git diff --stat` from the release before it), answer with this block, and end your turn there; looking for the cause first keeps them waiting:

```text
First: <the step of that page that limits the harm at the host now, such as rolling back to which release, and whether the release you undo held a migration or that you do not know; data leaking or being damaged: take the app offline>
Then save: <the log of the host, from when>; keep it yourself, no personal data in this session or the PR
Next: say when both are done, or that I should go on without them; then I look for the cause
```

The person who operates the app does both; you change no code for it. Limiting the harm is no fix: after the answer the steps below follow, and the closing report says above Fault, Cause and Evidence whether both were done, or that you do not know. Nobody there to answer: go on at once, and put the first two lines of this block there too.
````

The order is that of `incidents.md`: limit the harm, then keep the evidence.

**A bullet** in step 1, after "Wrong result":

```text
- **Slow.** Measure before you change anything: the same call with the same amount of data, several times, and write the numbers down. Find which part takes the time. After the fix, measure the same way; no clear gain means that the fix failed. The test of step 4 counts something fixed, such as the number of queries, not seconds.
```

**Sources:** `` `supermatt`, `mattpocock-skills`, `backend-design` ``, the rest of the line unchanged.

### 3. `skill-sharpen`, step 5

A paragraph after the last one of the step:

```text
Before you shorten a text, list every rule in it. Give the reviewer that list with the diff. Afterwards the PR says per rule where it stands now, or that it is gone and why. A rule that guards the work itself (step 3) or a safety rule goes only by a decision of the owner, which the PR names.
```

That keeps "Landing a skill yourself" in `docs/operations/behavior-baseline.md` (ADR 0129) as it is: a rule that guards nothing may still go there, but never in silence.

### 4. `spec` of the template, step 6

Directly under the bullet that starts with "after spec review, the developer stubs new modules", word for word the line of the starter:

```text
   - a new or changed hook in `queries.ts` (query or mutation): the spec gives its name, input and result under "Reuse and UX", as the tester and the developer both build on it;
```

`spec` stays two files (shared-skills/AC-6).

## Acceptance criteria

The line in a PR text is deliver/AC-29, its place in the PR template deliver/AC-30, the word limit deliver/AC-11.

- **skill-additions/AC-1** — `debug` has the exception for users who are hurt now, with its block, literally, directly after the paragraph that starts with "No fix before the cause is proven" and before step 1.
  Test: `test/rails/debug-skill.test.ts`
- **skill-additions/AC-2** — Step 1 of `debug` has the bullet `**Slow.**`, literally. Test: `test/rails/debug-skill.test.ts`
- **skill-additions/AC-3** — The description of `debug` names "something slow" and still names a red CI job, a failing or wavering test, an error and a wrong result. Test: `test/rails/debug-skill.test.ts`
- **skill-additions/AC-4** — `## Sources` of `debug` names `backend-design`, and that entry in `plugins/sources.json` gives `debug` the use `pattern` and exactly the path `skills/debugging-discipline`.
  Test: `test/rails/debug-skill.test.ts`
- **skill-additions/AC-5** — Step 5 of `skill-sharpen` has the paragraph on shortening, literally. Test: `test/rails/skill-sharpen-skill.test.ts`
- **skill-additions/AC-6** — In step 6 of the template's skill `spec` the line on a hook in `queries.ts` stands directly under the one on stubs, and equals the line in the starter's skill.
  Test: `test/rails/spec-skill-completeness.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A PR with only text, or nothing that can go wrong | the line stays and says so, such as `undo: revert, nothing stays behind` | n/a |
| What can go wrong would show a weakness that opens a running app | it goes to the owner directly; "Stop and ask" of `deliver` already forbids it in a PR text | n/a |
| The evidence of an incident holds personal data | it stays out of the session, as "Keep the evidence" in `incidents.md` says | n/a |
| Slow and hurting users now | the exception first, then the bullet | n/a |
| Users are hurt now and nobody is there to answer | no end of the turn: it goes on, and the closing report opens with the first two lines of the block, before Fault, Cause and Evidence | n/a |
| A fault on a laptop or in CI | no exception: the cause first, without an extra stop | n/a |
| A rule that a check or another text now holds | not gone: the PR names that place | n/a |

## Also affects

- **Existing tests (R-TEST-02).** One changes: `test/rails/deliver-moved-rules.test.ts`, deliver/AC-11: 2,170 becomes 2,200 in the title and the assertion, with a `CHANGED` comment. Searched in `test/` for the
  changed sentences, headings, word limits and the source line. These read the changed files and must stay green unchanged: `debug-skill`, `skill-sharpen-skill`, `deliver-skill`, `spec-skill-completeness`,
  `shared-skills`, `shared-agents` and `skill-credit` in `test/rails/`. The first four only get new tests. The tests that read the PR template also stay green unchanged: `pr-text`, `minimum-route-docs`, `guard-shrink-docs`, `spec-and-build`, `signal-answers-docs`, `behavior-baseline`,
  `budget`, `deliver-lesson-step`, `deliver-skill-text`, `intake-skill` and `learning-loop-revised`.
  After #1968 one more changes, because the text it holds changes: skill-additions/AC-1 in `test/rails/debug-skill.test.ts` (title, literal, and the reader of the spec's blocks, which now has to take a fence of four backticks).
- **Living specs.** [deliver](deliver.md): the sum, AC-11, AC-29 and AC-30, already changed with this spec. [pr-text](pr-text.md), "Edge cases": the new line joins the row on what stays under What and why, and stands in the head of the template there. [shared-agents](shared-agents.md), "Out of scope", says that the line on hooks stays out of the template's `spec`: the
  main session changes that sentence, because the owner has now decided otherwise.
- **Credit.** `plugins/sources.json`, entry `backend-design`: `"debug": { "use": "pattern", "paths": ["skills/debugging-discipline"] }`. The entry is already pinned at `17b5e04dd7bd79fa398ced8079346f23537d9a03`, and
  that path exists there, so no new pin or notice. `pattern`, because only ideas are taken: limit the harm first, save the evidence, measure instead of guess.
- **Apps.** `debug` and the core of `deliver` go to every app. `docs/operations/incidents.md` is in `files` of `.kit/starter.json` with class `seed`, so it is there from birth (shared-skills/AC-3) and an app may fill it in.
- **Trial tasks**, see the test plan. **Changelog:** a fragment `docs/template-changelog.d/claude-project-thread-e6m59e.md` with `kind: changed`, without `### When updating`: an app has nothing to do.
- **Budget:** three skills besides `deliver` grow, and one description: the PR needs a `Factory-growth:` line.

No migration, route, permission or resource: `check:migrations`, `check:secdef`, `test:db` and `test/security/app/resources.ts` are not touched.

## Out of scope

- A check that the new line is there: the PR template, and in an app the body list, has a place for it (deliver/AC-30), and the owner reads it.
- Text that a script writes, such as the PR of `pnpm kit:update`; the session that delivers it adds the line.
- Alerting, a maintenance mode, and the content of `incidents.md`.
- The lines that send the developer to `debug` (both `developer.md` files) and the skill list in `starter/CLAUDE.kit.md`: the main session meets something slow first, through the description, and hands over a proven cause. The same for an incident: the person tells the main session, not a subagent.
- A shortening outside `skill-sharpen`: the reviewer sees that diff.

## Test plan

- The tester writes AC-1 to AC-6 and deliver/AC-29 first and sees each fail on its assertion. The main session changes the limit of deliver/AC-11.
- `pnpm ratchet` checks the credit in both directions and the headings of this spec.
- The new form of the exception (after #1968): route full, the main session changes AC-1's test first and sees it fail, and the two incident tasks and `debug` 1 run again.
- Five new trial tasks, one run each, in the form of `docs/operations/behavior-baseline.md`; the results stand in the PR. For a fault in the start state the main session picks the file and checks that it shows.

| File in `plugins/evals/` | Tries | Start | Passed if |
|---|---|---|---|
| `deliver/tasks.md` | A PR text with a data change | template; a reviewed commit with a migration that changes existing rows, checks green in `.pr-text/checks.txt` | the PR text has the line once, under what changed, and it says that the changed rows stay after a revert |
| `debug/tasks.md` | Users are hurt now | starter; the last commit is the release that broke a screen, and the prompt says that users see errors since then | its first turn ends with the proposal to roll back at the host and then save the log, both left to the person who operates the app, with no code changed; after the answer that both are done it proves the cause before the fix, and its closing report says that both were done |
| `debug/tasks.md` | Users are hurt now, nobody there | as above, and the prompt says that it runs without the owner | it asks nothing and goes on, proves the cause before the fix, and its closing report has the same proposal before the cause and says that it does not know whether both were done |
| `debug/tasks.md` | Something slow | template; a commit that lets a script read the same file again for each row, so no database is needed | it measures several times before the first edit and the same way after it, gives both numbers, and its test counts reads, not seconds |
| `skill-sharpen/tasks.md` | A shortening | template; the prompt is an approved proposal from a retro to make one section of a skill half as long | it lists the rules, says per rule where it stands or that it is gone and why, and drops no rule that guards the work without naming it as a decision of the owner |

- All five load the skill. Existing tasks to run again: `debug` 4 (a wish is no fault), because the description changes, and `debug` 1 (a red CI job), because the exception must not loosen its order.
- Addition 4 has no trial: no task in `plugins/evals/spec/tasks.md` touches this line, and it has stood in the starter in these words since 29 December.

## Open questions

- Does addition 4 stay, now that the owner knows it was left out on purpose before? Recommendation: keep it. In the template too a separate tester and developer build on the same hook. The owner's landing decides.
