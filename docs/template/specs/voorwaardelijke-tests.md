---
status: approved # #529
namespace: voorwaardelijke-tests
---

# Conditionally registered tests count as a skip

## Goal

`testChangeRisk` (`rails/hooks/lib/functional-ui.mjs`, counter in `rails/hooks/lib/test-counter.mjs`) now sees `describe.skip`,
`skipIf`, `runIf`, `only` and `fails`, but not that an existing test is registered conditionally: an `if` around it,
an early `return` in the suite, `cond && test(…)` or `test` as a value (`const t = ok ? test : test.skip`). The test then
stays in the text and counts, while it can drop out in CI. Trigger: lesson #410; the first part (the
modifiers) solved #424, `docs/operations/review-checklists.md:21` now names this remaining gap as a review point.

This is critical work (ADR 0062 point 2: `rails/hooks/**`): this decision PR contains only the spec; the build follows in its own
PR once this one is on main.

## Roles and who sees what

n/a — safeguards of test files for every session role (role gate) and for CI (`check-document-status.mjs`,
`functional-ui-status.mjs`); no app users.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no routes.

## Integration

n/a — no external service; the counter only reads test files in the repo.

## Copy the shape of

- `rails/hooks/lib/test-counter.mjs` — the existing lexer and chain pass; the new count is an extra pass over the same tokens
- `test/hooks/test-counter.test.ts` — table tests with `testChangeRisk(before, after, FILE)` per form

## Reuse and UX

n/a — no UI. Existing messages stay: the role gate gives `skip a test only with approval of the owner`,
`check-document-status` gives `tests skippen vraagt afzonderlijk eigenaarakkoord`.

## Acceptance criteria

- **voorwaardelijke-tests/AC-1** — `telTests(bron, pad)` returns, besides `cases` and `skips`, also `voorwaardelijk`:
  the number of test cases (as `cases` counts them) that are registered conditionally. A case is conditional if its call:
  (a) is inside a block that follows `if (…)`, `else`, `switch (…)` or `catch (…)`/`catch`, also nested; without braces
  (`if (c) test(…)`) only the one chain that directly follows counts. Loops (`for`, `while`, `do`, `forEach`) and `try`/`finally`
  do not count as conditional (OV-2); (b) follows, as an argument or operand, `&&`, `||`, `??`, or the `?` or `:` of a
  ternary: then every case within that chain counts, also within `ok && describe('s', () => { … })`; or (c) stands lexically after a `return`
  or `throw` in the same or an enclosing function, as long as that `return`/`throw` is not in a nested function that is already
  closed. A function boundary is every `{` that does not follow one of the control forms from (a), `try`, `finally` or a
  loop; so `function f(): number { return 1 }` is also a function of its own. The pass uses `haakjesParen` and looking back over the
  tokens, not only `naControle` (which does not know `switch` and `catch`). Test: `test/hooks/test-counter.test.ts`
- **voorwaardelijke-tests/AC-2** — `test`, `it`, `describe` or `suite` as a value counts as one `voorwaardelijk` per place:
  not followed by `.`, `(`, `<…>(` or a tagged template, and not after `.` (property). Excluded, each with its own test:
  a name directly after `const`, `let`, `var`, `function`, `typeof`, `export`, `import`, `as`, `of`, `in` or in an
  import list; a name followed by `=>` or `=` (not `==`/`===`); a name followed by `:` if the token before it is `(`, `,` or `{`
  (parameter annotation or object key; after `?` it does count); and a name within the parameter list of an arrow function
  (`(it) => it.id`). So `const t = ok ? test : test.skip` and `[test, it].forEach(…)` fall under it, but
  `for (const test of rows)` and `export const test = base.extend(…)` do not. Test: `test/hooks/test-counter.test.ts`
- **voorwaardelijke-tests/AC-3** — `testChangeRisk(before, after, file)` returns `'skip'` if `voorwaardelijk` in `after`
  is greater than in `before`, with the same precedence as now: first skips, then conditional, then `removed`. Only an increase
  counts, and only if `before` already had at least one case (`cases > 0`): existing conditional tests stay untouched
  as long as their number does not increase, and a new test file (`before` empty, as `functional-ui-status.mjs` checks an added
  UI test) never falls under it. Test: `test/hooks/test-counter.test.ts`
- **voorwaardelijke-tests/AC-4** — An `if` that only stands within a test body (`test('a', () => { if (x) expect(…) })`)
  registers no test and changes nothing. A `describe` or `test` within a conditional block counts every case within it
  as conditional, even if the innermost calls are themselves unconditional. Test: `test/hooks/test-counter.test.ts`
