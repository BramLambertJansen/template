# How strong are the guard tests?

Preparation for stage G (`framework-refactor.md` §4, P9). Measured once, on 24 December 2026.

**Question.** Stage G replaces the role gate (`rails/hooks/lib/rolhek.mjs`) and the starter guard (`starter/hooks/guard.mjs`)
with one engine, and the proof is that every existing test stays green. That proof is only as good as the tests: which
refusals can disappear today while every test stays green?

**Method.** In a scratch copy, switch off one part of a guard at a time (a word in a list, a side of an `or`, an early
`return`), try many commands against it, and run the tests that reach that part. A part counts as a gap when a command gets a
looser verdict without it (refuse, then ask, then allow) and no test turns red. No external tool and no dependency.

**Result.**

| | Starter guard | Role gate and its readers |
|---|---|---|
| Parts switched off | 1157 | 1348 |
| Gaps: a looser verdict that no test noticed | 256 | 46 |
| Looser verdicts that only a slow test file noticed | not measured apart | 44 |
| Now noticed by the new tests | all 256 | all 46, and the 44 |

The tests are `test/starter/guard-lost-refusals.test.ts` and `test/hooks/rolhek-lost-refusals.test.ts`. They take the place of
no other test. The guards do not change here.

**A gap in the role gate itself.** It only asks about `rm -rf /` behind a launcher with an option of its own, such as
`sudo -E rm -rf /` or `nice -5 rm -rf /`. Without that option it refuses, and the starter guard refuses both. The six rows
accept a question or a refusal. The cause is wider than these rows: `splitCommand` stops at the first option of a launcher, the
open item "Wrappers with options" in `docs/roadmap.md`. This is hard core (D23): the engine of stage G has to read past those
options for every rule, not only refuse these six.

**For stage G.** A row states a command and its verdict, never how a guard is built, so each list also holds for the new
engine, for its own profile: the starter list for the app profile, the role gate list for the kit profile. A row that turns red
is a protection that got lost, or one that goes on purpose. A stricter verdict is not a loss.

A row is no reason to keep a refusal: D23 keeps the hard core and judges every other refusal on what it proved to catch. A
refusal and its row go only as `framework-refactor.md` §3 says: with a test that the protection holds and the owner's approval
per rule. No check watches these two files for a row that disappears, so the review has to.

**What this does not say.**

- A verdict that only gets stricter without a part (210 parts of the starter guard) has no new test.
- About 144 parts of the starter guard and 970 of the role gate gave no looser verdict with the commands tried. Another
  command might; for those 970 it was not measured whether a test notices.
- For four parts of the shell reader and the role gate the try-out did not finish, and 14 parts of the role gate cannot be
  switched off without breaking the whole gate.
- It is one probe on one day. D39 (no mutation testing as a standing practice) stood when this was written; since 25 December 2026 the
  builder breaks new code once by hand (`tdd`), still without a tool.
