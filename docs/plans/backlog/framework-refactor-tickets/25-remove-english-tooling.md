# 25: Remove the English-conversion tooling

**What to build:** when the English conversion restarts in stage H, its tooling and fixtures are reused or removed, its
docs frozen where they no longer bind, and the floor list is unchanged.

**Blocked by:** 23, 24, stage H

**Lands:** the owner where owner paths are touched

**Status:** paused until stage H (owner, 20 December 2026). The tooling stays in place rather than being removed now and
rebuilt for the English work in stage H. Back when: the English conversion restarts in stage H.

**Source:** stage H (moved from stage D, D4), cleanup candidates 1, 4 and 16; lessons #1347, #1237, #1171 (guards that stay)

- [ ] Floor-first classification first: what the role gate imports (`bilingual.mjs`) stays or is replaced
- [ ] Dead `docs/reviews/` references removed; frozen history left alone
- [ ] Floor test list before and after in the PR
- [ ] The owner triages the conversion lessons in stage H: closed as not planned with one line each, or kept open when
      the tooling is reused: #1423, #1419, #1404, #1402,
      #1393, #1392, #1387, #1384, #1383, #1382, #1379, #1372, #1349, #1321, #1320, #1318, #1295, #1249, #1246, #1226,
      #1222, #1206, #1184, #1180, #1179, #1145, #1208, #1230, #1213, #1210, #1247, #1149, #1138, #1128, #1102, #1286
