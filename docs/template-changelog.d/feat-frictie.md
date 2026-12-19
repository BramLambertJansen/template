---
soort: toegevoegd
---

- `node scripts/kit/frictie.mjs [--branch <naam>]` prints in at most 15 lines the role-gate refusals of a branch per rule
  and role, the retries that went through after a refusal (candidates) and the refusals that occurred three times or more
  (stop rows), for the `## Retro` heading of a PR; it reads only the local metrics directory (spec `frictie`,
  `docs/operations/agent-doorloop.md` "Metingen lezen").
