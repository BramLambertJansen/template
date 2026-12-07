# Background jobs: operation and recovery

Runbook for ADR 0050 and the spec [achtergrondtaken](../template/specs/achtergrondtaken.md). The runner runs in the API process
(`startJobs`, `src/core/api/jobs/`); each batch is one transaction with an advisory lock (`JOB_LOCK_NAMESPACE`, job number),
so with more instances at most one batch of a job runs at a time. Core jobs (`CORE_JOB_KEYS`,
`src/core/api/jobs/lock.ts`): `core.purge_auth` (number 1, `purgeExpired()` as `auth_service`) and `core.purge` (number 2,
`app.purge_expired` as `app_jobs`), every minute (`JOBS_INTERVAL_SECONDS`), the first round right after the start; and
`core.mail` (number 3, the mail outbox as `app_jobs`, every 5 s (`MAIL_JOBS_INTERVAL_SECONDS`); runbook [mail-outbox](mail-outbox.md)). Jobs of the app
have a number from 100 up and are preferably named `app.<naam>`; how to add one is in the golden path,
"Adding a background job" (`docs/gouden-pad.md`).

`src/api/server.ts` passes the app's jobs (numbers from 100 up) as `jobs` to `runServer`: a list, or a function that
receives `{ files }` (the `FileService` of `composeFiles`, the same as `buildApp`; `src/core/api/server/compose.ts`,
`ServerConfig.jobs`). The template registers `files.delete-blobs` (number 100, `src/api/jobs/files.ts`) only if
`files.available`: per batch it claims at most `FILE_DELETION_BATCH` keys from `app.file_deletions` that have been in the queue for at least
`FILE_LIMITS.uploadUrlTtlSeconds + FILE_DELETION_MARGIN_SECONDS` (`app.claim_file_deletions`; the sum from
`deletionMinAgeSeconds`, at startup at most `MAX_FILE_URL_TTL_SECONDS`, files/AC-32), deletes the objects outside the transaction
and finishes each successful delete with `app.finish_file_deletion` (`db/migrations/20261202120000_file_deletion_jobs.sql`).

## What the log shows

On a successful round the runner itself logs nothing. Jobs may log their own events. On a failed round
the runner tries to write one JSON line to stdout:
`{"time":"…","job":"core.purge","outcome":"error","durationMs":12,"errorClass":"DatabaseError:57014"}`. `errorClass` is the
class of the error and, for a database error, the SQLSTATE. Error messages, SQL and addresses are left out. The runner catches
log errors of the runner and the jobs and does not wait for the log writer (`src/core/api/jobs/runner.ts:44`).

| `errorClass` | Meaning | Recovery |
|---|---|---|
| `DatabaseError:28P01` or a connection error | `app_jobs` (or `auth_service` for `core.purge_auth`) cannot log in | compare the password and `JOBS_DATABASE_URL` (`docs/operations/rollen.md`, "Rotating a secret") |
| `DatabaseError:57014` | a batch ran longer than `statement_timeout` (5 s) | rolls back; the next round tries again. If it persists: measure the table, consider an index (spec OV-D2) |
| `DatabaseError:42501` | privileges are missing (e.g. `execute` on a `job` function) | migrations run? `pnpm test:db` locally: function catalogue and invariants |
| `DatabaseError:22023` | `app.purge_expired` refuses the table (no or wrong row in `app.retention`) | repair the row in the retention list with a migration |
| `AppError` at `files.delete-blobs` | a delete at the storage failed (`STORAGE_UNAVAILABLE`) | the row stays; after the lease (`FILE_DELETION_CLAIM_SECONDS`, 10 min) a new attempt follows. `attempts` in `app.file_deletions` counts the attempts; if it keeps rising: check the reachability and permissions of the bucket |
| `DatabaseError:42883` | a function does not exist (migrations not run) | migrate |

## Recovery per situation

- **The process stops or crashes in the middle of a batch.** The transaction rolls back and the lock is released with the connection. The next
  round (on this or another instance) does the batch again; purging is idempotent. Nothing to do.
- **SIGTERM during a batch.** The runner stops together with the drain of running requests: it starts no new round or
  batch and waits for the running one. Then the pools close. All of it falls within one `SHUTDOWN_TIMEOUT_MS`
  (`src/core/api/http/serve.ts`, `stopOnce`); if the batch hangs until the deadline, the pools close anyway, stopping fails
  with `bronnen niet gesloten binnen <n> ms` and the batch rolls back when the process ends (see above).
- **The server does not start: the startup check fails.** Before starting, the server connects once as `app_jobs` (ADR 0049
  point 3). Check that the role exists, has `connect` and that `JOBS_DATABASE_URL` holds the credentials of `app_jobs` (not of
  another role). Readiness (`GET /api/ready`) does not depend on this. If this check or opening the listening port fails,
  the server tries to close both the regular database pools and the auth pool. An error while closing appears
  separately in the log. The process passes on the earlier startup error.
- **One table fails in `core.purge`.** The other tables are still purged in the same round; then the runner logs the
  first error. Recover according to the table above.
- **Purging falls behind** (more than `MAX_PURGE_BATCHES_PER_ROUND` × `MAX_PURGE_BATCH` expired rows per table). Each round
  purges at most 100 × 1000 rows per table; the rest follows by itself in the next rounds.
- **A lock stays held.** A transaction-level advisory lock lives only as long as the transaction: find the backend in `pg_locks`
  (`locktype = 'advisory'`, `classid = 1785684595`) and terminate it only if it really hangs
  (`pg_terminate_backend`); the job continues in the next round.
- **A host that scales to zero.** The runner does not run then. An adapter in `deploy/<host>/` calls
  `runJobsOnce()` on the host's cron (ADR 0050 point 7, outside the template).
