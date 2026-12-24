# 48: A guard PR shows what shrank

**What to build:** the owner sees at a glance whether a PR weakens a protection, without reading code.

**Blocked by:** None. **Blocks stage G**; best before F2 is built

**Lands:** the owner (`scripts/**`, the PR template)

**Status:** built, the owner lands it

**Source:** council of 22 December 2026; spec `floor-list` (known limits: the list sees titles, not removed rows or assertions)

- [x] For every floor file a PR touches, the `Signals` block shows the number of assertions and table rows before and after, and marks a
      drop. SQL tests and the attack corpora count too; today only `expect` calls are counted (`scripts/kit/signals.mjs`)
- [x] The PR opens with three lines: which protection changes, which test proves it, how to undo it. The reviewer checks them
- [x] Equal numbers prove nothing: the reviewer still judges whether an assertion got weaker, and the text says so
- [x] A change to a guard is never in one PR with other work. Guideline for the owner: at most three such PRs a week
