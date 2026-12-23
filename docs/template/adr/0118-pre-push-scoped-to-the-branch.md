# 0118 — Pre-push runs the fast gates scoped to the branch; CI runs them whole

Status: accepted

Revised: 2026-12-23: points 1 and 4: the pre-push also runs the by-path tests that a count showed to turn CI red (owner decision, ticket 76, spec push-gate-by-path)

Changes [0058](0058-beperkte-fixroute-en-volledige-featurestraat.md) point 6 ("full pre-push") and the pre-push part of
[0057](0057-risicogestuurde-werkstraat.md). Threshold: A4 (an existing workflow agreement changes). Trigger: owner
decision (2026-12-16) in the framework refactor (`docs/plans/backlog/framework-refactor-review.md`); the merge by the
owner is the decision.

## Context

The pre-push hook ran the whole `gate:fast` on every push: about seven minutes, most of it Prettier, ESLint and every
unit test over the whole repo, even for a change to one doc. CI runs the same `gate:fast` again on the pushed head. The
local run duplicated CI and slowed every round of the workflow.

## Decision

1. **Pre-push runs `gate:push`.** The same fast gates from the registry, with Prettier and ESLint only on the files
   the branch changed against its base, and Vitest only on the tests a change reaches through imports
   (`vitest related`), plus the by-path tests of point 4. The other fast gates run whole.
2. **Fallback to the whole `gate:fast`** when a change steers every check (configuration, lint rules, the test setup,
   `.claude/`, the workflows, the gate scripts), when more than 500 files changed, or when no base is readable.
3. **CI is the boundary.** CI runs the whole `gate:fast` on every PR; a green pre-push is fast feedback, not evidence.
   Evidence stays the CI result on the head SHA (`pnpm pr:verify`).
4. **By-path tests only for a counted cause.** A test that reads a file by path is invisible to the import graph. Three
   kinds run anyway when a file they guard changes: the class of a new file in the starter, the fixtures of the English
   conversion, and the example of a kit component. Of the 12 red CI rounds in 50 PRs these caused 11. Another by-path
   test comes in only with such a count. A fixture that cannot be read gives the whole `gate:fast`, never a silent pass.
5. **Known limit, accepted.** Every other test that reads a file by path, a type-aware lint error in an unchanged
   importer, and everything that needs a browser or a database are caught only in CI. Docs stay out of the fallback list,
   so a docs change keeps a fast push; skills, agents and settings under `.claude/` fall back to the whole `gate:fast`.

## Alternatives

- Keep the whole `gate:fast` in pre-push: safe, but seven minutes per push, twice per round with CI.
- Switch pre-push off for the refactor: equal to `--no-verify`, which stays forbidden.
- Put docs in the fallback list too: closes the gap, but almost every factory PR is slow again.
- Run all by-path tests on every push: the conversion tests alone take over a minute, for changes they do not guard.
- A second command beside `gate:push`: one more step to remember, and the hook would not run it.

## Consequences

A push takes about a minute for most changes. The by-path tests add 2 to 8 seconds to the tests and at most about 2 seconds
to the push for one guarded file, because the checks beside them take longer; a sweep over many conversion files can take over a minute more.
A red that only the other by-path tests or cross-file lint find shows up in CI
instead of before the push; the CI loop of `opleveren` handles it. Apps built from the template get the same
pre-push.
