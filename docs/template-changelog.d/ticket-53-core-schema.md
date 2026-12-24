---
kind: changed
---

- Core has its own generated schema, `src/core/api/db/schema.ts`, with the kit tables from `scripts/db/kit-tables.mjs`; `src/api/db/schema.ts` re-exports it and holds the other tables (spec account-module, ticket 53). Existing imports keep working. The layer and lint rules also cover the folders of the account module.

### When updating

- Run `pnpm db:generate` and commit both schema files. An app table with the export name of a kit table, or a change to a kit table, makes the generator or `check:snapshot` fail: that is a lesson for the template.
- Hono is allowed only in `src/core/api/http` and `src/core/api/obs`, no longer in all of `src/core`.
