# 13: Terse `pr:verify --watch` and `pr:log`

**What to build:** waiting on CI shows only changes and the final result, and a failed job reports only cause and line,
so a CI fix stays small in the consultant's context.

**Blocked by:** 07

**Lands:** the main session

**Status:** done (#1597), except the #1120 row, which is proposed as not planned (ticket 45)

**Source:** P15, B3, B6, lesson #1120

- [x] `--watch` prints a line only when a check changes state, then the final result
- [x] `pr:log` prints cause and file:line, not the log
- [ ] A cancelled run on an old SHA is not reported as a failure of the current head (#1120). Not done: the false
      `gate:slow` failure of a cancelled run is out of scope here and issue #1120 stays open.
- [x] Tests on recorded fixtures
