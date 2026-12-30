---
name: migration
description: Write a database migration with RLS, grants, policies and pgTAP tests, and regenerate the schema. Only with an approved spec (ultra) or a reviewed brief (full).
---

# Migration

Read [`.claude/repo.md`](../../repo.md), the repo file, first, together with your other first reads: it says what holds in this repository.

First: on ultra a spec with status `approved`, on full a brief; both reviewed, without an open blocking finding. A new or changed table, column, policy, grant, view or function, and a change to existing rows, is always ultra: tester first, the owner lands it. Full is only what leaves all of these alone, such as an index. In doubt: "Routes" in the repo file.

The schema of now is in `db/schema.snapshot.sql`; what else exists: "Facts" in the repo file. A new resource with an owner per row starts with `pnpm new:resource <name> --roles <roles>` (main session only): it writes the migration with the table pattern (`docs/golden-path.md`, "Start with `pnpm new:resource`").

1. **The file.** `db/migrations/<timestamp>_<name>.sql`, with a timestamp later than every existing one (`pnpm check:migrations`). A committed migration never changes: make a new one. Only your own that is not yet merged gets a later timestamp when `main` got a later migration meanwhile. A migration that a kit release brings keeps its name and content, also when it is older than yours. One new migration per PR, with at most one new owner table: fields and their column grants go into the generated one as long as it is not committed. Never create a role. Names that start with `kit_` and versions that end in 60 to 99 are the kit's. In an app use neither, and make no object under a name the kit has (`scripts/kit/kit-names.json`). In the kit every new name starts with `kit_`, and the last two digits of the timestamp become 60, or the next free number up to 99.
2. **Tables.** RLS enabled and forced, explicit grants in the same migration, policies with `(select app.current_user_id())`. No function of a provider, such as `auth.uid()`.
3. **Functions.** Every new function in `public` or `app`, also a trigger function, gets a line with its class (`client`, `intern`, `auth` or `job`) in `db/tests/functions.sql`, or in an app a row in `db/tests/app/functions.psql`; the test checks the grants of that class. `security definer` only with `set search_path = ''`, fully qualified names and owner `app_definer` (`pnpm check:secdef`).
4. **Tests.** pgTAP per policy in `db/tests/`, with an assert whose description starts with the policy name (`'<name>: …'`); `pnpm test:db` asks for it. Start the file as `db/tests/files.sql` does: `begin;`, `set search_path = tap, public;`, `select plan(<n>);`. In an app the kit files in `db/tests` are not edited: its function rows, security exceptions, insert and delete probes and tables with a period are rows in the `.psql` files of `db/tests/app/`, with literal values only.
5. **What comes with it.** Every new table gets a row in `app.retention`: set `no force`, insert only that row, set `force`. Beyond that RLS is never turned off or unforced. A foreign key to `better_auth."user"` has `on delete cascade` or `set null`. A view names everything with its schema, is never materialized and has `security_invoker = true`; where that cannot be, `security_barrier`, an `app.` function as actor filter and owner `app_definer`.
6. **A queue table** (skill `new-route` says when). Copy `db/migrations/20261127120000_files.sql`: `app.file_deletions`, filled by a trigger with `on conflict do nothing`. The key is one the database makes from the row id, as `storage_key` in `public.files`: never from input, and without a column grant. Only for work that happens once per key; otherwise stop and ask. And `db/migrations/20261202120000_file_deletion_jobs.sql`: claim with `for update skip locked` and an end time, remove the row after success. No grant to `app_authenticated`; the claim and the finish function have class `job` and also stand in the list of job functions in `db/tests/functions.sql` (in an app: class `job` in `db/tests/app/functions.psql`), the trigger function gets a line of its own.
7. **Generate.** `pnpm db:generate` writes `db/schema.snapshot.sql`, `src/core/api/db/schema.ts` and `src/api/db/schema.ts`; never by hand. A new id column goes in `db/ids.json`. No database here: `docs/golden-path.md`, step 3.
8. **Proof.** `pnpm check:secdef`, `pnpm check:migrations`, `pnpm test:db` and `pnpm check:snapshot`.

## Sources

`backend-design`. Licences: `plugins/THIRD-PARTY-NOTICES.md`.
