# 77: A sharper reviewer

**What to build:** the reviewer finds more real defects and reports fewer doubtful ones, and findings are handled in one fixed way.

**Blocked by:** 29 and 74

**Lands:** the owner (`.claude/agents/reviewer.md` is a floor agent, `docs/operations/review-checklists.md`)

**Status:** built, the owner lands it (spec `docs/template/specs/sharper-reviewer.md`)

**Source:** `../skills-plugin.md` §3 (Agents); pr-review-toolkit `code-reviewer`, `silent-failure-hunter`, `pr-test-analyzer`; supermatt `code-review`, `fix-findings`; ticket 19

- [x] `reviewer.md` is full (3,898 of 3,900 bytes). Make room first: the UX part becomes a file of its own that the reviewer reads only when a screen changes (`review-checklists.md` is full too). No check is lost, shown line by line
- [x] A finding carries how sure the reviewer is; an unsure one is reported as a question, never dropped in silence
- [x] One pass with the question "how does this break", next to rules and brief or spec
- [x] On ultra two extra readers, read-only and apart from the reviewer: swallowed errors, and tests that prove nothing. Their findings go to the reviewer, who still gives the verdict (R-ROLE-05)
- [x] Findings get one line each when they are handled: fixed, partly or not, with the cause. Fix the cause, nothing beside it
- [x] Trial set: the five test defects of run 3 and past blocking findings, put back in a small diff, plus one clean diff that must stay without a blocking finding
- [x] Credit: when the agent takes text of a source, decide here how it is named; `plugins/sources.json` only knows skills (spec skill-size-credit). Decided: ideas only, no text taken, named in `.claude/review/README.md`
- [x] The starter's reviewer gets the same text (ticket 74)
