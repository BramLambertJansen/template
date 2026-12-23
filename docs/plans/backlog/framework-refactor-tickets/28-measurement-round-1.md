# 28: Measurement set round 1 and developer comparison

**What to build:** the three measurement tasks run again after stages B to D and are compared, each with its own starting
measurement, against §5; the developer comparison runs in or right after this round.

**Blocked by:** 11, 14 (part C: spike adopted or rejected), 38, 39 and 46; the already built 13, 19 to 24, 26 and 27. No
longer blockers (22 December 2026): 09, 16, 17 and 18, because they hardly touch a run that stops at a green draft PR.
Ticket 25 is paused until stage H. Of 38 only the merge of the string form counts as a blocker (23 December 2026)

**Lands:** the main session (results); the owner decides after round two at the latest (D21)

**Status:** ready-for-human (the owner starts the runs)

**Source:** stage E, D21, D10 trial, P7, P16

- [ ] The first run counts its permission prompts from its events: 0 closes ticket 38, if the run
      set and cancelled a check-in. A prompt about an own check-in means the
      release of ADR 0125 does not work yet
- [ ] The consultant stays on Opus in this round (P16)
- [ ] A task whose two runs average 55 to 65 % of the starting value gets a third run (plan §5). Before the first run this rule
      also goes, with its date, into the pass rules of `docs/operations/token-baseline.md` (owner path)
- [ ] Per task: target met or not, with the numbers; next to the raw total a weighted total per model (cache write 1.25, cache
      read 0.1, output 5, as in the effort trial) and the cost at list price (`total_cost_usd`): on Opus the main session paid
      2 for a write and 0.05 for a read (ticket 14, part C). The raw total stays the pass rule.
      The starting runs have no cost, so it is compared only within the round. Where a session does not give the number, compute it
      from the `usage` in its transcripts (5-minute and 1-hour cache writes apart) and the list prices; that matched all four spike runs
- [ ] Per lever its own indicator: `Min ctx`, calls of the main session, average context. A difference under about 20 % on lite is
      noise (the two starting runs differ 19 %)
- [ ] Friction numbers leave out the phase before the branch exists, while tokens cover the whole session; say so in the report
- [ ] Developer comparison, first as a replay of the build step only (about 1M to 2M tokens per run, as in ticket 14). Full
      runs (six to ten, about 270M to 450M) only when the replay shows a gain and the owner agrees (22 December 2026). The replay counts the build calls at the
      consultant's real average context and also tries the reverse: a CI fix in a helper
- [ ] Fold the developer only when tokens per accepted task drop by at least 20 % and first-time-green,
      `reviewer` findings and correction rounds are no worse (margin one per task); then the owner decides separately
- [ ] The round's retro becomes the first skill and agent changes (P7)
