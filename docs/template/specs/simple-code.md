---
status: approved
namespace: simple-code
---

# No needless code

## Goal

An agent writes only what the task asks or clearly needs, in the template and in every app, and the reviewer checks it. Route: ultra (agent instructions). Trigger (R-PRIN-08): the owner's request of 30 December 2026.

## Roles and who sees what

Every agent follows it; the reviewer reports it as minor; the owner lands the PR.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route.

## Integration

n/a — no external service.

## Copy the shape of

- `test/rails/intake-docs.test.ts`: key words on a line of `AGENTS.md` and a rule of the rulebook.

## Reuse and UX

No screen, dependency or new check. Lint already holds part of the rule in `.ts` and `.tsx` (R-DOC-02): a needless null check or fallback, a catch that only rethrows, an empty block.
It lets through a catch with only a comment or a default and a `.catch()` that drops the error, and type-checked rules are off for `.js` and `.mjs` (`eslint.config.js:635`, `:647`). The rest needs judgement, so it is text plus review.

### 1. `docs/framework.md` §4, new line after R-CODE-13

```text
- **R-CODE-14** No needless code: change only what the task asks or clearly needs (a test or doc that a rule requires is needed). No fallback, check or error handling for what cannot happen; validate where data comes in from a user, an external service, the environment or a file (R-CODE-03). No helper or abstraction for one use, unless it keeps a function readable or within R-CODE-02, or its reuse is planned. A comment only where the logic is not obvious or a rule asks for one. Before you hand the work over, remove the temporary files and scripts that you surely made yourself and that no later step or session needs (a handover, a PR body and a review package stay), nothing else; an uncommitted file whose maker is not sure follows the skill `deliver`: name it and ask. Checks for security, rights and money always stay, also when they look double (R-PRIN-09), and so do the branches for missing input of a check that fails closed (`docs/dod.md`) and an `assert()` on an invariant (R-CODE-04); an error that can happen is never hidden. For new and changed code, no reason to clean up existing code. In `.ts` and `.tsx` ESLint holds part of it (`@typescript-eslint/no-unnecessary-condition`, `no-useless-catch`, `no-empty`), but not a catch with only a comment or a default, or a `.catch()` that drops the error; the reviewer judges the rest: needless code is minor, behavior nobody asked for is a spec deviation, a hidden error is a defect (AGENTS, spec simple-code)
```

### 2. `AGENTS.md`

"Types and code", in place of the line on function size:

```text
- No needless code (R-CODE-14): only what the task asks or needs; no fallback for what cannot happen, no obvious comment, no helper for one use (except readability, planned reuse); remove only unneeded temporary files you surely made. Checks for security, rights, money and missing input stay; never hide an error that can happen.
```

It may not grow (R-DOC-06), so these go out; each norm stands in the rulebook.

| Old | New | Stands in |
|---|---|---|
| ``- Functions ≤ 60 lines (`.ts`) or 120 (`.tsx`), max 3 parameters, depth 3 (R-CODE-02).`` | gone | R-CODE-02, held by lint |
| ``the way out is `unsafeCast(value, reason)` `` | ``way out: `unsafeCast(value, reason)` `` | R-CODE-04 |
| `explanation (terminal, worktree, outcome) in text; commands bare` | `explanation in text, commands bare` | R-WORK-21 |
| `; split only for interaction, verification or another terminal` | `; split if a result comes first` | R-WORK-21 |
| `In an app core is closed (R-ARCH-07).` | gone | first line under "Layers", R-ARCH-07 |
| ``Local: `compose.yaml`.``, ``(app: `docs/adr/`)`` | gone | a fact the repo shows; an app has its own `AGENTS.md` |
| ` (:8787)`, `briefly` (the doc of a change) | gone | `scripts/dev.mjs`; the form of a doc, no norm |
| `aware of the phase` | `per phase` | same meaning |
| `ask right away, no assumption` | `ask, no assumption` | R-WORK-21 |
| `, via the question prompt (concrete, bundled, no explanation); without a question tool: say so and ask separately` | `, via the question prompt; without it: ask separately` | R-WORK-21 |

### 3. `starter/AGENTS.md`, "Working agreements"

An app has no rulebook, so the limits are written out. The line "Quality comes before cost" ends at "as data, users and modules grow."; its last part, `, and build nothing the task or spec does not ask for`, moves into a new line right below it:

```text
- No needless code: only what the task or spec asks or needs; no fallback for what cannot happen (validate user input, outside services, environment and files), no obvious comment, no helper for one use except for readability or planned reuse. Checks for security, rights, money and missing input stay, also when they look double; never hide an error that can happen. Before handing over, remove only temporary files you surely made and nobody needs.
```

