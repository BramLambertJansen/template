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
interpolation. The body is text by whoever writes the PR: the gate reads it, prints it on one prefixed line and runs nothing from it.

## Copy the shape of

- `scripts/kit/budget.mjs`: reads the PR body without HTML comments; and `scripts/kit/floor-gate.mjs` with
  `test/rails/floor-gate.test.ts`: pure functions, one `check:<name>: ` prefix, tests through a dynamic import.
- `scripts/kit/floor-tests.mjs`: `liveTitles` reads titles through the TypeScript AST; the gate reuses it and parses no TypeScript itself.

## Reuse and UX

n/a: no UI. Output, each line with the prefix `check:brief: `:

- `no PR body, nothing to check` / `no brief under ## Spec, nothing to check` / `<n> done criteria, each with its test`
- `the brief has no "Done when:" list`
- `"<line>": write it as "- <criterion> — `<test file>`"`
- `"<criterion>": <file> is not a test file` / `"<criterion>": <file> does not exist`
- `"<criterion>": no live test in <file> has this title`
- `"<criterion>": listed twice for <file>`

## Acceptance criteria

- **brief-gate/AC-1**: `briefCriteria(body)` in `scripts/kit/brief-gate.mjs` finds the brief: HTML comments (an unclosed one up to the
  end) do not count, `\r\n` reads as `\n`, and only the section under the heading `## Spec` up to the next `#` or `##` heading counts. It
  returns `null` when that section has no line that starts with `Goal:` or `Done when:` (also bold: `**Goal:**`), or when the body is `null`
  or empty. Otherwise it returns the raw criteria: every list item (`- ` or `* `) after the `Done when:` line, where an indented
  following line belongs to the item and blank lines are skipped, up to the first other line. A brief without that line or without items
  gives an empty list.
  Test: `test/rails/brief-gate.test.ts` (new)
- **brief-gate/AC-2**: `briefGate({ body, read })` returns `{ errors, criteria }`, `criteria` being the number of items (`null` without a
  brief). An item is valid only as `<criterion> — ` followed by exactly one path in backticks and optionally `(new)` and a full stop; `-`,
  `--` and `–` count as the dash too. An item in another form and an empty list are each an error from "Reuse and UX".
  Test: `test/rails/brief-gate.test.ts` (new)
- **brief-gate/AC-3**: The path must be relative, without a `..` segment, and a test path (`TESTBESTAND` in
  `rails/hooks/lib/ac-dekking.mjs`) that ends in `.ts`, `.tsx` or `.sql`; otherwise the error is "is not a test file" and `read` is not
  called. When `read(file)` gives `null`, the error is "does not exist".
  Test: `test/rails/brief-gate.test.ts` (new)
- **brief-gate/AC-4**: In a `.ts` or `.tsx` file a criterion is proven by a live test title that equals it, or that ends in `: ` plus it.
  Both sides are compared without backticks and `*`, in lower case, with every run of white space as one space and without a full stop at
  the end. A title of a `describe` or `suite` does not count, nor does a test that is switched off (`skip`, `todo`, `fixme`, `fails`, or
  inside such a suite), nor a title in a comment. `liveTitles` gets an option for tests only; without it nothing changes for the floor list.
  Test: `test/rails/brief-gate.test.ts` (new)
- **brief-gate/AC-5**: In a `.sql` file the same comparison runs over the string literals in single quotes (`''` reads as `'`); text in
  `--` and `/* */` comments does not count.
  Test: `test/rails/brief-gate.test.ts` (new)
- **brief-gate/AC-6**: Two items with the same criterion (compared as in AC-4) and the same file are one error, so two code paths cannot
  lean on one test.
  Test: `test/rails/brief-gate.test.ts` (new)
- **brief-gate/AC-7**: `pnpm check:brief` runs the gate on the working tree with the body from `PR_BODY`; `pnpm check:brief <body-file>`
  reads that file instead, so a session finds the error before it opens the PR. It exits 1 on any error and on a body file that cannot
  be read, and 0 otherwise, always with one of the lines above. It is a fast gate in `scripts/kit/gates.mjs`, so CI runs it where
  `PR_BODY` is set (`.github/workflows/ci.yml`).
  Test: `test/rails/brief-gate.test.ts` (new)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The body changes after CI ran | a rerun replays the old event; only a new push brings the new body in (as with floor-gate) | n/a |
| Pre-push, a push to `main` | no `PR_BODY`: nothing to check, exit 0 | n/a |
| A title built from a template with `${…}` | does not count: give the test a fixed title | n/a |
| A brief stands in a code fence | read the same; the closing fence ends the list | n/a |

## Also affects

- `scripts/kit/floor-tests.mjs` (option on `liveTitles`), `scripts/kit/gates.mjs`, `package.json`, the comment in `ci.yml`.
- ADR 0128 (accepted risk), the skills `spec` and `opleveren`, `docs/dod.md`, `docs/operations/agent-doorloop.md`, ticket 67.

## Out of scope

- A full PR without a brief: the body does not say its route yet. Ticket 66 adds that line; until then the reviewer checks it (`docs/dod.md`).
- Whether the test really proves the line: the reviewer's work.
- A title that a later PR renames or removes: the brief is not in the repo, so nothing ties the two after landing. The ban on deleting tests
  and the reviewer remain.

## Test plan

`pnpm test:unit test/rails/brief-gate.test.ts test/rails/floor-list.test.ts`, then `pnpm check:brief` on the body of the PR that adds this.

## Open questions

n/a: none.
