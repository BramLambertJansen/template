# 50: Workflow versions from the template

**What to build:** a new starter always has the versions of actions and mise that the template runs on.

**Blocked by:** None (can start immediately)

**Lands:** the owner (`scripts/**`, `starter/**`)

**Status:** ready-for-agent

**Source:** #1609; `../app-updates.md` §3

- [ ] The assembly takes the SHA with version comment of each action, and the mise version, from `.github/workflows`; a test proves they are equal
- [ ] An action or version without a counterpart in the template stops the assembly with a clear message
- [ ] The versions in `starter/github/workflows` need no upkeep of their own; #1609 closes
