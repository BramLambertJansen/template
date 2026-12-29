# 71: Clean up the measurements

**What to build:** `docs/operations/token-baseline.md` holds only what someone still needs after the refactor: the last benchmark, the
way to repeat it, and why we chose what we chose.

**Blocked by:** None. The count of ticket 28 is done

**Lands:** the owner (`docs/operations/token-baseline.md`)

**Status:** done. `docs/operations/token-baseline.md` names the last commit with the separate runs, `fcf6678ae`

**Source:** D49 (owner, 23 December 2026)

Stays:

- [x] The last benchmark per kind of task (lite, full and ultra): price in dollars with the price date, tokens, calls of the
      main session, quality (CI rounds until green, blocking review findings, the side-by-side review of D51), commit, models and the number of runs. It is the mean of the
      starting runs, and for lite also the run of 23 December 2026; not a rejected trial. The canary has no benchmark any more (D52).
- [x] The three fixed briefs with the notes of ticket 70, and how to run them, so a later change or a new model can be compared with the benchmark
- [x] The side-by-side review (D51), and the green commit and PR of the benchmark run per task: drafts never land, so the history of `main`
      does not hold their code
- [x] The measuring scripts and their tests
- [x] Each conclusion that explains a choice, in one or two sentences with the decision (its ADR or spec, else this page). Example:
      earlier compaction used fewer tokens but made a full task more expensive, so it was rejected (#1656)

Goes:

- [x] The separate runs, interim results and trials, with the pass rules of the rounds. The starting values themselves stay as the benchmark (D52). The page names the last
      commit that still holds them
- [x] First, each defect on the page that is still open becomes an issue. None needed one: 1 to 7 and 9 to 12 are repaired or settled, 8 is a limit that the page names, and the last
      proof of 13 stands in ticket 38

Check:

- [x] Every reference to the page (`git grep -n token-baseline`) still points at something that exists: also the section, defect or pass rule
      it names (ADR 0121, ADR 0125, `docs/how-it-works.md`, some specs), or the reference moves to the named commit
- [x] The PR lists each removed section with where its conclusion went, or why it has none
- [x] An app gets nothing of this: the page, the briefs and the measuring scripts stay out of what ships (`../app-updates.md` lists `scripts/`
      as copied; check it on an assembled starter). Checked on 29 December 2026 on a trial assembly: only the release notes name the page
