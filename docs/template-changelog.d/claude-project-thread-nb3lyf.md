---
kind: changed
---

- The nine temporary allow rules of 17 December 2026 are gone from `.claude/settings.json` (D25), among them the one on
  `gh api …/pulls*` that also let writes through without a prompt. `test/rails/claude-sandbox-werkstraat.test.ts` keeps them out.
