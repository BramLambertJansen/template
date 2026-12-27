# 21: Docs-only CI lane

**What to build:** a docs-only PR runs a short lane instead of about 16 jobs, without any required gate passing on a
skip.

**Blocked by:** 07

**Lands:** the owner (gate change)

**Status:** done (#1602, spec `docs-lane`)

**Source:** plan B9

- [x] A classifier job feeds the aggregators, which fail on `skipped`
- [x] `docs/operations/**` is never classified as docs-only (executable input)
- [x] A test or fixture shows a code change in a "docs" PR runs the full gates