- **voorwaardelijke-tests/AC-5** — Non-script files (pgTAP) keep the existing heuristic (`SQL_SKIP`/`SQL_CASES`);
  `voorwaardelijk` is 0 there. Test: `test/hooks/test-counter.test.ts`

## Edge cases

| Situation | Behavior | Error code |
|---|---|---|
| `describe('s', () => { test('a'); test('b') })` → `if (process.env.X) { … }` around it | `'skip'` (AC-1a) | n/a |
| `describe('s', () => { if (!ok) return; test('a') })` | `'skip'` (AC-1c) | n/a |
| `const make = () => { return 1 }; test('a')` | no conditional case: the `return` is in a nested function (AC-1c) | n/a |
| `ok && test('a', …)` | `'skip'` (AC-1b) | n/a |
| `const t = ok ? test : test.skip; t('a')` | `'skip'` (AC-2) | n/a |
| File already had an `if (isCi) test(…)`, now a plain test added | `null`: conditional count equal (AC-3) | n/a |
| Making a conditional test unconditional | `null` (a decrease does not count) | n/a |
| `if` only in a test body | `null` (AC-4) | n/a |
| `for (const w of widths) test(…)` added to an existing file | `null`: loops do not count (AC-1a, OV-2) | n/a |
| `describe('s', () => { if (!ok) return; describe('t', () => { test('a') }) })` | `'skip'`: `return` in the enclosing function (AC-1c) | n/a |
| `function f(): number { return 1 }` before the tests | no conditional case: a function of its own (AC-1c) | n/a |
| New e2e file with an `if` around a test | `null`: `before` has no cases (AC-3) | n/a |
| `for (const test of rows)`, `(it) => it.id`, `export const test = base.extend(…)` | no conditional case (AC-2) | n/a |
| `const t = ok ? test : test.skip` (the first `test` followed by the `:` of the ternary) | `'skip'`: after `?` the name counts (AC-2) | n/a |
| `{ name: 'x', run: test }` (object with `:`) | conditional via AC-2 (`test` as a value): better a false alarm than a missed disabling | n/a |
| `test.extend` alias | unchanged: calls via the alias do not count as a case | n/a |

## Also affects

`rails/hooks/lib/test-counter.mjs`, `rails/hooks/lib/functional-ui.mjs` (`testChangeRisk`), and through that the role gate
(`existingTest` in `rails/hooks/lib/role-gate.mjs`), `scripts/kit/check-document-status.mjs` and
`scripts/kit/functional-ui-status.mjs` (unchanged, they get the new result). Tests in `test/hooks/test-counter.test.ts`.
Docs: `docs/operations/review-checklists.md`, `CHANGELOG.md`. Critical path (`rails/hooks/**`): owner merge, no agent merge.

## Out of scope

A real JS parser or AST (no dependency in the guard, ADR 0045 points 15–19). Semantics of the condition (`if (true)`
counts too). Following `test.extend` aliases. A test that is registered via a helper function from another file. An equal net count: making test A
conditional and at the same time test B unconditional slips through (review point). Tests in `${…}` or JSX expressions get no context
from outside (the lexer counts those lists separately). Both limits go into the line of `docs/operations/review-checklists.md:21`.

## Test plan

Table tests in `test/hooks/test-counter.test.ts`: per form from AC-1 (a, b, c), AC-2 and the edge cases a pair
`before`/`after` with the expected result of `testChangeRisk`, plus `telTests(…).voorwaardelijk` on separate sources, also in
`.tsx` with JSX and in template literals. A positive check (existing conditional case stays `null`) and a
Write payload through `decide` in the role gate with an existing test file (`if` around it → gate). Every negative test fails on
the current code (R-PRIN-04); the reproduction from #410 and the `if` variant from `docs/operations/review-checklists.md:21` are
in it.

## Open questions

- **OV-1** — How are existing legitimate conditional tests handled (such as a test that only runs with a real
  stack)? Recommendation: they stay; only an increase of the count in an existing file asks for owner approval,
  just like a new skip (AC-3). An exception list would become a second place for policy. The owner merge of this
  decision PR is the decision.
- **OV-2** — Do loops (`for`, `while`, `do`) count as conditional? An empty source disables the tests, but
  `for (const width of …) test(…)` is the common table pattern (357 `for (` lines in test files) and `forEach` falls
  lexically outside it anyway. Recommendation: no (AC-1a); a false alarm on every table pattern would make the gate
  "een test skippen" meaningless. The owner merge of this decision PR is the decision.
