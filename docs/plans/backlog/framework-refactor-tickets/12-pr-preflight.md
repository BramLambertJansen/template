# 12: `pr:preflight`

**What to build:** one command checks every changed file against the path table and prints what the owner must land, so
an agent knows before the PR who must land it (spec agent-samenvoegen AC-17).

**Blocked by:** 07

**Lands:** the owner (`package.json` is an owner path)

**Status:** ready-for-agent

**Source:** P15, B6

- [x] Reuses the existing path-table logic; no second copy
- [x] Prints only conclusions; one line with exit 0 when no owner path is touched (22 December 2026: was silent, but
      silence could also mean a failed run)
- [x] Tested with a fixture diff that touches an owner path and one that does not
