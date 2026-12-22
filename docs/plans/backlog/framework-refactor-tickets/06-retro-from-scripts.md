# 06: Retro heading from script numbers

**What to build:** the `## Retro` heading of a PR is filled from script output (friction and tokens), not from memory, so
every run leaves comparable numbers in git.

**Blocked by:** 04, 05

**Lands:** the owner if `opleveren` changes (skill path); otherwise the main session

**Status:** done (#1535, `scripts/kit/retro.mjs`; the count of CI rounds: ticket 39)

**Source:** P7, D28, plan §4 step 2

- [ ] One command prints the retro block: tokens per role and model, refusals, retries, CI rounds
- [ ] `opleveren` step 8 uses it
- [ ] Tested on a fixture
