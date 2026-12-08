import pg from 'pg';
import { JOB_LOCK_NAMESPACE } from '../../src/core/api/jobs/index.ts';

// Helpers for the integration tests of the background jobs (spec achtergrondtaken, part B–D). Runs via `pnpm test:db` against
// the real database (ADR 0044): JOBS_DATABASE_URL is app_jobs, MIGRATOR_DATABASE_URL is app_migrator.
export function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} ontbreekt: draai via pnpm test:db`);
  return value;
}

export interface HeldLock {
  readonly release: () => Promise<void>;
}

// Holds a transaction advisory lock on its own connection (as app_jobs) until release(): the "other transaction" of
// the race tests.
async function hold(lockSql: string, params: readonly unknown[]): Promise<HeldLock> {
  const client = new pg.Client({ connectionString: required('JOBS_DATABASE_URL') });
  await client.connect();
  try {
    await client.query('begin');
    await client.query(lockSql, [...params]);
  } catch (error) {
    await client.end();
    throw error;
  }
  return {
    release: async () => {
      try {
        await client.query('rollback');
      } finally {
        await client.end();
      }
    },
  };
}

// The lock of a task (two-key form).
export function holdJobLock(key: number): Promise<HeldLock> {
  return hold('select pg_catalog.pg_advisory_xact_lock($1, $2)', [JOB_LOCK_NAMESPACE, key]);
}

// The one-key form with hashtext(naam), like the last-admin lock.
export function holdNamedLock(name: string): Promise<HeldLock> {
  return hold('select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext($1))', [name]);
}

// A promise you open from outside: a task that waits until the test releases it.
export function gate(): { readonly opened: Promise<void>; readonly open: () => void } {
  let open: () => void = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

export async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}
