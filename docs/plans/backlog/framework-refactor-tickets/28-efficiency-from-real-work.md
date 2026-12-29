# 28: Efficiency from real work

**What to build:** at the end of the refactor, the few changes that make the most expensive or slowest work cheaper, chosen from what real PRs showed and at the
same or a better quality.

**Blocked by:** the translation of the names in `scripts/kit/leespad.mjs` (ticket 25)

**Lands:** per change; a skill, agent or rule: the owner

**Status:** chosen on 29 December 2026, one change left to build

**Source:** D52 (owner, 23 December 2026), D51, P7. It replaces measurement round 1, which this ticket was

- [x] Group the `## Retro` numbers and answers of the PRs merged since F1. Read: 227 retros of the 245 merged PRs from #1668 to #1951. Few hold costs, because project hooks do not
      run in a project thread, so this counts what came back, not dollars. Came back at least twice: the wait for the full suite before a push (#1734, #1736, #1934), a name in Dutch that
      only CI turned red (#1896, #1907, #1940), a route chosen too low before the script was asked (#1928, #1947), and many agents for a few words (#1922, #1939)
- [x] The landing, retro and lesson steps next to the numbers of ticket 64: not possible to compare. The retros since F1 hold no cost per step
- [ ] Per pick the lowest form that holds. One pick: `pnpm leespad` reads the files of the base in one git call instead of about 1,100. In a cloud session each git call takes some
      40 ms: 52 seconds for one run and 130 for the test on the real repository. Waits for the translation of the names in the same script. Not picked:
  - a smaller check before the push for changes in `.claude/`: the full run found real faults there (#1734, #1837, #1847)
  - fewer agents on small ultra work: `words only` (#1899) already took the tester out, and the two readers stayed on purpose
  - the name check red before the push: most of the code is English after ticket 25, so look again when it comes back
  - the route before the plan card: the skill `intake` already asks for it
- [x] Shortening logs: nothing to build. `gate:fast` and `gate:push` already print only what is red, with the failing tests first, and no retro names a log as a cost
- [x] Try Fast Anything: not done (owner, 29 December 2026). The cause of the slow checks was found with the timings of Vitest and git itself
- [x] No change trades away a test, a review or a protection
- [x] What lapsed with D52 stays lapsed: no retro gives a reason to bring one back
- [x] What waited for "after measurement round 1": both stay as they are (ADR 0128 points 5 and 6). The reviewer reads every brief: in 27 full PRs that review found a blocking fault
      before the build. The owner lands full work with new behavior (owner, 29 December 2026); full PRs waited a median of 33 minutes after green
- [x] Whether the brief is thick enough: yes. Its review finds the faults before the build, and no retro asks for a spec on full
- [x] How long measured data is kept: no new rule. The metrics stay on the machine that made them, the numbers of a PR stand in its retro, and the page with the benchmark is cut
      by ticket 71, so nothing in the repository grows per PR. Tokens per role: what `retro.mjs` prints

**History.** The small lite run before F1 (D47, 23 December 2026, #1668) stands in `docs/operations/token-baseline.md`, "lite between the levers and F1".
The rest of the round was never run: six runs, the side-by-side reviews and the developer comparison lapsed with D52.
