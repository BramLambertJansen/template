import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool, PoolClient } from 'pg';
import { JOB_LOCK_NAMESPACE } from '../jobs/lock.ts';
import { watchClient } from './client-lease.ts';
import { commit, CommitRolledBackError } from './commit.ts';
import type { JobRef, JobResult, Tx, WithJob, WithJobOptions } from './types.ts';

// The only role a job runs as (ADR 0050 point 5): no table rights, only execute on functions of class job.
const JOBS_ROLE = 'app_jobs';

class WrongJobsRoleError extends Error {
  constructor() {
    super(`withJob: connection is not ${JOBS_ROLE} (or not as session_user); discarded`);
  }
}

// A connection that did not log in as app_jobs (wrong JOBS_DATABASE_URL) or takes on another role runs no job.
async function assertJobsRole(client: PoolClient): Promise<void> {
  const { rows } = await client.query<{ ok: boolean }>(
    'select current_user = session_user and session_user = $1 as ok',
    [JOBS_ROLE],
  );
  if (rows[0]?.ok !== true) throw new WrongJobsRoleError();
}

// Try-lock (default) or waiting lock ({ wait: true }), both in the transaction: the lock is released on commit,
// rollback or loss of the connection.
async function takeLock(client: PoolClient, key: number, options: WithJobOptions | undefined): Promise<boolean> {
  if (options?.wait === true) {
    await client.query('select pg_catalog.pg_advisory_xact_lock($1, $2)', [JOB_LOCK_NAMESPACE, key]);
    return true;
  }
  const { rows } = await client.query<{ locked: boolean }>(
    'select pg_catalog.pg_try_advisory_xact_lock($1, $2) as locked',
    [JOB_LOCK_NAMESPACE, key],
  );
  return rows[0]?.locked === true;
}

async function rollback(client: PoolClient): Promise<boolean> {
  try {
    await client.query('rollback');
    return true;
  } catch {
    return false;
  }
}

// One batch of a job (ADR 0050 point 2): one transaction as app_jobs with the advisory lock (JOB_LOCK_NAMESPACE, key).
// No actor (no set_config): app.current_user_id() is null, so functions of class client refuse. Errors pass through
// untranslated; the runner logs only the error class (src/core/api/jobs/runner.ts).
export function createWithJob(pool: Pool): WithJob {
  return async <T>(job: JobRef, work: (tx: Tx) => Promise<T>, options?: WithJobOptions): Promise<JobResult<T>> => {
    const client = await pool.connect();
    const lease = watchClient(client);
    let destroy = false;
    const state = { started: false, commitStarted: false };
    try {
      return await lease.run(async () => {
        await assertJobsRole(client);
        await client.query('begin');
        state.started = true;
        if (!(await takeLock(client, job.key, options))) {
          await client.query('rollback');
          return { ran: false } as const;
        }
        const value = await lease.run(() => work(drizzle({ client })));
        state.commitStarted = true;
        await commit(client);
        return { ran: true, value } as const;
      });
    } catch (error) {
      // After an own commit that became a rollback the transaction has already ended.
      const ended = state.commitStarted && error instanceof CommitRolledBackError;
      const open = state.started && !ended;
      destroy = lease.broken() || error instanceof WrongJobsRoleError || (open && !(await rollback(client)));
      throw error;
    } finally {
      lease.release(destroy);
    }
  };
}

// The startup check (ADR 0049 point 3): one connection from the pool of withJob, which must log in as app_jobs. Fails
// on a refused login, an unreachable database or the credentials of another role.
export function createJobsCheck(pool: Pool): () => Promise<void> {
  return async () => {
    const client = await pool.connect();
    let destroy = true;
    try {
      await assertJobsRole(client);
      destroy = false;
    } finally {
      client.release(destroy);
    }
  };
}
