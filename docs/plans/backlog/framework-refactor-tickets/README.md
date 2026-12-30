# Framework refactor: tickets

One file per ticket, numbered in dependency order (blockers first). The source is `../framework-refactor.md`
(§3 decisions, §4 order of work); that file wins on conflict. Made on 19 December 2026 with the `to-tickets` pattern
(Matt Pocock, MIT) and approved by the owner.

The plan is closed (30 December 2026), so there is no next ticket to pick up. "Owner lands" marks an owner path (R-REPO-01, D25).
The status column gives the frontier; in a finished ticket a box may still be unticked.

Tickets 33 to 48 come from the review and the council of 22 December 2026 and are files here at the owner's request; other new
work is filed as an issue (D37). Order now (D52): F1, F3 (except 91) and G are done; 25 and the security scan (D55) are done too, so the plan is closed (30 December 2026). What waits for a later moment stands in
#1958, #1959, #1960 and #1975. F2 is done and the trial build (42) has run. 28 and 71 are done. No ticket waits for a measurement round: there are none any more. 36 is done. The tickets of F1 are files here, like those of F2 (49 to 63, design: `../app-updates.md`), so the work list
stays in one place; 71 is a file for the same reason. F3 is 74 to 91 (design and order: `../skills-plugin.md` §8); 74 to 90 are done; 91 waits for a second project.

