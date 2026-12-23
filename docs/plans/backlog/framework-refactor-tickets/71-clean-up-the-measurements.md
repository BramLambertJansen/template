# 71: Clean up the measurements

**What to build:** `docs/operations/token-baseline.md` holds only what someone still needs after the refactor: the last benchmark, the
way to repeat it, and why we chose what we chose.

**Blocked by:** 28, a second round if there is one, stage G and the lite and full run after it (D21), and the comparison of D10 if it is
still open. All of these compare with the starting values, so nothing is deleted before the last one is done

**Lands:** the owner (`docs/operations/token-baseline.md`)

**Status:** waits

**Source:** D49 (owner, 23 December 2026)

Stays:

- [ ] The last benchmark per kind of task (lite, full, ultra): price in dollars with the price date, tokens, calls of the main session,
      quality, commit and models. Ultra does not run again after G, so its last number is that of the last round
- [ ] The three fixed briefs and how to run them, so a later change or a new model can be compared with the benchmark
- [ ] The measuring scripts and their tests
- [ ] Each conclusion that explains a choice, in one or two sentences with the decision (its ADR or spec, else this page). Example:
      earlier compaction used fewer tokens but made a full task more expensive, so it was rejected (#1656)

Goes:

- [ ] The separate runs, interim results and trials, with the starting values and the pass rules of the rounds. The page names the last
      commit that still holds them

Check:

- [ ] Every reference to the page (`git grep -n token-baseline`) still points at something that exists
- [ ] The PR lists each removed section with where its conclusion went, or why it has none
- [ ] An app gets nothing of this: the page and the briefs stay out of what ships
