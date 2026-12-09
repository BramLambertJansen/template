---
soort: opgelost
---

- The reviewer agent (`.claude/agents/reviewer.md`) reads the review package `.reviewpakket/<branch>-<sha>.md` whose
  path the task gives; the main session makes it with `node scripts/kit/reviewpakket.mjs`, the reviewer does not run
  the script (R-WORK-11, `docs/operations/agent-doorloop.md`).
