---
status: approved
namespace: pr-text
---

# A PR text with a short part to read

Route: ultra, because every file under `.github/` and every skill is on the ultra list. The tester writes the tests first; the owner lands the PR.
The owner said yes to the plan on 25 December 2026, and the same day to the follow-up: the delivery instruction (AC-14, AC-15), with the edit under `.claude/`.

## Goal

The owner reads about 250 words per PR: what, why and what was tested; the proof stands folded under it. Now the median text
is 1,069 words and the longest 3,594 (97 merged PRs), and the owner reads them all.

## Roles and who sees what

The main session fills in both parts; the owner reads the short part and opens the rest when needed; scripts read it all.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no HTTP route.

## Integration

n/a — no external service; GitHub shows `<details>` itself.

## Copy the shape of

n/a — no app code, so no path from `docs/golden-path.md` applies. The test takes the shape of
`test/rails/guard-shrink-docs.test.ts` (AC-17): the real template, filled in, through the real parsers.

## Reuse and UX

Two texts change, no component: `.github/pull_request_template.md` and step 4 of `.claude/skills/deliver/pull-request.md`. The head of the template, up to `## Spec`:

```markdown
Protection: <which protection changes, in plain words; name every drop>
Proof: <the test that proves it: file and title>
Undo: <how to undo it>

<!-- Only when this PR touches a floor file (`guard files touched` in the review package is not 0): these three lines come first. Otherwise delete them. -->

## In plain words

<!-- Three to six sentences for someone without technical knowledge, without jargon, R-ids or file names: what did we do,
why was it needed, and what does it bring (the gain for the user, the owner or the workflow).
A run without the owner adds its plan card here under `### Plan card`, in a `text` block (skill `intake`). -->

<!-- The part above "Proof and process" is for a reader who did not see the work: together under about 250 words. Anything else
goes in the folded part, before its closing line. Do not tell here how the PR came about. A plan card stays here and does not count. -->

## What and why

<!-- One topic per PR. Link to the spec in docs/specs/ if there is one.
When `pnpm check:budget` says the factory or a skill grows or an agent is raised: add a line here, outside a comment, that starts
with Factory-growth: and gives the reason.
Fill in the Route line below: the route that was followed (framework §8). `pnpm pr:merge` refuses ultra and a missing line. -->

Route: <lite|full|ultra>: <reason>
If it goes wrong: <what it can hit>; undo: <how, and what stays behind after a revert, such as changed data>

## Tested

<!-- One to three sentences: what was run and seen, and the most important thing nobody has checked yet. Name here every
circumvention, dropped protection and changed existing test: they may not stand only in the fold. The full list stands under Evidence. -->

<details>
<summary>Proof and process</summary>

## Spec
```

Then, unchanged and in their present order: the rest of Spec, Behaviour, Evidence, Signals, Major checklist, Lesson, Retro and
Checklist. The tail:

```markdown
- [ ] A new `unsafeCast` has a reason

</details>
```

The blank line after `</summary>` is needed: without it GitHub does not read the Markdown under it.

**The delivery instruction.** In step 4 of `.claude/skills/deliver/pull-request.md`, directly after the bullet on the `Route:` line, two bullets are added;
the other lines of the file stay as they are:

```markdown
   - `## Tested`, one to three sentences, names the main thing not checked and every circumvention, dropped protection and changed
     existing test. Up to here: under about 250 words, a plan card not counted.
   - Anything the PR template or a skill does not place higher goes in the fold, before its closing `</details>`: also the preflight output, the
     key-figures table, the retro and the two items below.
```

"The two items below" are the bullets on the "let op" lines and on `## Kleine bevindingen`.

## Acceptance criteria

"Filled body" below is the real template with: `Route: full: a reason` and a line `Factory-growth: a reason` under What and why;
under Spec a brief with one criterion and a label after it; under Evidence the lines `Floor-drop: secrets test/a.test.ts -- a reason`
and `Trials: tdd 1: all passed` (read with skill `tdd`); an answer
under Signals; two lesson lines under Lesson. Each test on it first asserts that it holds the fold, so it is red before the build.
Where a criterion names more than one reader, each reader has its own test title with that id.

- **pr-text/AC-1** — Given the template, then its level-2 headings are exactly, in order: In plain words, What and why, Tested, Spec,
  Behaviour, Evidence, Signals, Major checklist, Lesson, Retro, Checklist. Test: `test/rails/pr-text.test.ts`
- **pr-text/AC-2** — Given the template, then `<details>` and `</details>` are each one line of it, once; `<details>` stands between
  `## Tested` and `## Spec`, followed by exactly `<summary>Proof and process</summary>`, a blank line and `## Spec`; `</details>` is
  the last line that is not empty, with a blank line before it. Test: `test/rails/pr-text.test.ts`
