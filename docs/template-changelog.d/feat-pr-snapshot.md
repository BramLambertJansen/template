---
soort: toegevoegd
---

- `pnpm pr:snapshot <nr>` fetches the generated schema files (`db/schema.snapshot.sql`, `src/api/db/schema.ts`) from the red
  `gate:slow (check:snapshot)` job log without a permission prompt, for a cloud session without docker. It shares its logic with
  `pnpm db:generate --van-pr <nr>` (`scripts/kit/snapshot-van-ci.mjs`), which keeps working but still asks because
  `db:generate` starts docker. The role gate treats it like `pnpm pr:log`: only the main session, only exactly this form, only
  with scripts, rails and host files equal to the anchor (ADR 0102). The cloud-route messages and `agent-doorloop.md`
  ("Migratie in de cloud") now point to it.
