# 47: Design of F2, the starter part

**What to build:** a short design that settles how an app is built on the kit and gets its updates, so that the first real app
starts with a format that never has to be redone. After it, F2 gets its build tickets.

**Blocked by:** None for the design. The build waits for 40 (floor gaps) and the first run of 42 (canary), except 49, 50 and 52,
which change nothing in an app

**Lands:** the owner (it works out D26, D27, D30 and D35)

**Status:** done; the design is `../app-updates.md`, the build tickets are 49 to 62

**Source:** P19, plan §4 stage F ("To settle in the design of F2"); council of 22 December 2026

- [x] Every shipped path has a class in the manifest: kit-owned, seed, or merged or generated. A path without a class fails the
      assembly. Today `plan()` in `scripts/kit/starter-assemble.mjs` returns only `copy` and `overlay`
- [x] An app knows its kit: the kit tag and `.kit/owned.json` exist from its birth
- [x] A rule for kit migrations that are older than the newest one of the app, with `check:migrations` and `check:snapshot`
- [x] How an app extends a skill before the plugin of F3 exists
- [x] How the owner notices that a new kit release is out; nothing in the starter tells that today
- [x] The proof: an app from tag N goes to N+1 as described in the plan, with zero app files changed. `kit:update` and the lesson
      route are built before the first real app (D26, D30)
- [x] The landing floor of an app, the choice on ST-17 and the workflow versions (#1609)
- [x] The build tickets of F2, one topic each, in order
