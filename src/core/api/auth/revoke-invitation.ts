import { APIError } from 'better-auth/api';
import type { Pool, PoolClient } from 'pg';

// Revoke an invitation (spec accountbeheer-uitbreiding, accounts/AC-15): one transaction on the auth_service pool, the same
// exception Better Auth itself has. Lock order matches accept: first the open reset links (verification rows), then the
// user row (for update). The opposite order deadlocked at application level: accept holds the verification row in its
// transaction and waits in JS for the user row on a second pool connection, so Postgres saw no cycle until
// statement_timeout. A credential by now: 'active', everything stays (rollback); otherwise the user goes (cascade).
export type RevokeOutcome = 'revoked' | 'not-found' | 'active';

async function revokeLocked(client: PoolClient, userId: string): Promise<RevokeOutcome> {
  await client.query(`delete from better_auth.verification where value = $1 and identifier like 'reset-password:%'`, [
    userId,
  ]);
  const user = await client.query('select 1 from better_auth."user" where id = $1 for update', [userId]);
  if (user.rowCount === 0) return 'not-found';
  const credential = await client.query(
    `select 1 from better_auth.account where "userId" = $1 and "providerId" = 'credential'`,
    [userId],
  );
  if ((credential.rowCount ?? 0) > 0) return 'active';
  await client.query('delete from better_auth."user" where id = $1', [userId]);
  return 'revoked';
}

export function createRevokeInvitation(database: Pool): (userId: string) => Promise<RevokeOutcome> {
  return async (userId) => {
    const client = await database.connect();
    let broken: Error | undefined;
    try {
      await client.query('begin');
      const outcome = await revokeLocked(client, userId);
      await client.query(outcome === 'revoked' ? 'commit' : 'rollback');
      return outcome;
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

// databaseHooks.account.create.before (credential only): waits for an open revoke (for key share conflicts with for
// update) and refuses if the user is gone afterwards, also when the revoke began while the password was being hashed.
// Without this read the insert gave a 23503 (500). Runs after reset-password consumed the verification row, the same
// order revokeLocked takes its locks in, so a revoke waits on that row instead of holding the user row (no deadlock).
// Remaining window: a revoke that locks and commits between this read and the insert (accepted in the spec).
export function createInviteeGuard(database: Pool) {
  return async (account: { readonly providerId: string; readonly userId: string }): Promise<void> => {
    if (account.providerId !== 'credential') return;
    const found = await database
      .query('select 1 from better_auth."user" where id = $1 for key share', [account.userId])
      .catch((error: unknown) => {
        // pg-pool queue timeouts have no SQLSTATE. Postgres reports statement_timeout (57014) or an earlier lock_timeout (55P03).
        if (
          error instanceof Error &&
          (error.message === 'timeout exceeded when trying to connect' ||
            error.message === 'Connection terminated due to connection timeout' ||
            ('code' in error && (error.code === '57014' || error.code === '55P03')))
        ) {
          throw new APIError('SERVICE_UNAVAILABLE', { code: 'AUTH_BUSY', message: 'Please retry in a minute.' });
        }
        throw error;
      });
    if (found.rowCount === 0) {
      throw new APIError('BAD_REQUEST', { code: 'INVALID_TOKEN', message: 'Invalid token' });
    }
  };
}
