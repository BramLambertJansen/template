---
status: approved
namespace: brief-gate
---

# Brief gate

## Goal

On full a brief replaces the spec (ADR 0128), and with it the script that ties each criterion to a test. `pnpm check:brief` puts
that proof back: each line under "Done when" of the brief in the PR body names a test file that exists and holds a live test whose
title says the line.

## Roles and who sees what

n/a: a kit gate for agents; no app users. `scripts/**` is an owner path, so the owner lands this and every later change.

## Data changes (with grants)

n/a: no database.

## Routes and error codes

n/a: no routes.

## Integration

n/a: no external service. CI already hands the PR body to the fast gates through the environment (`PR_BODY`), never through shell
interpolation. The body is text by whoever writes the PR: the gate reads and prints it and runs nothing from it.

## Copy the shape of

- `scripts/kit/budget.mjs`: reads the PR body without HTML comments and prints names with `shown`; `scripts/kit/floor-gate.mjs` with
  `test/rails/floor-gate.test.ts`: pure functions, one `check:<name>: ` prefix, tests through a dynamic import.
- `scripts/kit/floor-tests.mjs`: `liveTitles` reads titles through the TypeScript AST; the gate reuses it.
- `scripts/kit/postgres-tokens.mjs`: `lexPostgres` reads SQL strings and comments as Postgres does; the gate reuses it.

## Reuse and UX

n/a: no UI. Output, each line with the prefix `check:brief: `:

- `no PR body, nothing to check` / `no brief under ## Spec, nothing to check` / `<n> done criteria, each with its test`
- `the brief has no criteria under "Done when:"`
- `"<line>": write it as - <criterion> — <test file in backticks>`
- `"<criterion>": <file> is not a test file` / `"<criterion>": <file> does not exist` / `"<criterion>": <file> cannot be parsed`
- `"<criterion>": no live test in <file> has this title`
- `"<criterion>": its test in <file> already proves another line`
- `<body-file>: cannot be read`
- `Route: full needs a brief ("Goal:", "Done when:") or an existing spec in backticks under ## Spec` / `no brief under ## Spec, a spec instead: <path>`

## Acceptance criteria

Test file of every criterion: `test/rails/brief-gate.test.ts`. A *label* is a line that starts with one of the names of the brief form
(`Goal`, `Out of scope`, `Done when`, `Paths`, `Tests that change`, `Layers`, `Also affects`, `Living specs`, `Choices`), in any case, then a
colon; the name may be bold (colon inside or outside). After `### ` or deeper the colon may be missing when nothing follows the name.

- **brief-gate/AC-1**: `briefItems(body)` in `scripts/kit/brief-gate.mjs` finds the brief. HTML comments do not count (an unclosed one up to
  the end), `\r\n` reads as `\n`, and only the section under the first heading `## Spec` counts (any case, more text may follow the
  word), up to the next `#` or `##` heading. It returns `null` for a `null` or empty body and for a section without the label `Goal` or
  `Done when`; for this test only, a label may also be indented or follow a list marker. Otherwise it returns a list of strings, empty when there is
  no `Done when` label or nothing under it.
  Test: `test/rails/brief-gate.test.ts`
- **brief-gate/AC-2**: Nothing under `Done when` is lost. After that label, up to the next label that is not indented and has no list marker, the closing
  fence of a code block opened before `Done when`, or the end of the section, every non-blank line lands in the list of `briefItems`: a list
  item (`- ` or `* ` after at most three spaces, also with `[ ] ` or `[x] `) without its marker, another indented line joined with one space to the
  entry before it, and any other line, also text after the colon of `Done when:`, an indented line without an entry before it and any other fence
  line (also ```` ```x``` ```` on one line, which opens nothing), as an entry with `? ` in front. A second `Done when` label adds to the same list.
  Test: `test/rails/brief-gate.test.ts`
- **brief-gate/AC-3**: `briefGate({ body, read })` returns `{ errors, criteria }`, `criteria` being the number of entries (`null` without a
  brief). An empty list is an error. An entry is valid only as `<criterion>`, a dash (`—`, `–`, `--` or `-`) with white space on both sides, and
  exactly one path in backticks at the end, optionally followed by `(new)` and a full stop; the last such dash splits, so a criterion may
  hold a dash itself. Every other entry, and always one that starts with `? `, is a "write it as" error, which prints the entry without `? `.
  Test: `test/rails/brief-gate.test.ts`
- **brief-gate/AC-4**: The path must be relative, normalized (no `./`, `//` or `..` segment), and a test path (`TEST_FILE` in
  `rails/hooks/lib/ac-coverage.mjs`) that ends in `.ts`, `.tsx` or `.sql`; otherwise the error is "is not a test file" and `read` is not
  called. When `read(file)` gives `null`, the error is "does not exist".
  Test: `test/rails/brief-gate.test.ts`
- **brief-gate/AC-5**: In a `.ts` or `.tsx` file a criterion is proven by a live test title that equals it, or that ends in `: ` plus it. Both
  sides are compared without backticks and `*`, in lower case, with every run of white space as one space and without a full stop at the end.
  A `test.each` title counts by its literal text, `%s` included; a title built with `${…}` does not count.
  Test: `test/rails/brief-gate.test.ts`