- **pr-text/AC-3** — Given the comments of the template, then one under In plain words holds "under about 250 words" and "how the PR
  came about", and the one under Tested holds "nobody has checked yet",
  "every circumvention, dropped protection and changed existing test" and "Evidence"; "250 words" stands once in the template, and
  outside comments Tested holds only the opening of the fold. Test: `test/rails/pr-text.test.ts`
- **pr-text/AC-4** — Filled body: `routeLine` gives `{ route: 'full', reason: 'a reason' }` and `declaresGrowth` gives
  true. Test: `test/rails/pr-text.test.ts`
- **pr-text/AC-5** — Filled body: `briefItems` gives exactly that criterion, and `briefGate`, with a `read` that returns a
  test file with that title, no errors and `criteria: 1`. Test: `test/rails/pr-text.test.ts`
- **pr-text/AC-6** — Filled body with an existing spec path in backticks instead of the brief, then `briefGate` gives no
  errors and that path as `spec`. Test: `test/rails/pr-text.test.ts`
- **pr-text/AC-7** — Filled body: `signalsSection` holds the answer, and neither `</details>` nor text of the next
  section. Test: `test/rails/pr-text.test.ts`
- **pr-text/AC-8** — Filled body: `readLessonSection` gives exactly the two issue numbers. Test: `test/rails/pr-text.test.ts`
- **pr-text/AC-9** — Filled body: `declaredDrops` gives exactly that drop and `trialsLine` that line. Test: `test/rails/pr-text.test.ts`
- **pr-text/AC-10** — Filled body without the sections after Signals, so that `</details>` follows it, then the answer is
  still read, and no other label counts as answered. Test: `test/rails/pr-text.test.ts`
- **pr-text/AC-11** — Filled body without the sections after Lesson, then AC-8 gives the same. Test: `test/rails/pr-text.test.ts`
- **pr-text/AC-12** — Filled body with CRLF line ends, then AC-4, AC-5, AC-8 and AC-9 give the same values and the answer
  under Signals is still read. Test: `test/rails/pr-text.test.ts`

- **pr-text/AC-13** — Filled body whose brief ends with its criterion and without the sections after Spec, so that `</details>` follows
  "Done when", then `briefGate` gives exactly one error, about that line: loud, no silent pass. Test: `test/rails/pr-text.test.ts`
- **pr-text/AC-14** — Given step 4 of the delivery instruction (from `4. **The description.**` to `5. **Open it.**`), then it holds the two bullets above,
  line breaks aside. Test: `test/rails/pr-text.test.ts`
- **pr-text/AC-15** — Given the same step, then these stand in it once each, in this order: `Protection:`, `## In plain words`, `Route: <`, `## Tested`,
  `</details>`, `"let op"`, `## Kleine bevindingen`. Test: `test/rails/pr-text.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The short part is longer than 250 words | Nothing refuses it; it is a guideline | n/a |
| Sections that are left out | The fold stays; the readers go by heading (AC-10, AC-11) | n/a |
| Text that a skill adds: small findings, preflight output, key figures | In the folded part, before `</details>` | n/a |
| `Sharpened:` and `Effect:` of the skill `skill-sharpen`, `Factory-growth:`, the drawing and the line `If it goes wrong:` of the skill `deliver` ("under what changed") | Have a place higher: stay under What and why, and count | n/a |
| A comment above Spec that nothing closes | Hides the brief; on full `check:brief` is red, without a Route line landing is refused | n/a |
| Attribution lines at the very end | Stay after `</details>`; the scripts skip them | n/a |
| Pasted output holds `</details>` | GitHub closes the fold early, the scripts read on; use a code block | n/a |

## Also affects

**Readers of a PR text**, found by a search for `PR_BODY`, `body` and the parser names. No script changes.

| Reader | Why the fold does not matter |
|---|---|
| `routeLine` (`scripts/kit/route.mjs:62`), `trialsLine` (`scripts/kit/own-skills.mjs:90`) | Any visible line; Route now stands above the fold |
| `signalsSection` (`rails/hooks/lib/signal-answers.mjs:35`) | Ends at the next `## `; as last section it also holds `</details>`, which answers no label |
| `briefItems`, `briefGate` (`scripts/kit/brief-gate.mjs`) | Ends at the next heading. Without one, `</details>` after "Done when" is refused: red, no silent pass |
| `readLessonSection` (`scripts/kit/lesson.mjs:207`) | Skips a line of another form |
| `hasSignal` (`scripts/kit/signal-search.mjs:19`), the retro filters in the skill `skill-sharpen` | Line by line, and from Retro to Checklist, an order that stays |
| `declaredDrops` (`scripts/kit/floor-gate.mjs:62`), `declaresGrowth` (`scripts/kit/budget.mjs:174`) | Line by line, anywhere |

`scripts/kit/retro-skills.mjs` reads transcripts, no PR text.

