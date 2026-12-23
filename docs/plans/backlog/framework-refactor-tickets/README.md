# Framework refactor: tickets

One file per ticket, numbered in dependency order (blockers first). The source is `../framework-refactor.md`
(§3 decisions, §4 order of work); that file wins on conflict. Made on 19 December 2026 with the `to-tickets` pattern
(Matt Pocock, MIT) and approved by the owner.

Work the frontier: any ticket whose blockers are all done. "Owner lands" marks an owner path (R-REPO-01, D25).
The status column gives the frontier; in a finished ticket a box may still be unticked.

Tickets 33 to 48 come from the review and the council of 22 December 2026 and are files here at the owner's request; other new
work is filed as an issue (D37). Order now: 33 and 36 first. Then two tracks side by side, as a guideline the app track
first when both need the owner. App: 41, 42, with 40, 49, 50 and 52 alongside, then the build of F2. Tokens: 11, 14 (part C), with 38, 39 and 46, then 28.
Alongside: 16, 17, 30, 34, 35, 37 and 45; 43 and 48 before stage G. F1 and F3 get their tickets after round 1, because the results
change them; those of F2 are 49 to 63 (design: `../app-updates.md`). 49, 50 and 52 can start now, the rest waits for 40 and 42, and 63 for 41.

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
| 09 | Merge without a prompt | 07, 08; `ask` rule also 37, 40 | 4 | part done, `ask` rule open |
| 10 | Kit scripts from a worktree | 07 | 4 | done |
| 11 | Fixed load | 07 | 4 | done |
| 12 | `pr:preflight` | 07 | 4 | done |
| 13 | Terse `pr:verify --watch` and `pr:log` | 07 | 4 | done |
| 14 | Hand-over with fixed headings and a ledger that survives compaction | 07; part C also 11 | 4 | A done, B nearly, C open |
| 15 | GitHub route: measure again and `pr:create` | 07 | 4 | done |
| 16 | `pr:reply` in place of `pr:resolve` | 15 | 4 | built, the owner lands it |
| 17 | `issue:leerpunt` | 15 | 4, before the lesson route of F2 | open |
| 18 | Hands-off cloud package: triage | 07 | 4 | done; rest in 17 and 45 |
| 19 | B4 spike | 07 | 4 | done |
| 20 | Early CI job for new tests | 19 (go) | 4 | done |
| 21 | Docs-only CI lane | 07 | 4 | done |
| 22 | `Signals` block | 03 | 5 | done |
| 23 | Reviewer answers every signal | 22 | 5 | done |
| 24 | Floor PR, rest of stage C | 08 | 5 | done |
| 25 | Remove the English-conversion tooling (paused until stage H) | 23, 24, stage H | 9 | paused until H |
| 26 | Remove shadow mode | 23, 24 | 6 | done |
| 27 | Remove the lesson-evidence bot | 23, 24 | 6 | done |
| 28 | Measurement set round 1 and developer comparison | 11, 14 (C), 38, 39, 46; built: 13, 19–24, 26, 27 | 7 | waits |
| 29 | Live lessons outside the plan | 28 | after 7 | waits |
| 30 | Tool exploration: graphify once under D20 | 02 | 4 (alongside), at the latest before 9 (G) | open |
| 31 | External sweep after measurement round 1 | 28 | after 7 | waits |
| 32 | Floor scope: agent boundaries and data access | 08 | 5 (with 24) | built (#1621, #1623); a temporary exception left |
| 33 | Second factor and account recovery | none | now, apart from the refactor | open |
| 34 | Small fixes in the web app | none | now, apart from the refactor | open |
| 35 | Hardening of the API and the database | none | now, apart from the refactor | open |
| 36 | What changes on 1 January 2027 | none; **deadline 1 January** | now | allow rules gone (23 December); the PR of early January is open |
| 37 | Reviewer verdict and text from outsiders | none | 4 | open |
| 38 | No prompt for following a PR | none | 4, before 28 | **open, owner chooses** |
| 39 | The instruments count the right thing | none | 4, before 28 | open |
| 40 | Gaps in the floor list | none | 5, before F2 and G | built, the owner lands it |
| 41 | Starter proof | none | now, app track | open |
| 42 | Canary | 41 | app track, before F2 is built; second run after F1 and F2 | waits |
| 43 | Close two holes in the guard tests | none | before 9 (G) | open |
| 44 | Gate before the first production data | stage E (build) | before production data | owner decisions open |
| 45 | Housekeeping | none | alongside | open |
| 46 | Fewer calls on lite | none | 4, before 28 | open |
| 47 | Design of F2, the starter part | none; the build waits for 40 and 42, except 49, 50 and 52 | 8 (F2), app track | done |
| 48 | A guard PR shows what shrank | none | before 9 (G), best before F2 is built | open |
| 49 | A class for every shipped file | none | 8 (F2) | built, the owner lands it |
| 50 | Workflow versions from the template (#1609) | none | 8 (F2) | built, the owner lands it |
| 51 | Kit part and app part in shared files | 40, 42, 49, 52 | 8 (F2) | waits |
| 52 | Account module in core: decision and spec | none | 8 (F2) | done |
| 53 | Account list to core | 51, 52 | 8 (F2) | waits |
| 54 | The other account flows to core | 49, 53 | 8 (F2) | waits |
| 55 | The app knows its kit: `.kit/owned.json` and `check:kit` | 40, 51, 63 | 8 (F2) | waits |
| 56 | Landing floor of an app | 40, 55 | 8 (F2) | waits |
| 57 | App rules and skill extensions | 40, 42, 49 | 8 (F2) | waits |
| 58 | Kit migrations in an app | 55 | 8 (F2) | waits |
| 59 | `pnpm kit:update` with the proof from N to N+1 | 55, 57, 58 | 8 (F2) | waits |
| 60 | Notice of a new kit release | 55 | 8 (F2) | waits |
| 61 | Lessons from an app | 17, 55 | 8 (F2) | waits |
| 62 | One real update in a real repository | 54, 56, 59, 60, 61 | 8 (F2), before the first real app | waits |
| 63 | Release to the starter repository | 41, 50 | 8 (F2) | waits |
