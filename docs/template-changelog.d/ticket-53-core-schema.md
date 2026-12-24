---
kind: changed
---

- Core has its own generated schema, `src/core/api/db/schema.ts`, with the kit tables from `scripts/db/kit-tables.mjs`; `src/api/db/schema.ts` re-exports it and holds the other tables (spec account-module, ticket 53). Existing imports keep working. The layer and lint rules also cover the folders of the account module.

### When updating

- Run `pnpm db:generate` and commit `src/api/db/schema.ts`. `src/core/api/db/schema.ts` comes with the update and may not change: when it differs after generating, the app changed a table of the kit. Do not commit it, that is a lesson for the template.
- The generator refuses an app table with the export name of a kit table, and a row in `db/ids.json` for a column of a kit table.
- Hono is allowed only in `src/core/api/http` and `src/core/api/obs`, no longer in all of `src/core`.
