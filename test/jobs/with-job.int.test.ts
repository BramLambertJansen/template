import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createPool, createWithJob } from '../../src/core/api/db/testing.ts';
import { JOB_LOCK_NAMESPACE } from '../../src/core/api/jobs/index.ts';
import { gate, holdJobLock, holdNamedLock, required, sleep } from './harness.ts';

// withJob (spec achtergrondtaken, part C: jobs/AC-19 through jobs/AC-23; ADR 0050 point 1): one transaction as app_jobs under an
// advisory lock in the two-key form. Real database, two connections for the races (`pnpm test:db`).
const pool = createPool(required('JOBS_DATABASE_URL'), { applicationName: 'jobs-test', max: 4 });
const withJob = createWithJob(pool);
const observer = createPool(required('JOBS_DATABASE_URL'), { applicationName: 'jobs-test-observer', max: 1 });
afterAll(async () => {
  await Promise.all([pool.end(), observer.end()]);
});

const identity = z.object({
  current_user: z.string(),
  session_user: z.string(),
  first: z.string(),
  second: z.string(),
});
const locks = z.object({ held: z.number() });

// How many advisory locks (namespace, key) are in the database now.
async function lockCount(key: number): Promise<number> {
  const { rows } = await observer.query(
    "select count(*)::int as held from pg_catalog.pg_locks where locktype = 'advisory' and classid = $1 and objid = $2",
    [JOB_LOCK_NAMESPACE, key],
  );
  return locks.parse(rows[0]).held;
}

describe('withJob: role and transaction (jobs/AC-19)', () => {
  const job = { name: 'test.rol', key: 1901 };

  test('jobs/AC-19: work runs in one transaction as app_jobs and the lock is gone after the commit', async () => {
    const result = await withJob(job, async (tx) => {
      const { rows } = await tx.execute(sql`select current_user, session_user,
        pg_catalog.txid_current()::text as first, pg_catalog.txid_current()::text as second`);
      return { identity: identity.parse(rows[0]), heldDuring: await lockCount(job.key) };
    });

    expect(result.ran).toBe(true);
    if (!result.ran) return;
    expect(result.value.identity).toMatchObject({ current_user: 'app_jobs', session_user: 'app_jobs' });
    expect(result.value.identity.first).toBe(result.value.identity.second);
    expect(result.value.heldDuring).toBe(1);
    expect(await lockCount(job.key)).toBe(0);
  });

  test('jobs/AC-19: a connection that did not log in as app_jobs runs no task and is discarded', async () => {
    const wrongPool = createPool(required('DATABASE_URL'), { applicationName: 'jobs-test-wrong', max: 1 });
    let ran = false;
    try {
      await expect(
        createWithJob(wrongPool)(job, () => {
          ran = true;
          return Promise.resolve();
        }),
      ).rejects.toThrow();
      expect(ran).toBe(false);
      expect(wrongPool.totalCount).toBe(0);
    } finally {
      await wrongPool.end();
    }
  });
});

describe('withJob: try-variant (jobs/AC-20)', () => {
  test('jobs/AC-20: two concurrent calls with the same task: one runs, the other gets { ran: false } without waiting', async () => {
    const job = { name: 'test.race', key: 2001 };
    const started = gate();
    const release = gate();
    const first = withJob(job, async () => {
      started.open();
      await release.opened;
      return 'first';
    });
    await started.opened;

    // The first still holds the lock: the second must return right away.
    const second = await withJob(job, () => Promise.resolve('second'));
    release.open();

    expect(second).toStrictEqual({ ran: false });
    expect(await first).toStrictEqual({ ran: true, value: 'first' });
  });

  test('jobs/AC-20: with different task numbers both run at once', async () => {
    const bothStarted = gate();
    const release = gate();
    let running = 0;
    const work = async () => {
      running += 1;
      if (running === 2) bothStarted.open();
      await release.opened;
      return 'done';
    };
    const results = Promise.all([
      withJob({ name: 'test.a', key: 2002 }, work),
      withJob({ name: 'test.b', key: 2003 }, work),
    ]);
    await bothStarted.opened;
    release.open();

    expect(await results).toStrictEqual([
      { ran: true, value: 'done' },
      { ran: true, value: 'done' },
    ]);
  });
});

describe('withJob: waiting variant (jobs/AC-21)', () => {
  test('jobs/AC-21: waits until the other transaction releases the lock and then runs work', async () => {
    const job = { name: 'test.wacht', key: 2101 };
    const holder = await holdJobLock(job.key);
    let ran = false;
    let settled = false;
    const waiting = withJob(
      job,
      () => {
        ran = true;
        return Promise.resolve('afterwards');
      },
      { wait: true },
    ).finally(() => {
      settled = true;
    });

    await sleep(500);
    expect(settled).toBe(false);
    expect(ran).toBe(false);

    await holder.release();
    expect(await waiting).toStrictEqual({ ran: true, value: 'afterwards' });
  });

  test('jobs/AC-21: if the other holds the lock longer than the statement_timeout, the call fails with 57014 and work does not run', async () => {
    const job = { name: 'test.timeout', key: 2102 };
    const holder = await holdJobLock(job.key);
    let ran = false;
    try {
      await expect(
        withJob(
          job,
          () => {
            ran = true;
            return Promise.resolve();
          },
          { wait: true },
        ),
      ).rejects.toMatchObject({ code: '57014' });
    } finally {
      await holder.release();
    }
    expect(ran).toBe(false);
    // Nothing committed and nothing left hanging: the lock is free and the task runs again.
    expect(await withJob(job, () => Promise.resolve('again'))).toStrictEqual({ ran: true, value: 'again' });
  }, 20_000);
});

describe('withJob: lock space (jobs/AC-22)', () => {
  test("jobs/AC-22: continues while another transaction holds hashtext('public.user_roles:last_admin')", async () => {
    const holder = await holdNamedLock('public.user_roles:last_admin');
    try {
      const tried = await withJob({ name: 'test.admin-try', key: 2201 }, () => Promise.resolve('try'));
      const waited = await withJob({ name: 'test.admin-wait', key: 2202 }, () => Promise.resolve('wait'), {
        wait: true,
      });

      expect(tried).toStrictEqual({ ran: true, value: 'try' });
      expect(waited).toStrictEqual({ ran: true, value: 'wait' });
    } finally {
      await holder.release();
    }
  });
});

describe('withJob: errors (jobs/AC-23)', () => {
  test('jobs/AC-23: an error in work passes through untranslated, rolls back and releases the lock', async () => {
    const job = { name: 'test.fout', key: 2301 };
    const boom = new Error('broken');

    await expect(
      withJob(job, async (tx) => {
        await tx.execute(sql`select 1`);
        throw boom;
      }),
    ).rejects.toBe(boom);
    expect(await lockCount(job.key)).toBe(0);
    expect(await withJob(job, () => Promise.resolve('next'))).toStrictEqual({ ran: true, value: 'next' });
  });

  test('jobs/AC-23: a database error in work (42501 on a table) rolls back and the next call of the same task runs', async () => {
    const job = { name: 'test.db-fout', key: 2302 };

    await expect(withJob(job, (tx) => tx.execute(sql`select * from app.audit_log`))).rejects.toThrow();
    expect(await lockCount(job.key)).toBe(0);
    expect(await withJob(job, () => Promise.resolve('next'))).toStrictEqual({ ran: true, value: 'next' });
  });
});
