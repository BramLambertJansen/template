---
name: migratie
description: Write a database migration with RLS, grants, policies and pgTAP tests, and regenerate the schema. Only with an approved spec (ultra) or a reviewed brief (full).
allowed-tools: Bash(node scripts/kit/feiten.mjs *)
---

# Migration

First: on ultra a spec with `status: goedgekeurd`, on full a brief, reviewed without open blocking findings (R-WORK-07). A new or changed table, column, policy, grant, view or
function and a migration on existing rows are ultra, so they always have a spec; full is only what leaves all of these alone, such as an index. You never change a committed
migration; make a new one (the role gate refuses it too).

Facts now:

!`node scripts/kit/feiten.mjs migraties`

A new resource with an owner per row starts with `pnpm new:resource <naam> --rollen …` (main session): it writes the
migration with the table pattern. In the route "Spec met bouw" a PR holds at most one new migration, with exactly one
owner table (`docs/operations/agent-doorloop.md`): the fields and their column grants go into that generated migration as long as it
is not yet committed. Other SQL forms (functions, views, roles, extra tables) are ultra: in an app first a
decision PR (R-WORK-04, R-WORK-05).

Rules (AGENTS.md, `.claude/rules/database.md`):
1. `db/migrations/<tijdstempel>_<naam>.sql`; never create roles. The timestamp is later than that of every existing migration (`check:migrations`); if it clashes because main got a later migration in the meantime, renew the timestamp of your own migration that is not yet merged.
2. Every table: RLS on and forced, explicit grants in the same migration. Policies with `(select app.current_user_id())`.
3. Every new function in `public` or `app` (also invoker and trigger functions) gets a line in the catalogue in `db/tests/functies.sql`, with a class (`client`, `intern`, `auth` or `job`; the test checks the grants that belong to that class, R-DB-11). `security definer` only with `set search_path = ''`, fully qualified names and owner `app_definer` (`pnpm check:secdef`).
4. pgTAP per policy in `db/tests/`, with an assert whose description starts with the policy name (`'<naam>: …'`): check-policies in `pnpm test:db` demands that. Every pgTAP file has the shape of R-TEST-05 (`pnpm ratchet`).
5. Every new table in `public` or `app` gets a row in `app.retention`, only in the form of the exception in R-DB-17 (`no force` → insert only that row → `force`); beyond that you never turn RLS off or undo its forcing. An FK to `better_auth."user"` has `on delete cascade` or `set null` (R-DB-14); a view follows R-DB-10. Details and the rest: `.claude/rules/database.md`.
6. `pnpm db:generate` for `db/schema.snapshot.sql` and `src/api/db/schema.ts` (generated; never by hand). Without docker, for example in a cloud session: commit and push the migration, wait for the red `gate:slow (check:snapshot)` and then run `pnpm pr:snapshot <nr>`. That fetches both files with a sha256 check from the job log (`docs/operations/agent-doorloop.md`, "Migratie in de cloud"). New id column: `db/ids.json`.
7. Proof: `pnpm check:secdef`, `pnpm check:migrations`, `pnpm test:db` and `pnpm check:snapshot` (or `pnpm gate:slow`).
