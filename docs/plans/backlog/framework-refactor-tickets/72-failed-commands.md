# 72: Failed commands in the friction table

**What to build:** the retro shows which command forms fail repeatedly, so a fix rests on counts and not on what an agent remembers.

**Blocked by:** None

**Lands:** the owner (`scripts/**`, `docs/template/specs/**`)

**Status:** ready-for-agent

**Source:** D28, D50; ADR 0126 point 7

- [ ] First look at the counts of a few real sessions. When they name nothing useful, the ticket stops there and says so
- [ ] `frictie.mjs` counts failed calls (`PostToolUseFailure`) per command prefix, next to the refusals. The event log keeps at most two words, without
      arguments, exit code or error text, so each row is labelled "candidate"
- [ ] Test and check commands are left out: a red test is no broken command. A test per side
- [ ] The spec `frictie` follows (its counts, sections and 15-line limit)
