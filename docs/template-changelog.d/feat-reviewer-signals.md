---
soort: gewijzigd
---

- The `reviewer` agent answers every non-zero line of the `## Signals` block with `Omzeiling: geen` or
  `signal file:line` (new step 7 in `.claude/agents/reviewer.md`); a real circumvention stays a blocking finding until
  the owner approves it in a PR comment or review, and only then the main session runs `pnpm pr:merge`. The manual
  evasion list (the `testChangeRisk` bullet) leaves `docs/operations/review-checklists.md`, which gets one signals line;
  the block does not replace the review (spec `reviewer-signals`, ticket 23).
