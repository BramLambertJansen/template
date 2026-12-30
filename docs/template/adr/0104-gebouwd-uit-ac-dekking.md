# 0104 — `gebouwd` follows from the AC coverage on `main`, not from a status line

Status: accepted

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-23: only a test file from the `Test:` field of an AC counts (point 1, lesson #1247); a PR that builds a spec does not leave it proposed (point 3, lesson #1138)
Revised: 2026-12-28: by [0134](0134-issues-instead-of-the-roadmap.md): `check-roadmap` and its rule on a spec that is fully built go; the PR closes the issue
Revised: 2026-12-30: by [0116](0116-english-as-repository-language.md), phase 9: a status line `built` no longer reads as `approved`; it is a word outside the list, so `check-docs` is red and the role gate refuses to write it (owner, spec `english-conversion-contract`, D10)

Changes [0054](0054-gebouwd-in-de-bouw-pr.md) points 1, 3 and 5, [0080](0080-specarchief-en-bouwvorm.md) points 4, 5 and 6,
[0062](0062-spec-en-bouw-in-een-pr.md) point 4, [0095](0095-gebouwd-zonder-pr-nummer.md) points 1, 2, 3, 4, 5 and 7,
[0046](0046-werkstraat-en-beslisroute.md) points 5, 6 and 10 and [0089](0089-templateregime.md) point 8; the
rule text of R-WORK-07, R-WORK-08 and R-DOC-10 follows in the build PR (R-DOC-10). Threshold: A3 (the trigger of rules 6, 7 and
14 of `check-docs` and of the roadmap id rule changes, the report `vergeten-gebouwd` is dropped) and A4. Adoption plan wave 4a
(§6); proposal of the architect, the merge by the owner is the decision.

## Context

Since 0095 the main session or the architect sets `status: gebouwd` in an ordinary commit of the build PR. What remains: the
developer may not write that line (R-WORK-08), so every build asks for an action by another role; if the build PR forgets
it, a separate correction follows (#761, #788); a follow-up AC gets the marker
`(nog niet gebouwd)` added and removed again; and the report `vergeten-gebouwd` exists only because this gets forgotten (#756).

The line repeats a fact that is already fixed: rule 6 of `check-docs` requires per AC of a built spec a test file with the
full AC id, and a test only gets onto `main` via a merge with green required checks (0054 point 3). 0054 and 0095 rejected
"deriving from git": network or a git walk for every reader, a squash merge without a head in git, checks that only fire on `main`,
and "code touched" is not "done" in a partial build. Those objections apply to a derivation from the history. This decision reads
the tree and uses git only for the comparison with the merge base that `check-roadmap` and `vergeten-gebouwd` already make.

## Decision

1. **The merge fact is the test on `main`.** An AC is built if a test file in the tree that its `Test:` field points to names
   its full id (`<namespace>/AC-n` or `<specnaam>/AC-n`) as a whole word: the check of rule 6. An AC without any such path, marked or not, is
   built if any test file names the id. A `goedgekeurde` spec is built if
   every living own AC is built, and partly built (`n/m`) if a part is; a withdrawn AC (0095 point 6) does not count,
   and a spec on `voorstel` or `vervallen` is never built. Reading needs only the tree, also in a shallow clone.
2. **The status line carries only owner statuses** (`voorstel`, `goedgekeurd`, `vervallen`). Nobody writes
   `gebouwd` any more; `check-docs` refuses a `status: gebouwd` that was not on the merge base, and so does the role gate. `feiten specs` shows
   the derived state.
3. **The checks fire in the PR that changes the state**, on the worktree against the merge base (local git):
   - rule 6 becomes a ratchet: an AC that was built on the merge base and no longer is, is a violation (key
     `docs:ac:<spec>:<AC-n>`), unless it is withdrawn in the same PR;
   - rule 14 (dead path) checks every spec with at least one built AC; the list item of a non-built AC is exempt;
   - rule 7 (`:vorm`) checks a spec as long as it is not fully built. For rules 7 and 14 an AC counts when any test file names it, so
     point 1 changes no baseline key in an app;
   - `check-roadmap`: if a spec becomes fully built in this PR and names a roadmap id, `docs/roadmap.md` changes along;
   - a spec that is still `voorstel` while this PR builds one of its ACs is a violation, unless it was `goedgekeurd` on the merge base
     or is a template spec in an app, which may not change it.
   Without a merge base with `origin/main` the check reports that, as rule 18 does now.
4. **The marker `(nog niet gebouwd)` after an AC id is dropped.** A new AC without a test is not built by itself; a new
   AC in a built spec stays a change of content, so a decision (0080 point 4). `check-docs` refuses the marker on a
   new AC; after a target path in the rulebook (R-DOC-10) it stays.
5. **Existing lines** `status: gebouwd`, with or without `# #<n>`, are read by every check as `goedgekeurd`. The build PR converts them in the
   template in one mechanical commit; an app converts them when it wants, and a template update turns nothing red.
6. **`vergeten-gebouwd` is dropped** with rule 18 and `gebouwd-zonder-nummer/AC-15`: there is nothing left to forget.
7. **Transition.** Until the build PR is merged, 0095 and R-WORK-08 apply as they stand.

## Alternatives

- **Trailer `Bouwt: <spec>` in a commit of the build PR.** `pnpm pr:merge` squashes, the owner merges with a merge commit:
  whether the trailer lands on `main` depends on the merge form. A shallow clone (sandbox, CI jobs with `fetch-depth: 1`) does not see
  the history. And the trailer is also a manual claim per spec, which says nothing about a partial build.
- **Naming the spec in the PR description:** readable only via `gh`, so not offline.
- **Keeping the status line as a cache that a check holds against the derivation:** the builder still writes it and the role
  boundary stays; only `vergeten-gebouwd` becomes hard.
- **Status quo (0095):** an action per spec by the main session or architect, and a separate PR if it is forgotten.

## Consequences

- No status line, no marker and no status PR any more: the developer completes an AC with its test, the merge decides. Measure
  as in 0046 point 36.
- Checks do not decrease (R-PRIN-10): the AC coverage stays, now as a ratchet against loss; rule 14 also checks partly built
  specs; `check-docs` refuses more (a new `gebouwd` line, a new marker). What falls away: the explicit claim "done"
  by a role, and the report that existed only for that.
- Accepted risk: a spec of which one AC gets no test does not turn red but stays visibly partly built (`feiten`,
  AC table of the reviewer). A test that names an AC id without testing the behaviour counts, as now (0095, Consequences);
  so does a comment or sample string with the id in the AC's own test file.
- Moving an AC id to another test file needs an edit of `Test:` in the spec. In the template a spec is an owner path, so the owner lands
  such a PR, also when it only moves a test. An app cannot move a test that a template spec names.
- Accepted risk: on a partly built spec rule 14 can report a path outside an AC item that is still to come; `(nieuw)` after it.
- Apps: after the template update their `gebouwd` stays valid as `goedgekeurd`; the decision PR (R-WORK-05) does not change.
- **The build PR contains:** one shared derivation (for `check-docs`, `check-roadmap`, `feiten` and the role gate); per point a test
  with a fixture that must turn red (AC loses its test; new `status: gebouwd`; new marker; spec becomes fully
  built with a roadmap id without a roadmap change; dead path outside an AC item of a partly built spec) and one that stays
  green (withdrawn AC without a test; dead path in a non-built AC item; old `gebouwd # #<n>`); no merge base gives a
  report; `vergeten-gebouwd.mjs` and its test gone; the conversion; R-WORK-07, R-WORK-08, R-DOC-10 and the skills and docs that
  prescribe `status: gebouwd`; new ACs in spec `gebouwd-zonder-nummer` (one living spec per mechanism).
- **Done when:** no spec in `docs/template/specs/` carries `status: gebouwd` or the marker, `feiten specs` shows the
  derived state, and the named fixtures are green in `pnpm test`.
