# 21: Docs-only CI lane

**What to build:** a docs-only PR runs a short lane instead of about 16 jobs, without any required gate passing on a
skip.

**Blocked by:** 07

**Lands:** the owner (gate change)

**Status:** ready-for-agent

**Source:** plan B9

- [ ] A classifier job feeds the aggregators, which fail on `skipped`
- [ ] `docs/operations/**` is never classified as docs-only (executable input)
- [ ] A test or fixture shows a code change in a "docs" PR runs the full gates
