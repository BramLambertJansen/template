# 12: `pr:preflight`

**What to build:** one command checks every changed file against the path table and prints one line per owner path, so
an agent knows before the PR who must land it.

**Blocked by:** 07

**Lands:** the main session (new script; adding it to `package.json` may be an owner path, check first)

**Status:** ready-for-agent

**Source:** P15, B6

- [ ] Reuses the existing path-table logic; no second copy
- [ ] Prints only conclusions; silent with exit 0 when no owner path is touched
- [ ] Tested with a fixture diff that touches an owner path and one that does not
