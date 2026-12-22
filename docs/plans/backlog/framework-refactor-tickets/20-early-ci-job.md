# 20: Early CI job for new tests

**What to build:** a fast CI job runs only the changed and new tests and fails before the full suite, so a tester's red
test costs minutes instead of a full CI round.

**Blocked by:** 19 (only on go)

**Lands:** the owner (workflow file)

**Status:** ready-for-agent

**Source:** B4, owner decision 19 December 2026; limits: token baseline, "B4 spike"

- [ ] Runs changed and new unit and integration tests against the real stack, never mocked
- [ ] Required gates stay; the job adds, it removes nothing
- [ ] Fails closed when it cannot work out which tests changed
