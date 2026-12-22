# 28: Measurement set round 1 and developer comparison

**What to build:** the three measurement tasks run again after stages B to D and are compared, each with its own starting
measurement, against §5; the developer comparison runs in or right after this round.

**Blocked by:** 11, 14 (part C: spike adopted or rejected) and 38; the already built 13, 19 to 24, 26 and 27. No
longer blockers (22 December 2026): 09, 16, 17 and 18, because they hardly touch a run that stops at a green draft PR.
Ticket 25 is paused until stage H

**Lands:** the main session (results); the owner decides after round two at the latest (D21)

**Status:** ready-for-human (the owner starts the runs)

**Source:** stage E, D21, D10 trial, P7, P16

- [ ] Before the first run the owner has said yes or no to P16
- [ ] Per task: target met or not, with the numbers; next to the raw total a weighted total per model (cache write 1.25, cache
      read 0.1, output 5, as in the effort trial). The raw total stays the pass rule
- [ ] Per lever its own indicator: `Min ctx`, calls of the main session, average context. A difference under about 20 % on lite is
      noise (the two starting runs differ 19 %)
- [ ] Friction numbers leave out the phase before the branch exists, while tokens cover the whole session; say so in the report
- [ ] Developer comparison, first as a replay of the build step only (about 1M to 2M tokens per run, as in ticket 14). Full
      runs (six to ten, about 270M to 450M) only when the replay shows a gain and the owner agrees (22 December 2026)
- [ ] Fold the developer only when tokens per accepted task drop by at least 20 % and first-time-green,
      `reviewer` findings and correction rounds are no worse (margin one per task); then the owner decides separately
- [ ] The round's retro becomes the first skill and agent changes (P7)
