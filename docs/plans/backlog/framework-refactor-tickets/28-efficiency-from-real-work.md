# 28: Efficiency from real work

**What to build:** at the end of the refactor, the few changes that make the most expensive or slowest work cheaper, chosen from what real PRs showed and at the
same or a better quality.

**Blocked by:** 69 (the retros it reads) and stages F and G: the way of working has to be finished first

**Lands:** per change; a skill, agent or rule: the owner

**Status:** waits

**Source:** D52 (owner, 23 December 2026), D51, P7. It replaces measurement round 1, which this ticket was

- [ ] Group the `## Retro` numbers and answers of the PRs merged since F1: which step, role or kind of work cost the most tokens, dollars, CI rounds or waiting, and
      which came back at least twice. The levers of plan §6 are the starting list
- [ ] Put the landing, retro and lesson steps next to the numbers of ticket 64
- [ ] Per pick the lowest form that holds: remove, script, check, skill, agent text. Something seen once is no reason
- [ ] Weigh shortening logs and test output before the agent reads them (owner, 27 December 2026), preferably with a script of our own. The idea comes from
      [Caveman](https://github.com/JuliusBrussee/caveman), which we do not add: no proxy of someone else between the agent and its commands, and its short way of
      talking is left out. What is cut may never hide a failure or its cause, and the full output stays within reach
- [ ] Try [Fast Anything](https://github.com/EL4CTEO/fast-anything) once on the slow checks before a push (owner, 29 December 2026): it looks for the cause of a slow
      command and compares a faster version in a copy. In a throwaway copy without real data, after the skill `dependency-vetting`; a speed-up it finds is
      built and reviewed as our own change. The tool itself does not come into the framework
- [ ] No change trades away a test, a review or a protection. No fixed task is run to prove a gain; the retros of the next real PRs show it, and what does not
      help is reverted
- [ ] What lapsed with D52 comes back only when the retros give a reason, and then as an owner decision: Sonnet for the main session (D10), a smaller helper
      model (ticket 14), folding a role into the main session, Ponytail as a working mode
- [ ] What waited for "after measurement round 1" goes to the owner here: does the reviewer still read every brief, and does the owner still land full work with
      new behavior (ADR 0128 points 5 and 6)
- [ ] Look in the retros whether the brief is thick enough: more review rounds or blocking findings on full than before means too thin (ADR 0128)
- [ ] Decide how long measured data is kept (R-DOC-09) and what is measured on tokens per role

**History.** The small lite run before F1 (D47, 23 December 2026, #1668) stands in `docs/operations/token-baseline.md`, "lite between the levers and F1".
The rest of the round was never run: six runs, the side-by-side reviews and the developer comparison lapsed with D52.
