# Uncertain transaction outcome

`withUser()` reports the outcome of the route transaction through the optional `onTransactionOutcome` in
`WithUserOptions` (`src/core/api/db/types.ts`). The separate rate-limit transaction provides no commit evidence for the route.
The observer is called after the connection is released; an error in that observer does not replace the result.

| Outcome | Evidence | Consequences |
|---|---|---|
| `committed` | COMMIT is confirmed | The registered afterCommit actions may run; no rollback cleanup |
| `rolledBack` | ROLLBACK is confirmed and COMMIT had not been sent yet, or Postgres answered COMMIT with ROLLBACK | Rollback cleanup runs in reverse order, also for cleanup registered late |
| `unknown` | COMMIT confirmation is missing, rollback fails or the connection drops | No destructive cleanup and no afterCommit actions; no automatic retry |

After COMMIT is sent, the database may have stored the change while the confirmation gets lost.
Such a connection is destroyed. A later ROLLBACK would not prove that the earlier COMMIT was not executed.
An unknown outcome is therefore never treated automatically as rolled back.

Postgres answers COMMIT with ROLLBACK, without an error, when an earlier statement failed and the code caught that
error. `withUser()` and `withJob()` then throw `CommitRolledBackError` (`src/core/api/db/commit.ts`) and reuse the
connection; let a database error through instead of catching it (R-DB-04).

## Recovery

With registered route effects the API writes the fixed message "unknown transaction outcome, cleanup skipped"
with the requestId and the route pattern, without an error message, SQL or personal data (`src/core/api/http/route-effects.ts`).
The request may have an error response while its data is already committed.

1. Look up the request and the intended action by the requestId. Check the actual account or resource state and,
   where applicable, the matching audit row. An audit row from the same transaction proves the commit;
   the mere absence of that row proves no rollback.
2. Have the owner establish the outcome before deleting, creating again or a non-idempotent repeat.
   A committed invitation account is not deleted as compensation. After confirmation, use the existing
   action to invite again if needed.
3. Report an outcome that cannot be established as unresolved. The durable outbox and further recovery automation belong to
   ST-03 and ADR 0050; this error handling guarantees no mail delivery.

A custom `WithUser` implementation must report a failed transaction explicitly as `rolledBack` to allow
cleanup. Without a report the outcome on an error stays unknown. The rolling-back test kit reports the logical
savepoint outcome, not a durable commit of the outer test transaction.
