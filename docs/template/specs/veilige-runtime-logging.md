---
status: approved
namespace: veilige-runtime-logging
---

# Safe logging during requests and background jobs

## Goal

A failed log call does not change the outcome of a request or background job. Two own warnings around
authentication and email change from now on log only checked fields. An unexpected database error in a request is logged with its SQLSTATE,
and a transaction that Postgres rolled back never counts as a success (ticket 35).

## Roles and who sees what

Administrators see the same request and job fields as before. The API keeps its status codes, error codes and responses.
A warning about the auth pool or delivery contains only the fixed label, the error class and, if any, a safe code.

### The SQLSTATE of a wrapped error

Drizzle wraps the error of the driver in `cause`, so `logUnexpectedError` now loses the SQLSTATE. One function in `src/core/api/http/safe-error-log.ts` looks for it in the
error and at most three causes deep; `errorClass` in `src/core/api/jobs/runner.ts` uses the same one, so the chain exists once.

- In `logUnexpectedError` the field stays `code`, and `errorClass` stays the class of the outermost error. A code of the outermost error (SQLSTATE, or the registry code of an `AppError`) wins; from a cause only
  a SQLSTATE counts.
- The job runner keeps its form `<class>:<SQLSTATE>` with the class of the error that carries the SQLSTATE, and still ignores registry codes.
- A SQLSTATE is five digits or capitals **with at least one digit**. Without that, driver codes such as `EPIPE` look like one; every SQLSTATE of Postgres has a digit. `ECONNRESET` stays dropped.
- Message, query, parameters, detail and stack of any error in the chain never reach the log (R-SEC-02).

### A commit that became a rollback

When a statement failed and the code caught that error, Postgres answers `commit` with the command `ROLLBACK`, without an error. `withUser` and `withJob` then reported success while nothing was stored.

- Both throw `CommitRolledBackError` (`src/core/api/db/commit.ts`, one helper for both) when the answer to `commit` is `ROLLBACK`. It has no `code`, so `translateDatabaseError` leaves it as it is. Only their own
  commit counts as the end of the transaction: when the work itself throws this error (from a nested call), the transaction is still open and is rolled back as usual.
- `withUser` reports `rolledBack`: the rollback is confirmed, so the route cleanup runs. That differs from a lost answer to `commit`, which stays `unknown`. The connection goes back to the pool.
- The separate transaction of the rate limit uses the same helper: the request fails before the work starts (fail closed).
- `withJob` throws, so the round fails and the runner logs one error line; the next round runs as usual.
- The test kit (`src/core/api/db/test-transaction.ts`) does not change: `release savepoint` in an aborted transaction already fails (25P02), with outcome `rolledBack`.

## Data changes (with grants)

n/a — no table or migration; only log calls in the API.

## Routes and error codes

n/a — no new API route or error code; status codes, error codes and responses stay the same (see Roles and
who sees what), except for a request whose commit became a rollback: 500 `INTERNAL_ERROR` instead of a false success.

## Integration

n/a — no external service; the delivery to the old email address stays unchanged, only the log call
around it changes (AC-4).

## Copy the shape of

n/a — no new resource; the existing filter `src/core/api/http/safe-error-log.ts` is reused (see
Reuse and UX).

## Reuse and UX

`src/core/api/http/safe-error-log.ts:59` filters unexpected errors. Use that filter for the two existing
warnings as well. The error line of a job stays JSON and keeps the SQLSTATE for a plain or wrapped database error.

## Acceptance criteria

- **veilige-runtime-logging/AC-1** — If the request log writer throws synchronously or returns a rejected promise,
  the middleware delivers the existing success or error response with the same status, body and request ID. The middleware
  does not wait for a promise of the logger, leaves no unhandled rejection behind and does not change the fields of the log line.
  Test: `src/core/api/obs/request-log-failure.test.ts`
- **veilige-runtime-logging/AC-2** — If the job log writer throws synchronously or returns a rejected promise,
  `startJobs` continues at the next interval and `stop()` succeeds. `runJobsOnce` completes. The runner does not wait for a
  promise of the logger and leaves no unhandled rejection behind. Invalid error metadata cannot end the loop either.
  With readable metadata `DatabaseError:<SQLSTATE>` stays visible, also for a wrapped database error, without an error message
  or free text in the error class. Test: `src/core/api/jobs/runner-log-failure.test.ts`
- **veilige-runtime-logging/AC-3** — The warning on a dropped idle auth connection gives only the fixed label,
  the error class and, if any, a safe code. A synchronous error or rejected promise of the log writer does not lead
  to an error from the pool listener or an unhandled rejection.
  Test: `src/core/api/auth/runtime-warning-log.test.ts`
