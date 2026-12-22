# 43: Close two holes in the guard tests before stage G

**What to build:** the tests that must prove P9 (one guard engine, nothing lost) notice a dropped attack case themselves.

**Blocked by:** None. **Blocks stage G**; taken out of ticket 25, where it waited for stage H

**Lands:** the owner (tests, `scripts/**`)

**Status:** ready-for-agent

**Source:** lessons #1347 and #1171; P9, D23

- [ ] #1347: `test/hooks/shell-lezer-differentieel.test.ts` also reads the corpora and `.claude/gates.json` of the base,
      and is red on a vanished row without the owner's approval
- [ ] #1171: `fragmentBehoud` in `scripts/kit/check-docs.mjs` reports a failed git read instead of treating it as "no
      change"; the other strict git reads are looked through once. No general lint rule
