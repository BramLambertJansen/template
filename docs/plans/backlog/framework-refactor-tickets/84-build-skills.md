# 84: Build skills: one name, one source, more depth

**What to build:** the skills that build one kind of thing have English names, are the same in template and app, and know the mistakes a senior backend developer looks for.

**Blocked by:** 74

**Lands:** the owner (floor skills, role gate names, `starter/**`). Ultra; one PR per skill or pair

**Status:** done (#1711, #1719, #1722, #1725; spec `build-skills`)

**Source:** D16, P13; `../skills-plugin.md` §3 (Build skills); cleanup candidate 15; backend-design

- [x] Names as in the starter: `migration`, `new-route`, `new-screen`, `new-integration`; further `new-component` and `adopt-design`. `spec` and `security-review` keep theirs
- [x] The app gets the ones it lacks today: `new-component`, `adopt-design` and `security-review` (its ultra route has no security check of its own now)
- [x] With `adopt-design` in the app, the UX line of the starter's reviewer names the design document too, as the one of the template does (ticket 77)
- [x] Added where the golden path does not say it yet: errors designed before the happy path, repeating a request safely, the outbox, N+1 and unbounded lists, access to someone else's row.
      What a check already enforces gets no text
- [x] Every rule of the old skills has a place in the new one; the PR shows the list
- [x] Per renamed skill one row `skill` in `.kit/rename-map.json` with state `new-only`: the check `old-skills` (ticket 78) then refuses the old name everywhere and names the new one
- [x] The parser and test fixtures that name the old paths follow (`.kit/parser-keywords.json`, `check-schillen.mjs` among others)
- [x] Tried as in ticket 74, two or three tasks per skill that changed in content; a skill that is only renamed gets no trial
- [ ] Advice, no condition (P19): do it before ticket 62, because an extension carries the name of its skill