- **brief-gate/AC-6**: Only a test counts as a live title: not a `describe`, `suite` or `test.describe`, not a title in a comment, not a test
  that is switched off (`skip`, `todo`, `fixme`, `fails`, `xit`, `xtest`), and not a test inside a suite that is switched off, `test.describe.skip` and
  `test.describe.fixme` included. `liveTitles` gets an option for this; without it the function gives exactly what it gives today.
  Test: `test/rails/brief-gate.test.ts`
- **brief-gate/AC-7**: In a `.sql` file the comparison of AC-5 runs over the plain strings that `lexPostgres` finds (`''` reads as `'`), except
  the arguments of `skip(…)`, `todo(…)` and `todo_start(…)`. Text in comments and dollar quotes does not count. When the lexer fails, the error is
  "cannot be parsed".
  Test: `test/rails/brief-gate.test.ts`
- **brief-gate/AC-8**: One test proves one line. Per file, first each criterion takes the title that equals it, then each criterion left takes the first title that
  ends in `: ` plus it and that no other took; when only taken titles are left, the error is "already proves another line".
  Test: `test/rails/brief-gate.test.ts`
- **brief-gate/AC-9**: `pnpm check:brief` checks the working tree with the body from `PR_BODY`; `pnpm check:brief <body-file>` reads that file
  instead, also when `PR_BODY` is set. It exits 1 on any error, with every error on stderr, and on a body file that cannot be read; otherwise 0.
  Every line is one from "Reuse and UX", and text from the body with a control character is printed escaped.
  Test: `test/rails/brief-gate.test.ts`
- **brief-gate/AC-10**: `check:brief` is a script in `package.json` and a fast gate in `scripts/kit/gates.mjs`, so CI runs it in the job that sets
  `PR_BODY` (`.github/workflows/ci.yml`).
  Test: `test/rails/brief-gate.test.ts`
- **brief-gate/AC-11**: A body whose `Route:` line (`routeLine` in `scripts/kit/route.mjs`) says `full` and that has neither a brief nor a spec under
  `## Spec` is an error of `briefGate`, with `criteria` `null`. Another route gives no error, and neither does a missing or malformed line:
  `pnpm pr:merge` refuses that one.
  Test: `test/rails/brief-gate.test.ts`
- **brief-gate/AC-12**: On full a spec may take the place of the brief (R-WORK-07: a mechanism others build on). The section names it when it holds,
  outside HTML comments, a path `docs/specs/<name>.md` or `docs/template/specs/<name>.md` in backticks or as a link target, `<name>` being letters,
  digits and hyphens, for which `read` gives text. Then `briefGate` gives no error and also returns `spec`, the first such path. A section with the label
  `Living specs` never counts this way: it is a brief whose other labels are misspelled. In every other case there is no key `spec`. The CLI prints the
  "a spec instead" line for a returned `spec`. On another route, or without a valid `Route:` line, the message stays "no brief under ## Spec, nothing to check".
  Test: `test/rails/brief-gate.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The body changes after CI ran | a rerun replays the old event; only a new push brings the new body in (as with floor-gate) | n/a |
| Pre-push, a push to `main` | no `PR_BODY`: nothing to check, exit 0 | n/a |
| The body of an ultra, lite or Renovate PR | no label `Goal` or `Done when` under `## Spec`: nothing to check | n/a |

## Also affects

- `scripts/kit/floor-tests.mjs` (option on `liveTitles`), `scripts/kit/gates.mjs`, `package.json`, the comment in `ci.yml`.
- ADR 0128 (accepted risk), the skills `spec` and `opleveren`, `docs/dod.md`, `docs/framework.md` ("Enforced by" of §8), `docs/how-it-works.md`,
  `docs/operations/agent-walkthrough.md`, ticket 67, the changelog fragment, and the `Factory-growth:` line of the PR.

## Out of scope

- Whether a spec that is named instead of a brief fits the work: the reviewer's work.
- Whether the test really proves the line, and a test that skips itself in its body (`test.skip()`, `ctx.skip()`) or through an option
  (`{ skip: true }`): the reviewer's work. So is a suite switched off in a rare form that `liveTitles` does not read: a tagged template
  (`` describe.skip.each`…` ``), parentheses around the callee or `describe['skip']`. A tagged-template test does not count as a title.
- Any plain SQL string can prove a line, also one that is test data.
- A title that a later PR renames or removes: the line `test titles lost` of the review package (signals/AC-14) names it.
- The starter: it ships none of these gates, so there the reviewer alone checks the lines.

## Test plan

`pnpm test:unit test/rails/brief-gate.test.ts test/rails/floor-list.test.ts test/rails/floor-gate.test.ts`. CLI tests set or strip `PR_BODY`
themselves, because CI sets it for the unit tests too. By hand on a sample brief: once with a missing test (exit 1), once complete (exit 0).

## Open questions

n/a: none.
