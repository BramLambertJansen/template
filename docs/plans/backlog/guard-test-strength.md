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
no other test. No command was found that a guard should refuse and lets through; the guards do not change here.

**For stage G.** A row states a command and its verdict, never how a guard is built, so both lists also hold for the new
engine. A row is no reason to keep a refusal: D23 keeps the hard core and judges every other refusal on what it proved to catch.
When stage G drops one on purpose, its row goes in the same PR, with the reason. A row that turns red without such a reason is a
protection that got lost.

**What this does not say.**

- A verdict that only gets stricter without a part (210 parts of the starter guard) has no new test.
- About 144 parts of the starter guard and 970 of the role gate gave no looser verdict with the commands tried. Another
  command might; for those 970 it was not measured whether a test notices.
- For four parts of the shell reader and the role gate the try-out did not finish, and 14 parts of the role gate cannot be
  switched off without breaking the whole gate.
- It is one probe on one day. D39 (no mutation testing as a standing practice) stays as it is.
