import { sql } from 'drizzle-orm';
import { afterAll, expect, test } from 'vitest';
import { z } from 'zod';
import { CommitRolledBackError } from '../../src/core/api/db/commit.ts';
import { createPool, createWithJob } from '../../src/core/api/db/testing.ts';
import type { Tx } from '../../src/core/api/db/types.ts';
import { JOB_LOCK_NAMESPACE } from '../../src/core/api/jobs/index.ts';
import { required } from './harness.ts';

// A job that catches a failed statement and returns (spec veilige-runtime-logging, "A commit that became a rollback"),
// against the real database. One connection in the pool, so the next call shows whether that connection survived.
const pool = createPool(required('JOBS_DATABASE_URL'), { applicationName: 'jobs-test-commit', max: 1 });
const observer = createPool(required('JOBS_DATABASE_URL'), { applicationName: 'jobs-test-commit-observer', max: 1 });
const withJob = createWithJob(pool);
afterAll(async () => {
  await Promise.all([pool.end(), observer.end()]);
});

async function backendPid(tx: Tx): Promise<number> {
  const { rows } = await tx.execute(sql`select pg_catalog.pg_backend_pid() as pid`);
  return z.object({ pid: z.number() }).parse(rows[0]).pid;
}

async function heldLocks(key: number): Promise<number> {
  const { rows } = await observer.query(
    "select count(*)::int as held from pg_catalog.pg_locks where locktype = 'advisory' and classid = $1 and objid = $2",
    [JOB_LOCK_NAMESPACE, key],
  );
  return z.object({ held: z.number() }).parse(rows[0]).held;
}

test('veilige-runtime-logging/AC-9: withJob throws CommitRolledBackError, frees the lock and keeps the connection', async () => {
  const job = { name: 'test.commit-rolled-back', key: 2901 };
  const pids: number[] = [];

  const outcome = await withJob(job, async (tx) => {
    pids.push(await backendPid(tx));
    await tx.execute(sql`select * from app.does_not_exist`).catch(() => undefined);
  }).then(
    (result): unknown => result,
    (error: unknown) => error,
  );
  const locksAfter = await heldLocks(job.key);
  const next = await withJob(job, backendPid);

  expect(outcome).toBeInstanceOf(CommitRolledBackError);
  expect(locksAfter).toBe(0);
  expect(next).toStrictEqual({ ran: true, value: pids[0] });
});
