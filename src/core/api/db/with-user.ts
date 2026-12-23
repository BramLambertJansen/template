import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool, PoolClient } from 'pg';
import { AppError, translateDatabaseError } from '../errors.ts';
import { watchClient } from './client-lease.ts';
import { commit, CommitRolledBackError } from './commit.ts';
import { reportTransactionOutcome } from './transaction-observer.ts';

import type { Actor, ActorRole, RateLimit, TransactionOutcome, WithUser } from './types.ts';

export type { Actor, ActorRole, RateLimit, SessionStrength, Tx, WithUser, WithUserOptions } from './types.ts';

const STRENGTHS: ReadonlySet<string> = new Set(['password', 'mfa']);

// The types already cover this; the check stays because an actor ultimately comes from a session in the database.
export function checkActor(actor: { readonly userId: string; readonly sessionStrength: string }): void {
  if (actor.userId === '') throw new Error('withUser: empty userId');
  if (!STRENGTHS.has(actor.sessionStrength)) {
    throw new Error(`withUser: invalid session strength '${actor.sessionStrength}' (only password or mfa)`);
  }
}

// Without a requestId an audit row cannot be linked to the request log (ADR 0051): refuse before a connection.
export function checkRequestId(requestId: string): void {
  if (requestId === '') throw new Error('withUser: empty requestId');
}

class LeakedConnectionError extends Error {
  constructor() {
    super('withUser: connection did not start as session_user; discarded');
  }
}

// The actor step inside an open transaction; also used by the testkit (testing.ts), there inside a savepoint.
export async function enterActor(client: PoolClient, actor: Actor, requestId: string): Promise<ActorRole> {
  // A connection with a role other than the one it logged in with leaks from a previous user: refuse and discard.
  const { rows } = await client.query<{ clean: boolean }>('select current_user = session_user as clean');
  if (rows[0]?.clean !== true) throw new LeakedConnectionError();
  await client.query('set local role app_authenticated');
  // is_local = true: the values disappear on commit or rollback, also behind a pooler in transaction mode.
  // app.request_id: the server-generated requestId for the audit rows (ADR 0051); app.request_id() reads it.
  await client.query(
    "select set_config('app.user_id', $1, true), set_config('app.session_strength', $2, true), set_config('app.request_id', $3, true)",
    [actor.userId, actor.sessionStrength, requestId],
  );
  // The role belongs to every request (framework §6); the policy user_roles_select_own shows only the own row.
  const { rows: roles } = await client.query<{ role: string }>(
    'select role from public.user_roles where user_id = $1',
    [actor.userId],
  );
  const role = roles[0]?.role;
  return { role: role ?? null };
}

// The count itself (spec rate-limit), inside an open transaction or savepoint after enterActor: 0 = allowed, otherwise
// the number of seconds until the window expires.
export async function consumeRateLimit(client: PoolClient, limit: RateLimit): Promise<number> {
  const { rows } = await client.query<{ retry_after: number }>(
    'select app.consume_rate_limit($1, $2, $3) as retry_after',
    [limit.bucket, limit.windowSeconds, limit.max],
  );
  return rows[0]?.retry_after ?? 0;
}

export function rateLimited(retryAfter: number): AppError {
  return new AppError('RATE_LIMITED', { retryAfter });
}

async function transaction<T>(client: PoolClient, begin: string, run: () => Promise<T>): Promise<T> {
  await client.query(begin);
  const result = await run();
  await commit(client);
  return result;
}

async function rollback(client: PoolClient): Promise<boolean> {
  try {
    await client.query('rollback');
    return true;
  } catch {
    return false;
  }
}

interface TransactionState {
  started: boolean;
  commitStarted: boolean;
  outcome: TransactionOutcome;
}

// One transaction per request with role app_authenticated, app.user_id and app.session_strength (framework §6); with
// rateLimit first an own short transaction for the count, on the same connection (spec rate-limit, OV-2).
// Database errors are translated to AppError (src/core/api/errors.ts); if the count fails, the request fails (fail
// closed).
export function createWithUser(pool: Pool): WithUser {
  return async (actor, work, options) => {
    const { rateLimit, requestId } = options;
    checkActor(actor);
    checkRequestId(requestId);
    const client = await pool.connect();
    const lease = watchClient(client);
    let destroy = false;
    const state: TransactionState = { started: false, commitStarted: false, outcome: 'unknown' };
    try {
      return await lease.run(async () => {
        if (rateLimit !== undefined) {
          const retryAfter = await transaction(client, 'begin', async () => {
            await enterActor(client, actor, requestId);
            return consumeRateLimit(client, rateLimit);
          });
          if (retryAfter > 0) throw rateLimited(retryAfter);
        }
        await client.query(options.readOnly === true ? 'begin read only' : 'begin');
        state.started = true;
        const role = await enterActor(client, actor, requestId);
        const result = await lease.run(() => work(drizzle({ client }), role));
        state.commitStarted = true;
        await commit(client);
        state.outcome = 'committed';
        return result;
      });
    } catch (error) {
      // A commit that became a rollback is a confirmed end of the transaction: there is nothing left to roll back. Only
      // from the own commit: the same error thrown by the work leaves the transaction open.
      const ended = state.commitStarted && error instanceof CommitRolledBackError;
      destroy = lease.broken() || error instanceof LeakedConnectionError || (state.commitStarted && !ended);
      if (!destroy && !ended) destroy = !(await rollback(client));
      if ((ended || !destroy) && state.started) state.outcome = 'rolledBack';
      throw translateDatabaseError(error);
    } finally {
      lease.release(destroy);
      reportTransactionOutcome(options, state.outcome);
    }
  };
}
