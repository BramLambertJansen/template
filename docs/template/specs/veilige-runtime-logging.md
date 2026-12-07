---
status: approved
namespace: veilige-runtime-logging
---

# Safe logging during requests and background jobs

## Goal

A failed log call does not change the outcome of a request or background job. Two own warnings around
authentication and email change from now on log only checked fields.

## Roles and who sees what

Administrators see the same request and job fields as before. The API keeps its status codes, error codes and responses.
A warning about the auth pool or delivery contains only the fixed label, the error class and, if any, a safe code.

## Data changes (with grants)

n/a — no table or migration; only log calls in the API.

## Routes and error codes

n/a — no new API route or error code; status codes, error codes and responses stay the same (see Roles and
who sees what).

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

## Edge cases

n/a — the edge cases (synchronous error, rejected promise, invalid error metadata, wrapped database error) are
per AC in the acceptance criteria.

## Also affects

The log calls in `src/core/api/obs/request-log.ts:58`, `src/core/api/jobs/runner.ts:44`, `src/core/api/auth/auth.ts:34`
and `src/core/api/auth/profile.ts:156`. The last two are critical paths. The warning uses the existing filter.

## Out of scope

n/a — the spec touches only the four log calls under Also affects; the fields of the log lines stay the same
(AC-1).

## Test plan

Unit tests inject log and delivery errors and use mocked timers for the job loop. The existing server and
auth tests keep applying. Follow the existing CI for the real stack.

## Open questions

None.
