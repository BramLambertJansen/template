# 13: Terse `pr:verify --watch` and `pr:log`

**What to build:** waiting on CI shows only changes and the final result, and a failed job reports only cause and line,
so a CI fix stays small in the consultant's context.

**Blocked by:** 07

**Lands:** the main session

**Status:** done (#1597); the #1120 row is settled in ticket 45

**Source:** P15, B3, B6, lesson #1120

- [x] `--watch` prints a line only when a check changes state, then the final result
- [x] `pr:log` prints cause and file:line, not the log
- [x] A cancelled run on an old SHA is not taken for a failure of the current head (#1120): the false `gate:slow` failure
      stays on GitHub, and the skill `deliver` says to leave it alone (ticket 45).
- [x] Tests on recorded fixtures
