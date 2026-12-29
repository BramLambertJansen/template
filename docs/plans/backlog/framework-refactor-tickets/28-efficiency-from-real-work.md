# 28: Efficiency from real work

**What to build:** at the end of the refactor, the few changes that make the most expensive or slowest work cheaper, chosen from what real PRs showed and at the
same or a better quality.

**Blocked by:** the translation of the names in `scripts/kit/leespad.mjs` (ticket 25)

**Lands:** per change; a skill, agent or rule: the owner

**Status:** chosen on 29 December 2026, one change left to build

**Source:** D52 (owner, 23 December 2026), D51, P7. It replaces measurement round 1, which this ticket was

- [x] Group the `## Retro` numbers and answers of the PRs merged since F1. Read: 227 retros of the 245 merged PRs from #1668 to #1951. Few hold costs, because project hooks do not
      run in a project thread, so this counts what came back, not dollars. Came back at least twice: a long full run before a push (#1736, #1934), `check:language` red only in CI
      (#1896, #1907, #1940), a route that was first too low (#1928, #1947), many agents for a small text or number change (#1922, #1939), and `pnpm leespad` that is slow or does
      not finish (#1695, #1762)
- [x] The landing, retro and lesson steps next to the numbers of ticket 64. Counted on 29 December 2026 for #1947, #1949 and #1950, all landed by the owner: about $0.30 to $0.40 each
      from green to the end (4 to 6 calls); prompts were not counted, and the retro step is left out, as in ticket 64. Before F1 landing and wrap-up together took $0.75 to $3.01. Read with care: one project thread did all three next to other work, with a
      context of 200K to 370K, so the split is an estimate, and none of them filed a lesson
- [ ] Per pick the lowest form that holds. One pick: `pnpm leespad` reads the files of the base in one git call instead of one per file. Measured on 29 December 2026 in a cloud
      session, where a git call takes some 40 ms: over 1,100 calls and 52 seconds for one run, 130 seconds for its test on the real repository. Waits for the translation of the names in the
      same script. Not picked:
  - a smaller check before the push for changes in `.claude/`: the full run found real faults there (#1734, #1837, #1847)
  - fewer agents on small ultra work: `words only` (#1899) covers part of it, #1922 added an instruction and fell outside it, and the two readers stayed on purpose
  - `check:language` red before the push: the code is nearly all English after ticket 25, so look again when it comes back
  - the route before the plan card: the skill `intake` already asks for it
- [x] Shortening logs: nothing to build now. `gate:fast` and `gate:push` print the output of what is red, with the failing tests first, and no retro names the length of a log as what a job cost
- [x] Try Fast Anything: not done (owner, 29 December 2026). The cause of the slow checks was found with the timings of Vitest and git itself
- [ ] No change trades away a test, a review or a protection. No fixed task is run to prove a gain; the retros of the next real PRs show it, and what does not
      help is reverted
- [x] What lapsed with D52 stays lapsed: no retro gives a reason to bring one back
- [x] What waited for "after measurement round 1" went to the owner on 29 December 2026, and both stay as they are (ADR 0128 points 5 and 6). The reviewer reads every brief: in 27 full PRs
      that review found a blocking fault before the build. The owner lands full work with new behavior. The full PRs from #1692 on waited a median of 33 minutes from green to
      the merge, whoever landed them
- [x] Look in the retros whether the brief is thick enough. No comparison with before F1: those PRs have no fixed line for it. In the 27 PRs above, chosen because their brief had a blocking fault, the reviews found 81 blocking points on the brief
      and 27 on the code, so those faults came out before the build. No reason to make the brief thicker or thinner now
- [x] How long measured data is kept: no new rule (choice of the main session). The metrics stay on the machine that made them, the numbers of a PR stand in its retro, and ticket 71 cuts the page
      with the benchmark, so nothing in the repository grows per PR. Tokens per role: what `retro.mjs` prints

**History.** The small lite run before F1 (D47, 23 December 2026, #1668) stands in `docs/operations/token-baseline.md`, "lite between the levers and F1".
The rest of the round was never run: six runs, the side-by-side reviews and the developer comparison lapsed with D52.
