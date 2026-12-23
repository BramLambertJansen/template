# 29: Live lessons outside the plan

**What to build:** the open lessons that the plan does not cover are each fixed in the lowest form that holds (check,
recipe or skill line), per P7.

**Blocked by:** None

**Lands:** per lesson

**Status:** built; the owner lands the PR and decides on #1208 and #1536

**Source:** lessons #1102, #1103, #1145, #1208 and #1536 (open). #1101 and #1181 are closed. Pattern: Pocock `triage` (sorting and briefs only). #1252 waits
for stage G (cleanup candidate 8).

**Done ahead of 28** (owner, 22 December 2026): #1100 and #1367, together with #1237 from ticket 25.

- [x] One line per lesson at most: form, place, proving test. A lesson that no longer shows up without a change gets no text (ADR 0107 point 4):

  | Lesson | Outcome | Evidence |
  |---|---|---|
  | #1102 | line "Tests that change" in the skill `spec` (ticket 67); closed | #1676 |
  | #1103 | line "Layers" in the skill `spec` (ticket 67); closed | #1676 |
  | #1145 | one line in step 6 of the skill `spec`, read by writer and reviewer | `test/rails/spec-skill-completeness.test.ts`; baseline without 0/3, with 3/3 |
  | #1208 | no text | baseline without 3/3: the spec review already names a pure addition, removal or reordering |
  | #1536 | no text, no lint rule: many tests read text files for a good reason | baseline without 3/3: the developer already reads the syntax tree |

- [ ] The owner decides on #1208 and #1536: close as outdated, or keep open
- [ ] #1145 closed by the landing PR with its evidence per the lesson rules (ADR 0078)
