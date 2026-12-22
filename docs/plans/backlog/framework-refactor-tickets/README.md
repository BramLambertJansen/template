# Framework refactor: tickets

One file per ticket, numbered in dependency order (blockers first). The source is `../framework-refactor.md`
(§3 decisions, §4 order of work); that file wins on conflict. Made on 19 December 2026 with the `to-tickets` pattern
(Matt Pocock, MIT) and approved by the owner.

Work the frontier: any ticket whose blockers are all done. "Owner lands" marks an owner path (R-REPO-01, D25).
The status column gives the frontier; in a finished ticket a box may still be unticked.

Tickets 33 to 45 come from the review of 22 December 2026 and are files here at the owner's request; other new work is
filed as an issue (D37). Order now: 33 and 36 first, then 11, 38 and 14 (part C) towards round 1; 34, 35, 37, 39, 41 and
45 alongside; 40 before stage F, 43 before stage G. Stage F gets its tickets after round 1, because the results change them.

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
| 09 | Merge without a prompt | 07, 08; `ask` rule also 37 | 4 | part done, `ask` rule open |
| 10 | Kit scripts from a worktree | 07 | 4 | done |
| 11 | Fixed load | 07 | 4 | **open, first for round 1** |
| 12 | `pr:preflight` | 07 | 4 | done |
| 13 | Terse `pr:verify --watch` and `pr:log` | 07 | 4 | done |
| 14 | Hand-over with fixed headings and a ledger that survives compaction | 07 | 4 | A done, B nearly, C open |
| 15 | GitHub route: measure again and `pr:create` | 07 | 4 | done |
| 16 | `pr:reply` in place of `pr:resolve` | 15 | 4 | open |
| 17 | `issue:leerpunt` | 15 | 4 | open |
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
| 28 | Measurement set round 1 and developer comparison | 11, 14 (C), 38; built: 13, 19–24, 26, 27 | 7 | waits |
| 29 | Live lessons outside the plan | 28 | after 7 | waits |
| 30 | Tool exploration: graphify once under D20 | 02 | 4 (alongside) | open |
| 31 | External sweep after measurement round 1 | 28 | after 7 | waits |
| 32 | Floor scope: agent boundaries and data access | 08 | 5 (with 24) | built (#1621, #1623); a temporary exception left |
| 33 | Second factor and account recovery | none | now, apart from the refactor | open |
| 34 | Small fixes in the web app | none | now, apart from the refactor | open |
| 35 | Hardening of the API and the database | none | now, apart from the refactor | open |
| 36 | What changes on 1 January 2027 | none; **deadline 1 January** | now | open |
| 37 | Reviewer verdict and text from outsiders | none | 4 | open |
| 38 | No prompt for following a PR | none | 4, before 28 | **open, owner chooses** |
| 39 | The instruments count the right thing | none | 4, best before 28 | open |
| 40 | Gaps in the floor list | none | 5, before F and G | open |
| 41 | Starter proof | none | alongside 7 | open |
| 42 | Canary | 28, 41 | 7 | waits |
| 43 | Close two holes in the guard tests | none | before 9 (G) | open |
| 44 | Gate before the first production data | stage E (build) | before production data | owner decisions open |
| 45 | Housekeeping | none | alongside | open |
