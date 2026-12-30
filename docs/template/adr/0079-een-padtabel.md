# 0079 — One path table for write level and decision

Status: accepted

Revised: 2026-11-12 (#692): by ADR 0089 point 3, in the template partly: point 4, "every ADR is `besluit-pr`" means owner merge there, no separate PR; stays: the path table as the only definition of critical
Revised: 2026-11-12 (#696): by ADR 0089 points 3 and 5, the previous line lapses: point 3, `CODEOWNERS` is derived from every path with a decision other than `agent`, not from `schrijven`; point 4, "every ADR is `besluit-pr`" becomes: every ADR has the owner as code owner; `docs/template/**` gets decision `eigenaar`
Revised: 2026-11-16 (#748): points 1 and 3, in an app the optional `.claude/gates.app.json` supplements the table (only add or tighten, no `altijdVragen` and no `agent`, no glob from `gates.json`); the readers merge with strictest wins; the floor counts eight paths, with `.claude/gates.app.json`
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-30: by [0116](0116-english-as-repository-language.md), phase 9: the keys and values are English (`paths`, `write`, `decision`) and a closed list; point 6, the old shape with lists instead of the table is an error in every reader, also in hooks and scripts (owner, spec `english-conversion-contract`, D10)

Changes [0045](0045-railwerk.md) points 1, 7 and 9 (the lists become columns, the fallback for a missing list
lapses), [0046](0046-werkstraat-en-beslisroute.md) points 27 and 28 (`voorReview` and the source of CODEOWNERS come from the
path table), [0062](0062-spec-en-bouw-in-een-pr.md) point 2 (the critical paths come from the path table) and
[0069](0069-agent-merge-niet-kritiek.md) point 1 (`agentMerge.toegestaan` and `agentMerge.kritiek` become the column `besluit`).
Threshold: A4. Worked out in: [spec](../specs/padtabel.md). Trigger: question from the owner on 4 November 2026 ("Staan er zaken
in het framework die te complex zijn opgezet?"), finding A and B.

## Context

How heavily a path is protected is stated in six places: in `.claude/gates.json` `gates`, `voorReview`, `altijdVragen`,
`agentMerge.toegestaan` and `agentMerge.kritiek`, and in code the list `KRITIEK` in `scripts/kit/lane.mjs`. An agent must weigh six
lists for one path; `check-docs` keeps them together with mirror rules. There are three definitions of "critical":
R-WORK-05 and `lane.mjs` (decision PR) and `agentMerge.kritiek` (only: the owner merges).

Finding B: `.claude/decisions.json` holds besides `requiredChecks` 26 records that since ADR 0063 point 5 give nothing (R-WORK-24).

## Decision

1. **One table.** `.claude/gates.json` gets `paden`: per glob `schrijven` (`gate`, `voorReview`, `altijdVragen`;
   missing = free) and `besluit` (`agent`, `eigenaar`, `besluit-pr`; missing = owner). Per column the strictest
   value over all matching globs wins; the order does not matter. A path without a matching glob is free and owner.
2. **Everything is derived**, by one function in `rails/hooks/lib/`, for role gate, diff-guard, lane, agent-merge, `pr:merge`
   and `check-docs`. Critical is `besluit-pr` or `schrijven: altijdVragen`; agent-mergeable (path part) is only strictest
   decision `agent` with write free. `KRITIEK` disappears from `lane.mjs`. In the new form no fallback for a
   missing list exists any more: an empty list is empty. The structural safety nets in code stay.
3. **Coherence instead of mirror.** `check-docs` demands: `altijdVragen` ⇒ `besluit-pr`; write ≥ `gate` ⇒ decision not
   `agent`; a fixed floor (among others `.claude/gates.json` itself is `altijdVragen` and `besluit-pr`); no duplicate or unknown
   key and no unknown value. The mirrors to CODEOWNERS and the Edit `ask` stay, and the write access of the roles
   is tested against the derived gates. On reading an unreadable row counts as the strictest level.
4. **One definition of critical.** R-WORK-05 refers to the path table plus the content rules from 0062 point 2 that are not a path
   (migrations). "Only the owner merges" is called `besluit: eigenaar`. Every ADR is `besluit-pr`. The mode
   `merge: "niet-kritiek"` keeps existing and means: the main session may merge what is `agent` according to the path table.
5. **Nothing gets looser.** A permanent test demands per path that the table is at least as strict as the recorded lists of
   main 30cc352 with the old `KRITIEK`.
6. **Transition.** Readers in hooks and scripts accept the old form (without `paden`) and the new one; both at once fails closed.
   `check-docs` reports the old form as red, with a migration message.
7. **Read the level, do not weigh it:** `node scripts/kit/feiten.mjs pad <pad>`.
8. **Registry without dead records (B).** `.claude/decisions.json` keeps only `version` and `requiredChecks`; the reader
   also accepts an old registry with records.
9. **Fallback.** If one path turns out to be judged more loosely than before the build PR, the build PR goes back. The owner decides.

## Alternatives

- **Tightening mirror rules.** Keeps six places and three meanings of critical.
- **Ordered rules, first match wins.** A moved rule silently makes a path looser; strictest-wins does not.
- **Keeping `KRITIEK` in code.** A second source that an app does not see or extend.
- **Leaving old lists as a generated copy.** Brings back the double source.

## Consequences

- One place per path; a new protected path is one row. The mirror rules between the lists lapse.
- Old code that reads `gates.json` or `decisions.json` from main after the merge fails closed (old readers throw without `gates` or
  `decisions`) until the branch is based on main.
- Existing tests that read or compose the raw form, or test a lapsed rule, change; the list is in the
  spec. The merge of this decision PR is the owner approval for that (R-TEST-02).
- `docs/adr/**` also becomes explicitly `besluit-pr` for lane and agent-merge; ADRs were already closed there.