| # | Ticket | Blocked by | Step (§4) | Status |
|---|---|---|---|---|
| 01 | Record the 19 December decisions | none | 1 | done |
| 02 | Owner PR 0 | none | 1 | done |
| 03 | Rule id on every refusal | none | 2 | done |
| 04 | `frictie.mjs` | 03 | 2 | done |
| 05 | Tokens per model | none | 2 | done |
| 06 | Retro heading from script numbers | 04, 05 | 2 | done |
| 07 | Starting measurements | 02, 06 | 3 | done |
| 08 | Floor list | none | 4 (pulled forward) | done |
| 09 | Merge without a prompt | none any more (37 and 40 done) | 4 | part done; the owner decides on the `ask` rule after 1 January 2027 (#1960) |
| 10 | Kit scripts from a worktree | 07 | 4 | done |
| 11 | Fixed load | 07 | 4 | done |
| 12 | `pr:preflight` | 07 | 4 | done |
| 13 | Terse `pr:verify --watch` and `pr:log` | 07 | 4 | done |
| 14 | Hand-over with fixed headings and a ledger that survives compaction | 07; part C also 11 | 4 | A done; B done (smaller model lapsed, D52); C rejected (#1656) |
| 15 | GitHub route: measure again and `pr:create` | 07 | 4 | done |
| 16 | `pr:reply` in place of `pr:resolve` | 15 | 4 | done |
| 17 | `issue:leerpunt` | 15, 16 | 4, before the lesson route of F2 and before 69 | done (#1694) |
| 18 | Hands-off cloud package: triage | 07 | 4 | done |
| 19 | B4 spike | 07 | 4 | done |
| 20 | Early CI job for new tests | 19 (go) | 4 | done |
| 21 | Docs-only CI lane | 07 | 4 | done |
| 22 | `Signals` block | 03 | 5 | done |
| 23 | Reviewer answers every signal | 22 | 5 | done |
| 24 | Floor PR, rest of stage C | 08 | 5 | done |
| 25 | Remove the English-conversion tooling | 23, 24, stage H | 8 (H) | done |
| 26 | Remove shadow mode | 23, 24 | 6 | done |
| 27 | Remove the lesson-evidence bot | 23, 24 | 6 | done |
| 28 | Efficiency from real work | none | 8 (H), near the end | done |
| 29 | Live lessons outside the plan | none | alongside | done (#1690) |
| 30 | Tool exploration: graphify once under D20 | 02 | 4 (alongside), at the latest before 8 (G) | done (`../graphify-run.md`): not adopted |
| 31 | First external sweep | none | 7, alongside F3 | done (`../external-sweep-2026-12-25.md`) |
| 32 | Floor scope: agent boundaries and data access | 08 | 5 (with 24) | done (#1621, #1623), temporary exception removed |
| 33 | Second factor and account recovery | none | now, apart from the refactor | done |
| 34 | Small fixes in the web app | none | now, apart from the refactor | done (#1654; leftovers #1747, #1814) |
| 35 | Hardening of the API and the database | none | now, apart from the refactor | done, except database TLS (hosting ADR) (#1958) |
| 36 | What changes on 1 January 2027 | none | done | done: allow rules gone (23 December), exception removed (29 December) |
| 37 | Reviewer verdict and text from outsiders | none | 4 | done (#1720, #1728, #1730), the point on the starter stays open (#1960) |
| 38 | No prompt for following a PR | none | 4 | built (#1647, #1655, #1663); 0 prompts in the small lite run, the check-in is still to be seen in an ordinary cloud session (#1959) |
| 39 | The instruments count the right thing | none | 4 | done (#1648) |
| 40 | Gaps in the floor list | none | 5, before F2 and G | done |
| 41 | Starter proof | none | now, app track | done (#1643) |
| 42 | Trial build in the starter (was: canary) | 41, 62 | 7, after F2, before the first real app | done; what it left is repaired, lapsed or in #1959 |
| 43 | Close two holes in the guard tests | none | before 8 (G) | done |
| 44 | Gate before the first production data | the owner decisions (build) | before production data | owner decisions open (#1958) |
| 45 | Housekeeping | none | alongside | done |
| 46 | Fewer calls on lite | none | 4 | done (#1646) |
| 47 | Design of F2, the starter part | none | 7 (F2), app track | done |
| 48 | A guard PR shows what shrank | none | before 8 (G), best before F2 is built | done (#1700) |
| 49 | A class for every shipped file | none | 7 (F2) | done |
| 50 | Workflow versions from the template (#1609) | none | 7 (F2) | done |
| 51 | Kit part and app part in shared files | 40, 49, 52 | 7 (F2) | done (#1733, #1737, #1766, #1776, #1777) |
| 52 | Account module in core: decision and spec | none | 7 (F2) | done |
| 53 | Account list to core | 51, 52 | 7 (F2) | done (#1739, #1753) |
| 54 | The other account flows to core | 49, 53; piece 3 also on 51 PR 3 | 7 (F2) | done (#1773, #1772, #1779, #1798, #1806, #1812, #1823) |
| 55 | The app knows its kit: `.kit/owned.json` and `check:kit` | 40, 51, 63 | 7 (F2) | done (#1797, #1801, #1805, #1813), except a setting of the owner in the starter: make `check:kit` a required check (#1959) |
| 56 | Landing floor of an app | 40, 55 | 7 (F2) | done (#1826) (#1959) |
| 57 | App rules and skill extensions | 40, 49 | 7 (F2) | done (#1729) |
| 58 | Kit migrations in an app | none any more (55 on main) | 7 (F2) | pieces 1 to 3 on `main` (#1818, #1822, #1824); piece 4 only when first needed (#1960) |
| 59 | `pnpm kit:update` with the proof from N to N+1 | none any more (55, 57 and 58 pieces 1 to 3 on `main`) | 7 (F2) | pieces 1 and 2 on `main` (#1830, #1831, #1849, #1852), and piece 3, the PR text and the steps for the ruleset (#1858, #1861); `db/init`, lessons and piece 4 only when first needed (#1960) |
| 60 | Notice of a new kit release | 55 | 7 (F2) | done (#1825) |
| 61 | Lessons from an app | 17, 55, 69 | 7 (F2) | done (#1829, #1833), except a try from a local session: with the first real app (#1959) |
| 62 | One real update in a real repository | 54, 56, 59, 60, 61 | 7 (F2), before the first real app | done: the update is on `main` of the trial repository and Renovate reports the next release there |
| 63 | Release to the starter repository | 41, 50 | 7 (F2) | done (#1735); 0.5.0 is the first release there |
| 64 | What landing and the retro cost today | none | 7 (F1) | done |
| 65 | The routes lite, full and ultra | none; lands after the small lite run | 7 (F1) | done |
| 66 | The minimum route from a script | 65 | 7 (F1) | done: the landing script (#1677) and the route script (#1680) |
| 67 | A brief for full, a spec only for ultra | 65 | 7 (F1) | done (#1676, #1681, #1687) |
| 68 | Intake with the plan card | 64, 66, 67 | 7 (F1) | done (#1686) |
| 69 | Retro with four questions and a shorter lesson step | 17, 64, 65 | 7 (F1) | done (#1702) |
| 70 | The three briefs on the new routes | n/a | n/a | lapsed (D52) |
| 71 | Clean up the measurements | 28 | 8 (H), last | done |
| 72 | Failed commands in the friction table | none | n/a | stopped: the counts do not show what to fix |
| 73 | A map of the code, made from the code | none | alongside, asked by the owner | done (#1673) |
| 74 | How we make and try a skill | none | 7 (F3) | done |
| 75 | Skill `handoff`: stop and go on in a fresh session | 74 | 7 (F3) | done (#1706); one check by hand left (#1959) |
| 76 | Before the push: the checks that CI will turn red | none | 7 (F3) | done (#1696) |
| 77 | A sharper reviewer | 29 and 74 | 7 (F3) | done (#1714) |
| 78 | Skill `deliver`, in place of `opleveren` | 17, 69, 74 | 7 (F3) | done (#1712) |
| 79 | Skills `debug` and `merge-conflicts` | 74 | 7 (F3) | done (#1705, #1709) |
| 80 | Skill `tdd` | 74 | 7 (F3) | done |
| 81 | Skill `plan`: cut large work into pieces | 74 | 7 (F3) | done (#1703) |
| 82 | Skill `council`: several views on a large idea | 74 and 81 | 7 (F3) | done (#1707) |
| 83 | Skill `dependency-vetting` | 74 | 7 (F3) | done (#1708); trial with a real package left (#1959) |
| 84 | Build skills: one name, one source, more depth | 74 | 7 (F3) | done (#1711, #1719, #1722, #1725) |
| 85 | A check for migrations that hurt a full database | none | 7 (F3) | done (#1695) |
| 86 | The other agents: architect, developer, tester and docs | 74, 77, 79, 80, 84 | 7 (F3) | done (#1734) |
| 87 | Sharpening skills from real work | 17, 69, 74 | 7 (F3) | done (#1713, #1718) |
| 88 | The agent lands its own changes to ordinary skills | 37, 40, 87 | 7 (F3) | done (#1732), one box waits for the first real landing (#1959) |
| 89 | Notice when a source skill changes | 74 and at least three skills with a source entry | 7 (F3) | done (#1715) |
| 90 | External plugins: what stays, what goes off | 77 to 83 for switching off, 87 for `skill-creator`; the list can start at once | 7 (F3) | done (#1717) |
| 91 | The skills as a plugin that other projects can use | 57, 74 to 84, 86, 87 | 7 (F3) | waits for a second project (owner, 24 December 2026) (#1960) |
| 92 | Old process docs around the routes and the starter | 63, 65 | 7, before the first real app | done (#1803, #1811), except the run on a real machine, which comes with the first real app (#1959) |
| 93 | Cleanup at the start of stage G | none | 8 (G) | done; the single cases that are left go with their file (#1960), unused skills are #1942 |
| 94 | One shared core for the two guards | other open PRs on a guard; in five pieces | 8 (G) | closed: pieces 1, 2 and 4a done (#1860, #1863, #1867, #1887, #1894), the rest lapsed (the owner, 29 December 2026) |

## Planned, no ticket yet

Work the plan names that had no ticket on 23 December 2026, listed so that nothing drops out of sight (D44). Since 29 December 2026 each stands in an issue or an open ticket, or is settled; the last column says where.

| What | Source | Ticket when |
|---|---|---|
| Old names that 78 and 84 leave: "werkstraat", light/full/risk, `rails/` | §9 candidate 15 | with 25 |
| The text of R-SEC-09 | §9 candidate 12 | not picked up with 78; the moment is open, now in #1960 |
| The tone of the consultant as a setting | V14, §7 | after 78, now in #1960 |
| Which app layers two apps both wrote | D30 | after two real apps, now in #1960 |
| The vision checked against practice once per release | §8 (last paragraph), O14 | with the first kit release, now in #1960 |
| One security scan of the whole codebase; the other one-off checks wait in #1941 | D38, D55 | done 30 December 2026 |
| Property-based tests for permissions and data isolation | #1653 | the issue itself |
| What is left of the split into two repositories after D46 (`cruft` or `copier` were candidates before `kit:update`) | §4 stage H | start of H, now in #1960 |
| Update channel, plan to issues, labels, conversion documents (the roadmap moved to issues: done, ADR 0134) | §9 candidates 5, 6, 16, 17; P10, D12 | the update channel and the labels in #1960, the conversion documents with 25; the plan to issues: done with #1958 to #1960 |
| The guard of the app holds only `reviewer` and `tester` to a role; an ad-hoc subagent there is kept to reading by its text alone | ticket 77, spec sharper-reviewer OV-1 | lapsed on 29 December 2026 with ticket 94: a write by such a helper shows in the diff, the review and the CI, and an app may have helpers that write |
| Which skill runs at which step and route, as one table; whether an explorer role is missing | §10 (Skill route, Roles) | after 84, now in #1960 |
| Whether the council runs by default on ultra: what it found that the intake had missed | D39, D53, ticket 82 | after five uses in real work, now in #1960 |
| Mutation testing | D39 | decided on 25 December 2026: a step in `tdd`, no tool |
| Design track; ready-made modules for apps | D14, O6 | the owner starts it, now in #1960 |

What lapsed instead of waiting (Ponytail as a working mode, Sonnet as consultant, a smaller helper model, folding a role) stands in D52 and ticket 28; what lapsed on 29 December 2026 stands in D55.
