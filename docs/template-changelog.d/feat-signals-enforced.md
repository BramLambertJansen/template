---
kind: added
---

- The answers to the `## Signals` block of the review package are enforced (spec `signal-answers`): the reviewer's
  SubagentStop gate blocks a report that leaves a non-zero line unanswered and records the counts per stop, `## Retro`
  gets a `Signals:` line, the PR template gets a `## Signals` section, and `pnpm pr:merge` refuses a PR whose description
  leaves a non-zero line unanswered or holds a circumvention without the owner's approving review on the head. New
  answer word `Circumvention: none` next to `Omzeiling: geen` (`reviewReport`, `rails/hooks/lib/bilingual.mjs`).
