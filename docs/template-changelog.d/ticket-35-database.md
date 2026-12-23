---
soort: opgelost
---

- A blocked or deactivated account is no admin in the database, and the account functions check their actor again after
  the last-admin lock (spec `rollenregister`, AC-18 to AC-22;
  `db/migrations/20261223120000_admin_recheck.sql`).
- `withUser` and `withJob` no longer report success when Postgres answers the commit with a rollback, and the log of an
  unexpected database error holds its SQLSTATE again (spec `veilige-runtime-logging`, AC-5 to AC-9;
  `src/core/api/db/commit.ts`, `src/core/api/http/safe-error-log.ts`).

### Bij een update

- Run the migration `20261223120000_admin_recheck.sql`. `app.is_mfa_admin()` is now false for a blocked or deactivated
  account, also in policies and functions of the app that call it.
- The loser of a race between two admins, who is blocked, deactivated or demoted by then, gets `FORBIDDEN` instead of
  `LAST_ADMIN`.
- A handler or job that catches a database error and goes on now fails visibly with `CommitRolledBackError`; let the
  error through instead (R-DB-04).
