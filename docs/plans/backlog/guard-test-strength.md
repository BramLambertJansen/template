# How strong are the guard tests?

Preparation for stage G (`framework-refactor.md` §4, P9). In progress since 24 December 2026.

**Question.** Stage G replaces the role gate (`rails/hooks/lib/rolhek.mjs`) and the starter guard (`starter/hooks/guard.mjs`)
with one engine, and the proof is that every existing test stays green. That proof is only as good as the tests: which
refusals can disappear today while every test stays green?

**Method.** In a scratch copy, switch off one refusal at a time and run the guard tests. A refusal whose loss turns nothing red is a
gap. No external tool and no dependency. This is one probe; D39 (no mutation testing as a standing practice) stays as it is.

**Result.** Per gap a test that fails without the refusal and passes with it. The tests state a command and its verdict, never how
a guard is built, so they also hold for the new engine. The guards themselves do not change here.
