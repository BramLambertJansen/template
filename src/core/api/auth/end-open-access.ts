import type { Pool, PoolClient } from 'pg';

// Ends everything that was open on an account before a change of the second factor, the password or the email address
// (spec eigen-account, "Ending what was open"): other sessions, waiting logins and reset links. keepSessionId: the
// session of the caller, or null when none stays (reset). One transaction on the pool of auth_service (R-LAYER-05),
// like revoke-invitation.ts; a database error passes on untranslated and everything here rolls back.
export type EndOpenAccess = (userId: string, keepSessionId: string | null) => Promise<void>;

// Lock order of revoke-invitation.ts and of accepting: the verification rows first, then the user row.
async function endLocked(client: PoolClient, userId: string, keepSessionId: string | null): Promise<void> {
  await client.query(`delete from better_auth.verification where value = $1 and identifier like 'reset-password:%'`, [
    userId,
  ]);
  // A waiting login holds the old version (ADR 0052), so its second step is refused.
  const raised = await client.query<{ session_version: number }>(
    'update better_auth."user" set session_version = session_version + 1 where id = $1 returning session_version',
    [userId],
  );
  const version = raised.rows[0]?.session_version;
  // No user row: nothing is left to end.
  if (version === undefined) return;
  if (keepSessionId !== null) {
    // Only from the version just before this one: a session that a block or another change has ended since does not
    // come back (ADR 0052 point 2).
    await client.query(
      `update better_auth.session set session_version = $3
         where id = $1 and "userId" = $2 and session_version = $3 - 1`,
      [keepSessionId, userId, version],
    );
  }
  await client.query('delete from better_auth.session where "userId" = $1 and session_version <> $2', [
    userId,
    version,
  ]);
}

export function createEndOpenAccess(database: Pool): EndOpenAccess {
  return async (userId, keepSessionId) => {
    const client = await database.connect();
    let broken: Error | undefined;
    try {
      await client.query('begin');
      await endLocked(client, userId, keepSessionId);
      await client.query('commit');
    } catch (error) {
      await client.query('rollback').catch((rollbackError: unknown) => {
        broken = rollbackError instanceof Error ? rollbackError : new Error('rollback failed');
      });
      throw error;
    } finally {
      // A connection on which even the rollback failed does not go back into the pool.
      client.release(broken);
    }
  };
}
