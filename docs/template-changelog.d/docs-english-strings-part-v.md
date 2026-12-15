---
soort: gewijzigd
---

- The messages of the setup, runner and CI scripts (`scripts/*.sh`, `scripts/*.mjs`, `scripts/db/`), the ESLint and
  dependency-cruiser rule messages, the workflow annotations and the Renovate descriptions are English (spec
  `english-conversion-strings`, part V). Names, flags, keys and paths keep their Dutch form until phases 7 and 8. The
  session-start hook reads the doctor's stack line in English and in Dutch.

### Bij een update

- `pnpm db:generate` writes the header of `src/api/db/schema.ts` in English; the first regeneration after this update
  changes that one line. `check:snapshot` asks for it: run `pnpm db:generate` (or, in a cloud session, the cloud route of
  `docs/operations/agent-doorloop.md`) and commit the result.
