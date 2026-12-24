---
soort: gewijzigd
---

- The skill `opleveren` is now `deliver`, for the template and every app: a short core with the order, the stop rules and what counts as green, and separate files for
  the PR and CI, landing, cleanup and lessons, read only when needed (`.claude/skills/deliver/`). An app has its own four files with its own commands and landing rules.
- Every PR has a proof block under `## Evidence`: what was checked, with the output that shows it, and what was not checked and why.
- `pnpm ratchet` refuses the old name of a renamed skill in living texts and names the new one (channel `old-skills`, rows of kind `skill` in `.kit/rename-map.json`).

### Bij een update

- An app that names the skill `opleveren` in its own texts changes that to `deliver`.
