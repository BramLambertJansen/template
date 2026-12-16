# 0118 — Pre-push runs the fast gates scoped to the branch; CI runs them whole

Status: accepted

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
   (`vitest --changed`). The other fast gates run whole.
2. **Fallback to the whole `gate:fast`** when a change steers every check (configuration, lint rules, the test setup,
   `.claude/`, the workflows, the gate scripts), when more than 500 files changed, or when no base is readable.
3. **CI is the boundary.** CI runs the whole `gate:fast` on every PR; a green pre-push is fast feedback, not evidence.
   Evidence stays the CI result on the head SHA (`pnpm pr:verify`).
4. **Known limit, accepted.** A test that reads a doc by path, a deleted or renamed path, and a type-aware lint error
   in an unchanged importer are caught only in CI. Docs stay out of the fallback list, so a docs change keeps a fast
   push; skills, agents and settings under `.claude/` fall back to the whole `gate:fast`.

## Alternatives

- Keep the whole `gate:fast` in pre-push: safe, but seven minutes per push, twice per round with CI.
- Switch pre-push off for the refactor: equal to `--no-verify`, which stays forbidden.
- Put docs in the fallback list too: closes the gap, but almost every factory PR is slow again.

## Consequences

A push takes about a minute for most changes. A red that only by-path tests or cross-file lint find shows up in CI
instead of before the push; the CI loop of `opleveren` handles it. Apps built from the template get the same
pre-push.
