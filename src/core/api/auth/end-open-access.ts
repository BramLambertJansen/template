import type { Pool } from 'pg';

// Ends everything that was open on an account before a change of the second factor, the password or the email address
// (spec eigen-account, "Ending what was open"): other sessions, waiting logins and reset links. keepSessionId: the
// session of the caller, or null when none stays (reset).
export type EndOpenAccess = (userId: string, keepSessionId: string | null) => Promise<void>;

export function createEndOpenAccess(database: Pool): EndOpenAccess {
  return () => Promise.reject(new Error(`not implemented (pool ${String(database.totalCount)})`));
}
