# 25: Remove the English-conversion tooling

**What to build:** when the English conversion restarts in stage H, its tooling and fixtures are reused or removed, its
docs frozen where they no longer bind, and the floor list is unchanged.

**Blocked by:** 23, 24, stage H

**Lands:** the owner where owner paths are touched

**Status:** paused until stage H (owner, 20 December 2026). The tooling stays in place rather than being removed now and
rebuilt for the English work in stage H. Back when: the English conversion restarts in stage H.

**Source:** stage H (moved from stage D, D4), cleanup candidates 1, 4 and 16; lesson #1237 (guards
that stay). #1347 and #1171 moved to ticket 43, because stage G needs them first

- [ ] Floor-first classification first: what the role gate imports (`bilingual.mjs`) stays or is replaced
- [ ] Dead `docs/reviews/` references removed; frozen history left alone. Left: the exception in `scripts/kit/check-language.mjs`,
      which goes with the language tooling itself
- [ ] Floor test list before and after in the PR
- [ ] The owner triages the conversion lessons in stage H: closed as not planned with one line each, or kept open when
      the tooling is reused. They are the sub-issues of #1383: #1180, #1230, #1249, #1318, #1320, #1321, #1349,
      #1379 and #1387. On 26 December 2026 #1372, #1393, #1404 (now in #1180), #1246, #1392 (#1318), #1206, #1213, #1402
      (#1230), #1179, #1222, #1295 (#1249), #1226, #1419 and #1423 (#1320) were merged into these, and #1382 and #1384
      into #1383; #1184 was closed as not needed
- [ ] When the part tests go, rules 2 and 3 of the push gate go too (`scripts/kit/push-by-path.mjs`, ticket 76)
- #1577 is closed: such a change is red before the push since ticket 76. Until stage H a PR that changes a listed file or string edits its fixture; retiring the
  finished part tests earlier would reopen D4
- Moved out on 22 December 2026: #1102, #1145 and #1208 to ticket 29; #1128, #1138, #1149, #1210 and #1247 to stage F
  (plan §4); #1286 to ticket 45
