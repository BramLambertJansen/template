# Safe error logging of idle database connections

For idle errors `src/core/api/db/pool.ts` uses the same metadata allowlist as unexpected request errors
(`src/core/api/http/safe-error-log.ts`), keeping the warning level. This also holds for the readiness pool and
the separate auth pool (`src/core/api/auth/auth.ts:34`).
The fixed label text and a valid SQLSTATE stay available; message, SQL, parameters, detail, stack and cause do not.
A wrapped database error (Drizzle) keeps its SQLSTATE: it is looked for at most three causes deep, and nothing else of a
cause is logged. A SQLSTATE has at least one digit, so a driver code such as `EPIPE` is dropped.
A logger error may not make the error listener throw: a lost idle connection does not end the process.

The unit test `src/core/api/db/pool-privacy.test.ts` injects synthetic SQL and personal data into a real
pg.Pool error event without a database connection. The existing disconnect integration tests guard that the next
request can connect again. Search the log for the fixed label and the SQLSTATE; an idle event has no
requestId. This changes the log shape, without sending extra error details to the API.
