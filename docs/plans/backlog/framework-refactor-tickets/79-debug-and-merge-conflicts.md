# 79: Skills `debug` and `merge-conflicts`

**What to build:** a fault is first reproduced and explained, then fixed; a conflict is solved by knowing why both sides changed. Two PRs.

**Blocked by:** 74

**Lands:** the owner (`.claude/**`, `starter/**`)

**Status:** built, the owner lands it

**Source:** `../skills-plugin.md` §3; superpowers `systematic-debugging`; supermatt `diagnosing-bugs`, `resolving-merge-conflicts`; backend-design `debugging-discipline`

- [x] `debug`: reproduce, narrow down, name the cause with evidence, a test that fails on the old code, then the fix. No fix before the cause
- [x] It covers a red CI job, a wavering test and a wrong result, and points to `pnpm pr:log` instead of reading whole logs
- [x] After two failed fixes it stops, as the stop rule in `CLAUDE.md` says, with its exception for the CI loop
- [x] `merge-conflicts`: per conflict why each side changed, both kept where possible, then the checks. It keeps the forms the role gate asks and the rules for migrations and protected files
- [x] Tried as in ticket 74: for `debug` three faults that really happened (tried, `plugins/evals/debug/tasks.md`; the wavering test passed on 545ca45f, two passages were reworded after it; results in the PR); for `merge-conflicts` one plain conflict, and one where taking either side is wrong (tried, `plugins/evals/merge-conflicts/tasks.md`; the commands moved to a doc after it; results in the PR)
