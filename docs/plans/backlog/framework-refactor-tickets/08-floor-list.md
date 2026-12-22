# 08: Floor list

**What to build:** `.kit/floor.json` lists, per floor outcome, the tests that prove it, and a test fails when a listed
test no longer exists. Pulled forward out of stage C so that ticket 09 can refuse floor files.

**Blocked by:** None (can start immediately; a guard, not a lever)

**Lands:** the owner (`.kit/**` is an owner path)

**Status:** done (#1525; #1521 closed with ticket 24)

**Source:** D1, P3, lesson #1521

- [x] Every floor outcome of §1 goal 3 has at least one listed test, including tests in folders marked for pruning
- [x] A test fails when a listed test file or test name is missing
- [ ] Closes #1521 only together with ticket 24 (the list check in CI and `pr-merge`)
