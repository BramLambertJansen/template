# Review checklists per risk class

The reviewer walks only the lists of the classes in the diff. Each line slipped through before; numbers are lessons.

## Way of working

- Do one full review with all classes of the diff; then only `git diff <vorige-sha>..HEAD` on the fixes (0105). The main session passes the previous `## Bevindingen`; the delta checks each finding and the lists of classes the fixes open.
- If a fix touches a new file, a gate path or a rail (`rails/**`, `scripts/kit/**`, `test/rails/**`), a full review of that part again, also when the previous sha is no ancestor of HEAD (rebase, amend). Read the callers of a changed export.
- Answer every non-zero line of `## Signals` (spec `signals`; `unreadable` and `unknown (…)` count) with `Omzeiling: geen` or `signal file:line`. A real circumvention is blocking until the owner's approving review on the head, then `pnpm pr:merge`. `unknown (no measurement data)` gets `<label>: not measured`, never `Omzeiling: geen` (ADR 0123). `test titles lost`: `geen` only for a same-meaning rename, a change by spec or an approved removal. The signals do not replace the review (R-ROLE-05).
- Blocking: a route too low (R-WORK-02), on lite a changed test or spec without its reason.
- A path of R-WORK-05 in an app: spec first in a decision PR; a status transition next to it is a finding (ADR 0089 point 8).

## Role gate and hooks

- Read gh with `ghCommandWords`, not by the position of group and action (#399).
- Options per program: abbreviations, `--optie=waarde` and write options such as `git diff --output`, `sort -o`, `find -delete` (#395, #409).
- Every write form of every admitted program counts as a write target; the attack tests stay green unchanged.
- A refusal must stop a real attack and have a false-positive test.
- Workings, gaps: `feiten.mjs hoofdstuk 13`.

## Tests

- A negative table runs via `expectNegativeTable` (`rails/negatieve-tabel`, #401); a loop (`for … of`, `forEach`), an expectation column (`toBe(want)`), `null`, `[]`, `!x` or `assert` falls outside it: test it yourself on a true base, and run it against the old code.
- Two code paths in one AC or brief line: a test per path (#1553); a testable edge case too (#1149).
- Tests clean up their tmp directories (#396); no absolute ms, but a ratio or a wide margin.
- A test on code reads the AST (`test/rails/kooi-voorwaarde.test.ts`), no regex over the source (R-CODE-01, #835).

## Text checks

- An absence test runs via `expectAbsent` (`rails/afwezigheid`, #402); check that `recognizes` names every form and language variant from the source, also the Dutch word ("mandaat").
- Every dropped norm keeps an R-id or a reason; `check-docs` refuses norm words under "How (not a norm)" (rule 12, #393).

## Scale and scripts

- No `[...lijst, x]` in a loop and no `Math.max(...lijst)` over unbounded input (#412).
- An empty option value to an external CLI switches off its filter: refuse it (`--branch=`).
- Storage holds only counts and keys, never prompts, command arguments or file contents.

## API and data

- If a route returns a value that it accepts as input (cursor), the output must pass its own input schema (#411).
- For RLS, secdef, CSRF and error output: skill `security-review`.

## App logic

- Transaction boundary: one `withUser` transaction per request (R-DB-03); a side effect outside the database (mail, token storage, revoking sessions) follows after the commit via `ctx.afterCommit` (`docs/gouden-pad.md`) and an error in it leaves a recoverable state.
- Uniqueness, money or status transition: race test: of two concurrent requests exactly one succeeds, the audit writes one row (R-TEST-03).
- Cache: a mutation invalidates its own resource and what brief or spec names under "Also affects" (R-WEB-02); logout and a 401 clear it before navigation.
- Ownership in every changed handler: the actor from `ctx.actor`, not from the input; access to a resource from the input goes through RLS (R-DB-04).

## Docs and instructions

- Behavior, API or conventions changed: doc in the PR (R-WORK-15).
- A converted test names reason and rule in the PR; deleting or skipping needs owner approval.
- If a definition `- **R-…**` changes or disappears: is the norm not hollowed out, is a moved norm in substance at the new R-id, is the drop reason acceptable (`docs/normen-vervallen.md`, ADR 0067)? Is a norm without an R-id missing? No check catches that.
- Agents read `Wijzigt`/`Changes`, `Herziet`/`Revises`, `Vervangt`/`Supersedes` (ADR header) and `Besloten, nog niet gebouwd`/`Decided, not yet built` (path rule) in both forms.