- **veilige-runtime-logging/AC-4** — If the delivery to the old email address throws synchronously or its promise is rejected
  after the change has been confirmed, the confirmation stays successful. The warning contains only the fixed label, the
  error class and, if any, a safe code. A synchronous error or rejected promise of the log writer does not change that
  outcome and leaves no unhandled rejection behind. The confirmation does not wait for a promise of the log writer.
  Test: `src/core/api/auth/runtime-warning-log.test.ts`
- **veilige-runtime-logging/AC-5** — `logUnexpectedError` logs `code` `42883` for an error with that code one, two or three causes deep, with the class of the outermost error in `errorClass`; four
  deep, and with a cause that refers to itself, there is no `code`. `EPIPE` and `ECONNRESET` give no `code`, on the error itself and on a cause; an `AppError` keeps its own code with a SQLSTATE in its cause. The
  line holds no message, query or detail of any error in the chain, and a getter that throws does not make the function throw. A job with the `EPIPE` error logs only the class.
  Test: `src/core/api/http/safe-error-log-cause.test.ts`
- **veilige-runtime-logging/AC-6** — Given real Postgres and work that catches a failed statement and then returns, when `withUser` commits, then it throws `CommitRolledBackError`, the outcome is `rolledBack` exactly
  once, cleanup registered with `afterRollback` runs and `afterCommit` does not, and the same connection serves the next call. A row written before the failed statement is not there.
  Test: `test/data-path/transaction-outcomes.int.test.ts`
- **veilige-runtime-logging/AC-7** — The same work in a route gives HTTP 500 with only `{ code: 'INTERNAL_ERROR', requestId }`, and one log line with `errorClass` `CommitRolledBackError`.
  Test: `src/core/api/db/commit-rolled-back.test.ts`
- **veilige-runtime-logging/AC-8** — When the answer to the commit of the rate-limit count is `ROLLBACK`, then `withUser` throws and does not call the work. When the work itself throws `CommitRolledBackError`,
  `withUser` and `withJob` send a `rollback` before the connection goes back to the pool. Test: `src/core/api/db/commit-rolled-back.test.ts`
- **veilige-runtime-logging/AC-9** — Given real Postgres and a job that catches a failed statement and then returns, then `withJob` throws `CommitRolledBackError` instead of `{ ran: true }`, the advisory lock is
  free and the same connection serves the next call. Test: `test/jobs/commit-rolled-back.int.test.ts`

## Edge cases

n/a — the edge cases (synchronous error, rejected promise, invalid error metadata, wrapped database error, caught
database error) are per AC in the acceptance criteria.

## Also affects

The log calls in `src/core/api/obs/request-log.ts:58`, `src/core/api/jobs/runner.ts:44`, `src/core/api/auth/auth.ts:34`
and `src/core/api/auth/profile.ts:156`. The last two are critical paths. The warning uses the existing filter.

Ticket 35 (AC-5 to AC-9), risk work, in the same PR as the migration of spec [rollenregister](rollenregister.md):

- `src/core/api/http/safe-error-log.ts`, `src/core/api/jobs/runner.ts`, `src/core/api/db/with-user.ts`, `src/core/api/db/with-job.ts`, `src/core/api/db/commit.ts`.
- `docs/framework.md` R-SEC-02 with its copy in `.claude/rules/api.md` (only the SQLSTATE of a cause, nothing else of it); `docs/operations/database-error-logging.md` (the same) and
  `docs/operations/transaction-outcomes.md` (the row `rolledBack`: also when Postgres answers COMMIT with ROLLBACK).
- Changelog fragment with "Bij een update": a handler or job that catches a database error and goes on now fails visibly; let the error through instead (R-DB-04).
- No existing assertion changes: the fake clients in the unit tests answer `commit` without a command, and only `ROLLBACK` counts as a rollback.

## Out of scope

Other log calls than those under Also affects; the fields of the log lines stay the same (AC-1). The own transactions in `src/core/api/auth` (`end-open-access.ts`, `purge.ts`,
`revoke-invitation.ts`): they catch no error between two statements, so their commit cannot become a rollback.

## Test plan

Unit tests inject log and delivery errors and use mocked timers for the job loop. The existing server and
auth tests keep applying. Follow the existing CI for the real stack.

AC-6 and AC-9 run against real Postgres; AC-7 and AC-8 use the fake client of `src/core/api/db/with-user-outcome.test.ts` with `command: 'ROLLBACK'` as the answer to `commit`.

## Open questions

- **OV-1** — Does a commit that became a rollback count as `rolledBack` or `unknown`? Recommendation: `rolledBack`; Postgres confirms it, and with `unknown` the cleanup would not run.
