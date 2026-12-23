---
name: migration
description: Write a database migration with RLS, grants, policies and pgTAP tests, and regenerate the schema. Only with an approved spec (ultra) or a reviewed brief (full).
---

# Migration

First: on ultra a spec with `status: approved`, on full a brief, reviewed without open blocking findings. A new or changed table, column, policy, grant, view or function and a migration on existing rows are ultra; full is only what leaves all of these alone, such as an index. Never change a committed migration; make a new one. Read `db/schema.snapshot.sql` for the current schema.

1. `db/migrations/<timestamp>_<name>.sql`, timestamp later than every existing migration (`pnpm check:migrations`). Never create roles. A new resource with an owner per row: `pnpm new:resource <name> --roles ...` writes the table pattern.
2. Every table: RLS enabled and forced, explicit grants in the same migration, policies with `(select app.current_user_id())`. No provider functions such as `auth.uid()`.
3. Every new function in `public` or `app` gets a line in the catalogue `db/tests/functies.sql` with its class. `security definer` only with `set search_path = ''`, fully qualified names and owner `app_definer` (`pnpm check:secdef`).
4. pgTAP per policy in `db/tests/`, with an assert whose description starts with the policy name (`'<name>: ...'`); `pnpm test:db` checks that.
5. Every new table gets a row in `app.retention` (set `no force`, insert only that row, set `force`; RLS is never otherwise turned off). An FK to `better_auth."user"` uses `on delete cascade` or `set null`.
6. `pnpm db:generate` writes `db/schema.snapshot.sql` and `src/api/db/schema.ts`; never edit them by hand. A new id column goes in `db/ids.json`.
7. Proof: `pnpm check:secdef`, `pnpm check:migrations`, `pnpm test:db`, `pnpm check:snapshot`.

A migration is ultra when it touches auth, permissions, RLS, money or existing rows: tester first, the owner reviews and lands it in the GitHub UI.
