import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, expect, test } from 'vitest';
import { z } from 'zod';
import { CommitRolledBackError } from '../../src/core/api/db/commit.ts';
import { createPool, createWithUser } from '../../src/core/api/db/testing.ts';
import type { TransactionOutcome, Tx } from '../../src/core/api/db/types.ts';
import { createRouteEffects } from '../../src/core/api/http/route-effects.ts';
import { UserId } from '../../src/core/shared/ids.ts';
import { required } from '../auth/harness.ts';

// Real Postgres; only the unit suite injects a lost COMMIT acknowledgement into the driver.
const pool = createPool(required('DATABASE_URL'));
const withUser = createWithUser(pool);
const actor = { userId: UserId.parse('outcome-integration'), sessionStrength: 'password' } as const;
afterAll(() => pool.end());

test('a real COMMIT and ROLLBACK report different outcomes', async () => {
  const outcomes: TransactionOutcome[] = [];
  const options = {
    onTransactionOutcome: (outcome: TransactionOutcome) => {
      outcomes.push(outcome);
    },
  };
  await withUser(actor, async (tx) => tx.execute(sql`select 1`), options);
  await expect(
    withUser(
      actor,
      async (tx) => {
        await tx.execute(sql`select 1`);
        throw new Error('confirmed rollback');
      },
      options,
    ),
  ).rejects.toThrow('confirmed rollback');
  expect(outcomes).toEqual(['committed', 'rolledBack']);
});

test('a real broken connection yields no rollback proof or destructive cleanup', async () => {
  const entered = Promise.withResolvers<number>();
  const resume = Promise.withResolvers<undefined>();
  const effects = createRouteEffects({ requestId: 'disconnect-outcome' });
  const outcomes: TransactionOutcome[] = [];
  let cleanups = 0;
  effects.afterRollback(() => {
    cleanups += 1;
    return Promise.resolve();
  });
  const request = effects.run(() =>
    withUser(
      actor,
      async (tx) => {
        const { rows } = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
        const pid = rows[0]?.pid;
        if (pid === undefined) throw new Error('backend pid missing');
        entered.resolve(pid);
        await resume.promise;
      },
      {
        onTransactionOutcome: (outcome) => {
          outcomes.push(outcome);
          effects.onTransactionOutcome(outcome);
        },
      },
    ),
  );
  const rejected = request.then(
    () => null,
    (error: unknown) => error,
  );
  const killer = new pg.Client({ connectionString: required('DATABASE_URL') });
  await killer.connect();
  try {
    await killer.query('select pg_terminate_backend($1)', [await entered.promise]);
    expect(await rejected).toBeInstanceOf(Error);
    expect(outcomes).toEqual(['unknown']);
    expect(cleanups).toBe(0);
    resume.resolve(undefined);
    await withUser(actor, async (tx) => tx.execute(sql`select 1`));
  } finally {
    resume.resolve(undefined);
    await killer.end();
  }
});

async function backendPid(tx: Tx): Promise<number> {
  const { rows } = await tx.execute(sql`select pg_backend_pid() as pid`);
  return z.object({ pid: z.number() }).parse(rows[0]).pid;
}

test('veilige-runtime-logging/AC-6: a caught statement error makes withUser throw CommitRolledBackError, rolled back', async () => {
  // One connection, so the next call shows whether that connection went back to the pool.
  const single = createPool(required('DATABASE_URL'), { max: 1 });
  const migrator = new pg.Client({ connectionString: required('MIGRATOR_DATABASE_URL') });
  const target = `commit-rolled-back-${String(Date.now())}`;
  const outcomes: TransactionOutcome[] = [];
  const effects = createRouteEffects({ requestId: 'commit-rolled-back' });
  const ran: string[] = [];
  const pids: number[] = [];
  effects.afterRollback(() => Promise.resolve(ran.push('afterRollback')));
  effects.afterCommit(() => Promise.resolve(ran.push('afterCommit')));
  const work = async (tx: Tx) => {
    pids.push(await backendPid(tx));
    await tx.execute(sql`select app.audit('test.commit_rolled_back', 'note', ${target}, '{}'::jsonb)`);
    await tx.execute(sql`select * from app.does_not_exist`).catch(() => undefined);
  };
  try {
    await migrator.connect();
    const error = await effects
      .run(() =>
        createWithUser(single)(actor, work, {
          onTransactionOutcome: (outcome) => {
            outcomes.push(outcome);
            effects.onTransactionOutcome(outcome);
          },
        }),
      )
      .then(
        () => null,
        (reason: unknown) => reason,
      );
    pids.push(await createWithUser(single)(actor, backendPid));
    const { rows } = await migrator.query<{ n: number }>(
      'select count(*)::integer as n from app.audit_log where target_id = $1',
      [target],
    );

    expect(error).toBeInstanceOf(CommitRolledBackError);
    expect({ outcomes, ran, rows: rows[0]?.n }).toStrictEqual({
      outcomes: ['rolledBack'],
      ran: ['afterRollback'],
      rows: 0,
    });
    expect(pids[1]).toBe(pids[0]);
  } finally {
    await Promise.all([single.end(), migrator.end()]);
  }
});
