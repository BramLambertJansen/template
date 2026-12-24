# 85: A check for migrations that hurt a full database

**What to build:** a migration that locks or loses data in a filled database turns red, instead of relying on what an agent remembers.

**Blocked by:** None

**Lands:** the owner (`scripts/**`). Ultra: data loss

**Status:** built, the owner lands it (spec `migration-safety`)

**Source:** `../skills-plugin.md` §3 (Checks, not skills); backend-design `migration-safety`; R-DB-07; roadmap (squawk, parked)

- [x] First choose: extend `check-migrations.mjs`, or `squawk`, which is a new tool and needs the owner's approval. The extension is the default.
      Chosen: the extension (Bram, 23 December 2026)
- [x] Refused without a reason in the migration: an index on an existing table without `concurrently`, a constraint without `not valid`, dropping or renaming a column or table,
      filling existing rows in the same migration as the change
- [x] A table made in the same migration is free of these rules. Look first at how dbmate runs a migration in a transaction, because `concurrently` cannot run in one
- [x] Migrations already on `main` stay as they are; a test per rule, both sides
- [x] The starter gets the check
