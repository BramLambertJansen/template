# Framework refactor: tickets

One file per ticket, numbered in dependency order (blockers first). The source is `../framework-refactor.md`
(§3 decisions, §4 order of work); that file wins on conflict. Made on 19 December 2026 with the `to-tickets` pattern
(Matt Pocock, MIT) and approved by the owner.

Work the frontier: any ticket whose blockers are all done. "Owner lands" marks an owner path (R-REPO-01, D25).

| # | Ticket | Blocked by | Step (§4) |
|---|---|---|---|
| 01 | Record the 19 December decisions | none | 1 |
| 02 | Owner PR 0 | none | 1 |
| 03 | Rule id on every refusal | none | 2 |
| 04 | `frictie.mjs` | 03 | 2 |
| 05 | Tokens per model | none | 2 |
| 06 | Retro heading from script numbers | 04, 05 | 2 |
| 07 | Starting measurements | 02, 06 | 3 |
| 08 | Floor list | none | 4 (pulled forward) |
| 09 | Merge without a prompt | 07, 08 | 4 |
| 10 | Kit scripts from a worktree | 07 | 4 |
| 11 | Fixed load | 07 | 4 |
| 12 | `pr:preflight` | 07 | 4 |
| 13 | Terse `pr:verify --watch` and `pr:log` | 07 | 4 |
| 14 | Hand-over with fixed headings and a ledger that survives compaction | 07 | 4 |
| 15 | GitHub route: measure again and `pr:create` | 07 | 4 |
| 16 | `pr:reply` in place of `pr:resolve` | 15 | 4 |
| 17 | `issue:leerpunt` | 15 | 4 |
| 18 | Hands-off cloud package: triage | 07 | 4 |
| 19 | B4 spike | 07 | 4 |
| 20 | Early CI job for new tests | 19 (go) | 4 |
| 21 | Docs-only CI lane | 07 | 4 |
| 22 | `Signals` block | 03 | 5 |
| 23 | Reviewer answers every signal | 22 | 5 |
| 24 | Floor PR, rest of stage C | 08 | 5 |
| 25 | Remove the English-conversion tooling (paused until stage H) | 23, 24, stage H | 9 |
| 26 | Remove shadow mode | 23, 24 | 6 |
| 27 | Remove the lesson-evidence bot | 23, 24 | 6 |
| 28 | Measurement set round 1 and developer comparison | 09–24, 26, 27 | 7 |
| 29 | Live lessons outside the plan | 28 | after 7 |
| 30 | Tool exploration: graphify once under D20 | 02 | 4 (alongside) |
| 31 | External sweep after measurement round 1 | 28 | after 7 |
| 32 | Floor scope: agent boundaries and data access | 08 | 5 (with 24) |