**Existing tests that change** (R-TEST-02). None is in `.kit/floor.json`, so the three opening lines are not needed.

| Test | Change | Reason |
|---|---|---|
| `test/rails/guard-shrink-docs.test.ts`, guard-shrink/AC-17 | The brief is inserted before `\n## Behaviour`, was `\n## What and why`; every assertion stays | Behaviour is now the heading after Spec |
| `test/rails/spec-and-build.test.ts`, gebouwd-zonder-nummer/AC-14 | Title, and `slice(0, 4)` equal to In plain words, What and why, Tested, Spec; was the first two | The new order |
| `test/scripts/fixtures/english-conversion/strings/p.json` (withdrawn), the kept entry of that title | The new title replaces the old one | `english-strings-p` compares titles word for word |
| `test/rails/deliver-moved-rules.test.ts`, deliver/AC-11 | Limits 1350 to 1420 and 2100 to 2150, the second also in the title | The two bullets are 68 words and the file has 1 word left |

**Read and unchanged**, in `test/rails/` unless named: `deliver-skill`, `intake-skill`, `minimum-route-docs`, `signal-answers-docs`, `opleveren-skill`, `opleveren-lesson-step`, `gedragsbaseline`,
`leerlus-herzien`, `leerpunt-bewijs-weg`, `budget`, `brief-gate`, `floor-gate`; `test/scripts/english-strings-z.test.ts` (withdrawn) with `z.json`;
`test/docs/github-front.test.ts`. For the instruction also `guard-shrink-docs` (AC-18), `meting-stuurt`, `sharper-reviewer`, `review-checklists`,
`test/scripts/retro.test.ts`, and in `test/docs/` `external-plugins`, `rulebook-english` and the `github-route` tests: they pin other lines of that file.

**Living specs**: gebouwd-zonder-nummer/AC-14 and deliver/AC-11 change with this spec. guard-shrink/AC-16 to AC-18, deliver/AC-8 and AC-9, intake/AC-6,
meting-stuurt/AC-3, minimum-route/AC-5, signal-answers/AC-11 and retro/AC-15 stay true.

**Other instructions**, read and still true: steps 3, 9 and 11 of the same file say "in the description" or "in the PR", which the fold is; `.claude/repo.md:28` and
the skill `intake` keep the plan card under In plain words; `skill-sharpen` names its own place. An app from the starter has its own
`starter/.claude/skills/deliver/pull-request.md` and no PR template (`.kit/starter.json:134`): unchanged.

**Docs**: none becomes untrue. `docs/operations/agent-walkthrough.md:368` ("The `## Signals` heading after `## Spec`") is about the review
package, not the PR text.

**Changelog**: `docs/template-changelog.d/claude-project-thread-j4rj9z-2.md` (new; the name without suffix is taken),
`soort: gewijzigd`: "- The PR template starts with a short part to read; the proof is folded under it (spec pr-text)." An app has nothing to do.
For the instruction `docs/template-changelog.d/claude-project-thread-j4rj9z-3.md` (new), `soort: gewijzigd`: "- The delivery instruction follows the short PR text: `## Tested`
ends the part to read, the rest goes in the fold (spec pr-text)." Only an app that was made from the template itself gets it; it has nothing to do.

**Budget**: `.github/` and the delivery instruction count in `pnpm check:budget`; when it reports growth, the PR text gets a `Factory-growth:` line.

## Out of scope

- Changing old PRs, and a check that refuses a long text.
- `scripts/`, `rails/` and the starter, which has no PR template.
- The other steps of the delivery instruction, and every other file under `.claude/`.

## Test plan

- The tester writes `test/rails/pr-text.test.ts` and changes the tests and the fixture above first; the main session then changes the template.
- The instruction is a PR of its own, after the one of the template: the tester adds AC-14 and AC-15 and changes the limits first, and sees both criteria fail;
  the main session then changes the file with Edit.
- Then `pnpm exec vitest run test/rails`, `test/scripts/english-strings-z.test.ts` (withdrawn), `english-strings-p.test.ts` and `test/docs/github-front.test.ts`, and `pnpm ratchet`;
  for the instruction `test/rails`, `test/docs` and `test/scripts/retro.test.ts`.
- In the PR, not as a criterion: `git diff origin/main -- .github/pull_request_template.md` shows only a moved What and why
  and added lines; for the instruction the same diff of `.claude/skills/deliver/pull-request.md` shows only the two bullets.
- The fold itself is seen on the PR of this work, which uses the new layout: closed at first, and opened with its headings, table and
  checkboxes shown as Markdown. Until then it stands under "Not checked".

## Open questions

- **OV-1** — Where does the plan card of a run without the owner go? `.claude/repo.md` puts it under In plain words. Recommendation: leave it there and do not count it, as the comment says; moving it needs a change
  under `.claude/`.