### 4. The reviewers

`.claude/agents/reviewer.md`, step 3 (cap 3,900 bytes, two tests):

```text
3. Correctness, duplication, needless code (minor), spec deviation, tests per AC and against each other over the same data (#1081).
```

`starter/.claude/agents/reviewer.md`, step 2: `Correctness, duplication, deviation from` becomes `Correctness, duplication, needless code (minor; behaviour nobody asked for is a deviation, a hidden error a defect), deviation from`, because an app has no rulebook that says so.

### 5. `docs/template-changelog.d/claude-project-thread-5tyyws.md`

```text
---
kind: changed
---

- Agents write no needless code and remove their own temporary files; checks for security, rights and money stay. The reviewer reports needless code as minor (R-CODE-14, `AGENTS.md`, spec `docs/template/specs/simple-code.md`).
```

## Acceptance criteria

Text is tested on key words per statement. A safety statement (checks stay, an error is never hidden, only your own files) is tested on what it says: the same check is red on a sample with that statement turned around (R-TEST-02).

- **simple-code/AC-1** — The rulebook defines R-CODE-14 once, in §4, and it names each of the five parts, the exceptions for a helper, what always stays (security, rights, money, also when they look double, fails closed, `assert()`, an error is never hidden), where input is validated, that only your own files go, that existing code is no target, and the weights: needless code minor, behavior nobody asked for a spec deviation, a hidden error a defect. Test: `test/rails/simple-code.test.ts`
- **simple-code/AC-2** — One line under "Types and code" of `AGENTS.md` cites R-CODE-14 and names the five parts, the exceptions for a helper, that only files you surely made go, and that checks for security, rights and money and the handling of missing input stay and no error is hidden. Test: `test/rails/simple-code.test.ts`
- **simple-code/AC-3** — One line of `starter/AGENTS.md` names the five parts, the exceptions for a helper, what always stays (also missing input), where input is validated and that nothing but your own files goes, without an R-id; "build nothing the task" is gone. Test: `test/rails/simple-code.test.ts`
- **simple-code/AC-4** — Step 3 of the template's reviewer and step 2 of the starter's each name needless code as minor and still name deviation from the spec; the starter's says that behaviour nobody asked for is a deviation and a hidden error a defect. Test: `test/rails/simple-code.test.ts`
- **simple-code/AC-5** — For `src/api/server.ts` and `src/web/main.tsx`, ESLint reports a sample of each of the three lint rules of R-CODE-14 as an error. Test: `test/rails/simple-code.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A check on rights stands in the route and in the policy | both stay | n/a |
| A catch returns a default for an error that can happen | a defect (`.claude/review/swallowed-errors.md`), not minor | n/a |
| A temporary file of someone else, or of unknown origin | stays (AC-1 to AC-3) | n/a |
| A handover for the next session in a temporary folder (skill `handoff`) | stays: a later session needs it | n/a |
| A function over the size limit | split it, also into helpers with one use | n/a |

## Also affects

- `test/rails/app-extensions.test.ts`, AC-4: the files an app loads go over 10,900 bytes; the limit becomes 11,300 (number and title), because the rule must reach every agent of an app. R-TEST-02 keeps byte limits, so the owner decided it (Open questions). The main session changes `app-extensions/AC-4` in its spec the same way.
- No other test or fixture changes (searched per phrase). `test/hooks/agent-texts-ac-together.test.ts` and `test/rails/intake-docs.test.ts` read changed lines; their key words stay.
- R-CODE-02: its source `(AGENTS, 0068)` becomes `(0068)`, and the comments at `eslint.config.js:697` and `test/rails/eslint-size.test.ts:5` name R-CODE-02 instead of `AGENTS.md`; the starter's overlay of the first is derived again.
- The skill `deliver` keeps its rule on files that were never committed: R-CODE-14 is about files you are sure you made, before the work is handed over. `shared-agents` and `kit-lesson-marker` name 10,900 bytes as the state of their day and stay.
- `developer.md` stays as it is: subagents load `AGENTS.md`, and steps 1 (report scope growth) and 8 (nothing beside the finding) agree with the rule.

## Out of scope

Cleaning up existing code, a new automatic check, the skills.

## Test plan

- The test file does not go to an app. The tester writes the file first; all fail on the old text but AC-5, which guards what lint already does, and the test with the reversed samples, which reads no file.
- `pnpm ratchet` proves that `AGENTS.md` did not grow; the size tests of the template's reviewer stay green.
- The PR closes no lesson, so it needs no behavior baseline (ADR 0107).

## Open questions

None. The owner decided on 30 December 2026 that the limit of app-extensions/AC-4 goes from 10,900 to 11,300 bytes.
