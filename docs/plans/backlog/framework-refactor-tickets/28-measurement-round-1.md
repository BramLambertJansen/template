# 28: Measurement set round 1 and developer comparison

**What to build:** the three measurement tasks run again, once, after stages B to D and F1 and before stage G (D47), and are compared, each with its own starting
measurement, against §5; the developer comparison runs in or right after this round.

**Blocked by:** 65 to 70 (F1, D47), and the three review lines of 29. Already built or settled: 11, 13, 14 (part C rejected), 19 to 24, 26, 27, 38, 39 and 46. No
blockers themselves (22 December 2026): 09, 16 and 18, because they hardly touch a run that stops at a green draft PR; 16 and 17 count only through 69.
Ticket 25 is paused until stage H

**Lands:** the main session (results); the owner decides after round two at the latest (D21)

**Status:** waits for F1; the preparation is done (#1661, #1663, #1665). Then ready-for-human (the owner starts the runs)

**Source:** stage E, D21, D10 trial, P7, P16, D47

**Before F1: one small lite run** (D47), an estimated $4 to $6. It is a first impression, not part of round 1: it decides no target and does not
count as one of the two lite runs.

- [x] The lite brief as it stands today, on the light route of today, before ticket 65 lands. Tokens, cost, calls, CI rounds and prompts are recorded in
      `docs/operations/token-baseline.md` as "between the levers and F1" (n=1)
- [ ] It counts its permission prompts from its events: 0 closes ticket 38, if the run
      set and cancelled a check-in. A prompt about an own check-in means the
      release of ADR 0125 does not work yet; any prompt is fixed before round 1. Result: 0 prompts, but no check-in was set, so
      this box and ticket 38 stay open for the first run of round 1

**Round 1:**

- [ ] Before it starts: the trial of the side-by-side review on the starting runs (D51), with the script that prepares A and B. The owner sees its result and its price
- [ ] Six runs from one commit, one lite run first: any permission prompt fails the target for that run, so fix it before starting the rest.
      Started with `create_session` under the conditions of the starting runs (`token-baseline.md`, "Starting a run"); no migration lands on `main` during the ultra
      runs, because they fetch the generated schema through CI
- [ ] F1 and the levers of stages B to D are measured together. The report says so, and sets the lite result next to the small run above
- [ ] The consultant stays on Opus in this round (P16)
- [ ] A task whose two runs average 55 to 65 % of the starting value gets a third run (plan §5). The rule
      is in the pass rules of `docs/operations/token-baseline.md` since 23 December 2026 (#1665)
- [ ] Quality first (D51): the side-by-side review of every run, as `token-baseline.md` describes. A run that is worse fails its task, whatever it saved. The tokens and
      dollars of these reviews are reported apart from the runs
- [ ] Per task: target met or not, with the numbers; next to the raw total a weighted total per model (cache write 1.25, cache
      read 0.1, output 5, as in the effort trial) and the cost at list price (`total_cost_usd`): on Opus the main session paid
      2 for a write and 0.05 for a read (ticket 14, part C). The raw total stays the pass rule.
      The starting runs have no cost, so it is compared only within the round. Where a session does not give the number, take
      the cost of `pnpm meting:tokens`, which computes it from the `usage` in the transcripts and the list prices
- [ ] Per lever its own indicator: `Min ctx`, calls of the main session, average context. A difference under about 20 % on lite is
      noise (the two starting runs differ 19 %)
- [ ] Friction numbers leave out the phase before the branch exists, while tokens cover the whole session; say so in the report
- [ ] Developer comparison, first as a replay of the build step only (about 1M to 2M tokens per run, as in ticket 14). Full
      runs (six to ten, about 270M to 450M) only when the replay shows a gain and the owner agrees (22 December 2026). The replay counts the build calls at the
      consultant's real average context and also tries the reverse: a CI fix in a helper
- [ ] Fold the developer only when tokens per accepted task drop by at least 20 % and first-time-green,
      `reviewer` findings and correction rounds are no worse (margin one per task); then the owner decides separately
- [ ] Next to the round: landing, retro and lessons of two or three real PRs on the new routes, counted as in ticket 64 and set next to its numbers. No pass rule; a
      clear rise goes to the owner
- [ ] The comparison is about the full route only: on lite the consultant already builds (D16, ticket 65)
- [ ] The round's retro becomes the first skill and agent changes (P7)
- [ ] The refactor goes on after this round, also when every target is met (D47): the tickets of F3, then stage G
