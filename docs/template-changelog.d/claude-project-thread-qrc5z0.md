---
kind: changed
---

- The floor list has two more outcomes, `agent-boundaries` and `data-access`, and `pnpm check:floor` accepts a base
  with only the first eight (specs `floor-list`, `floor-gate`; `.kit/floor.json`, `scripts/kit/floor.mjs`,
  `scripts/kit/floor-gate.mjs`).

### Bij een update

- `.kit/floor.json` needs all ten outcomes: on a conflict keep `agent-boundaries` and `data-access`. A branch or worktree
  with the old scripts refuses the new list until `main` is merged into it.
