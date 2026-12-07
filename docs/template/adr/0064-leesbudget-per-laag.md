# 0064 — Reading budget per layer and less friction

Status: accepted

Revised: 2026-11-02 (#418): punt 1 en 3 volgen [0065](0065-grenzen-als-meting.md)
Revised: 2026-11-03 (#469): gewijzigd door [0069](0069-agent-merge-niet-kritiek.md) ("zodra de GitHub App er is");
[0070](0070-meting-die-stuurt.md) punt 1
Revised: 2026-11-10 (#668): gewijzigd door [0087](0087-reviewer-zoekt-met-git-grep.md) punt 5 (`git grep` en glob-pathspec voor de reviewer)
Revised: 2026-11-16 (#744): ingekort tot wat nog geldt; de puntnummers zijn ongewijzigd, de oude tekst staat in git
Revised: 2026-11-17 (#772): punt 3, de meting telt geen bevindingen van een externe reviewdienst meer (eigenaarbesluit)
Revised: 2026-11-19: punt 5, gewijzigd door [0099](0099-rolhek-leeslijst-ruimer.md): de leeslijst van de reviewer groeit met een leerpunt en een tabeltest, pipes tussen lezers inbegrepen
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Revises [0063](0063-compacte-kennisbasis-en-lichtere-werkstraat.md) points 3 and 7. Worked out in: specs
[leesbudget](../specs/leesbudget.md) and [rolhek-lezen](../specs/rolhek-lezen.md).

## Context

0063 set limits per file that may only go down; `framework.md` is at its ceiling of 40 KB. Those limits measure what
exists, not what an agent reads: per task an agent reads §8 of the rulebook plus the rules per path. A full ceiling forces
shortening, and when shortening, norms disappeared unnoticed before. Besides that, the workflow costs more than needed:
reviewers may not use `gh issue view` and `git ls-files`, and eight test files pin sentences from docs and instructions
with well over 100 assertions.

## Decision

1. **Hard limits only on `AGENTS.md` and `CLAUDE.md`** (0065 point 1); the rest is metrics, with target values in R-DOC-01
   and 0070. The reading path per scenario (`pnpm leespad`, of the rulebook it counts §8 and its letter subchapters) is metrics.
2. **Reading.** Of the rulebook an agent reads only the chapters the task touches, via
   `node scripts/kit/feiten.mjs hoofdstuk <n>` (with the opening sentence of the book), and a document on request only if the task touches it.
3. **Growing without sprawl.**
   - Grow by adding units (chapter §13 and on or a letter subchapter such as §8a, rule, doc), not by inflating
     them; split only on content (0065 point 3). The anchors §1–§12 stay.
   - One place per norm: one R-id in the rulebook, `.claude/rules/*` verbatim, elsewhere a reference. Lowest layer first
     (type, check, golden path, rules, `AGENTS.md`); what is added to `AGENTS.md` goes out of it on balance.
   - From 85 % of a hard limit `check-docs` warns without a red check; above 100 % it is red.
   - Over the limit: move first; if that does not work without loss, raise it as a gate change with the reason in the PR and
     owner approval. Recalibrating: 0065 point 5.
   - Quality is the counterweight: if CI red or review rounds rise (`pnpm meting --pr-tabel`), we loosen.
4. **Ratchet only on excesses.** Existing excesses are in `.kit/baseline.json` and may only go down.
5. **Role gate: reading gets wider for the reviewer, writing stays strict, the surface stays small.** Only what the Read, Grep and
   Glob tools cannot do is added: `git ls-files`, `gh issue view|list`, `gh run view|list` and `pnpm leespad|meting`, each with
   a fixed list of options and without variables before the command; an unknown option is refused. For every role
   write options are refused (`git diff|log|show --output`, `git grep -O`). This revises the sentence "the role gate is not widened
   further" from 0063 point 7 and the rejected alternative "read commands in Bash", only for this list; pipes and `git grep` are not added.
6. **Text tests.** New tests on docs and instructions test structure (headings, R-ids, links, paths), not whole sentences;
   an existing sentence test is converted when touched, with the reason in the PR (R-TEST-02). Existing byte limits in tests stay.
7. **Scalability is a design requirement.** Every mechanism keeps working as the repo, the history and the number of PRs grow:
   - What an agent must read does not grow with the size of the repo (points 1 and 2).
   - What a check or measurement costs per PR does not grow with the history: measured data gets a retention period and a
     read action reads only what the question needs (a roadmap item, not yet built).
   - Enforcement happens as much as possible in the sandbox, the CI and the ruleset; the role gate is a safety net and gets no new
     exception without a lesson and a table test (point 5).
   - Who merges: 0046 point 31.

## Alternatives

- Raise the total ceiling: does not solve the next full ceiling and does not measure what is read.
- Everything as hard checks per layer and scenario: more restriction without quality rising.
- Split the rulebook into separate files: breaks the 400 references "framework §N" and the R-sync.
- A lighter route for docs: the existing routes (R-WORK-03, -04, -05) already arrange that; no second rule.

## Consequences

- `check-docs` allows chapters §13 and on and letter subchapters; chapters and the total of `framework.md`
  are metrics (0065 point 2). `scripts/kit/leespad.mjs` counts §8 and its subchapters.
- `feiten.mjs` gets `hoofdstuk <n>`; the role gate gets the read list of point 5; the instructions and framework §9 follow.
