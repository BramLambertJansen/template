# 04: `frictie.mjs`

**What to build:** one command prints, in at most 15 lines, the refusals per rule and role, retries after a refusal
(labelled "candidate") and any refusal that occurred three times (the stop rule of `opleveren`).

**Blocked by:** 03

**Lands:** the main session

**Status:** done (#1529, `scripts/kit/frictie.mjs`)

**Source:** D28

- [ ] Output never exceeds 15 lines
- [ ] Tested on a fixture event log with each of the three cases
- [ ] Works on the local event log only; the numbers are meant for the PR's `## Retro` heading
