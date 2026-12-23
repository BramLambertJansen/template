import { sql, type SQL } from 'drizzle-orm';
import type pg from 'pg';
import { afterAll, describe, expect, test } from 'vitest';
import { createPool, createWithUser } from '../../src/core/api/db/testing.ts';
import { UserId } from '../../src/core/shared/ids.ts';
import { required } from './harness.ts';
import {
  addAccount,
  cleanupTestRoles,
  codeOf,
  migratorPool,
  onlyCountedBeheer,
  uniqueId,
} from './role-register-harness.ts';

// The admin check around the lock public.user_roles:last_admin (spec rollenregister, ticket 35: rollenregister/AC-19 to
// AC-22), against the real database with several connections. Every test asserts that it saw the wait in pg_locks.
const migrator = migratorPool(8);
const apiPool = createPool(required('DATABASE_URL'));
const withUser = createWithUser(apiPool);

afterAll(async () => {
  await Promise.all([migrator.end(), apiPool.end()]);
});

const LOCK = 'public.user_roles:last_admin';

const run = (actor: string, statement: SQL) =>
  withUser({ userId: UserId.parse(actor), sessionStrength: 'mfa' }, async (tx) => {
    await tx.execute(statement);
  });

async function admins(...prefixes: string[]): Promise<string[]> {
  const ids = prefixes.map((prefix) => uniqueId(prefix));
  for (const id of ids) await addAccount(migrator, id, { role: 'admin' });
  return ids;
}

// The accounts of a test back to `user`. The harness needs its counted keeper for that; the keeper then loses its
// credential account, so this file leaves no counted admin behind (addAccount restores it for the next user).
async function cleanup(ids: readonly string[]): Promise<void> {
  await cleanupTestRoles(migrator, []);
  const { rows } = await migrator.query<{ user_id: string }>(
    "select user_id from public.user_roles where user_id = any($1) and role = 'admin'",
    [[...ids]],
  );
  for (const row of rows) await migrator.query("select app.assign_role($1, 'user')", [row.user_id]);
  await migrator.query('delete from better_auth.account where "userId" = $1', ['roles-keeper']);
}

async function lastAdminWaiters(): Promise<number> {
  const { rows } = await migrator.query<{ n: number }>(
    `select count(*)::integer as n from pg_locks
     where locktype = 'advisory' and not granted and objsubid = 1
       and ((classid::bigint << 32) | objid::bigint) = hashtext($1)::bigint`,
    [LOCK],
  );
  return rows[0]?.n ?? 0;
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 50));

// What the call does first: 'waits' (that many connections wait for the last-admin lock), 'settled', or 'neither' within
// about 2 s (below the statement_timeout of api_user).
async function observe(call: Promise<unknown>, waiters = 1): Promise<'waits' | 'settled' | 'neither'> {
  const state = { settled: false };
  const done = () => {
    state.settled = true;
  };
  void call.then(done, done);
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if ((await lastAdminWaiters()) >= waiters) return 'waits';
    if (state.settled) return 'settled';
    await pause();
  }
  return 'neither';
}

const outcomeOf = (result: PromiseSettledResult<unknown>): string =>
  result.status === 'fulfilled' ? 'succeeded' : (codeOf(result.reason) ?? String(result.reason));

// Actor A runs `change` and keeps the transaction open while `call` starts; A commits after the wait is observed.
async function duringOpenChange(a: string, change: SQL, call: () => Promise<unknown>) {
  const acted = Promise.withResolvers<undefined>();
  const commit = Promise.withResolvers<undefined>();
  const first = withUser({ userId: UserId.parse(a), sessionStrength: 'mfa' }, async (tx) => {
    await tx.execute(change);
    acted.resolve(undefined);
    await commit.promise;
  });
  const calls: Promise<unknown>[] = [first];
  try {
    await Promise.race([acted.promise, first]);
    const second = call();
    calls.push(second);
    const observed = await observe(second);
    commit.resolve(undefined);
    const [changed, called] = await Promise.allSettled([first, second]);
    return { observed, change: outcomeOf(changed), call: outcomeOf(called) };
  } finally {
    commit.resolve(undefined);
    await Promise.allSettled(calls);
  }
}

async function accountState(id: string) {
  const { rows } = await migrator.query<{ role: string; blocked: boolean; deactivated: boolean }>(
    `select ur.role, u.blocked_at is not null as blocked, u.deactivated_at is not null as deactivated
     from better_auth."user" u join public.user_roles ur on ur.user_id = u.id where u.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

async function auditRowsBy(actor: string): Promise<number> {
  const { rows } = await migrator.query<{ n: number }>(
    'select count(*)::integer as n from app.audit_log where actor_id = $1',
    [actor],
  );
  return rows[0]?.n ?? 0;
}

const changes = [
  { verb: 'blocks', change: (b: string) => sql`select app.set_account_blocked(${b}, true)` },
  { verb: 'deactivates', change: (b: string) => sql`select app.set_account_deactivated(${b}, true)` },
  { verb: 'demotes', change: (b: string) => sql`select app.assign_role(${b}, 'user')` },
];
const calls = [
  { name: "assign_role(C, 'user')", call: (c: string) => sql`select app.assign_role(${c}, 'user')` },
  { name: 'set_account_blocked(C, true)', call: (c: string) => sql`select app.set_account_blocked(${c}, true)` },
  {
    name: 'set_account_deactivated(C, true)',
    call: (c: string) => sql`select app.set_account_deactivated(${c}, true)`,
  },
  { name: 'delete_account(C)', call: (c: string) => sql`select app.delete_account(${c})` },
];
const cases = changes.flatMap((change) => calls.map((call) => ({ ...change, ...call })));

describe('an admin who loses the right while their call waits (AC-19)', () => {
  test.each(cases)(
    'rollenregister/AC-19: A $verb B while app.$name of B waits: FORBIDDEN, C unchanged, no audit row of B',
    async ({ change, call }) => {
      const ids = await admins('rc19-a', 'rc19-b', 'rc19-c');
      const [a = '', b = '', c = ''] = ids;
      try {
        const race = await duringOpenChange(a, change(b), () => run(b, call(c)));

        expect({ ...race, c: await accountState(c), auditRowsByB: await auditRowsBy(b) }).toStrictEqual({
          observed: 'waits',
          change: 'succeeded',
          call: 'FORBIDDEN',
          c: { role: 'admin', blocked: false, deactivated: false },
          auditRowsByB: 0,
        });
      } finally {
        await cleanup(ids);
      }
    },
  );
});

describe('a demoted admin who restores themself (AC-20)', () => {
  test('rollenregister/AC-20: assign_role(B, admin) by B during the uncommitted demotion waits and gives FORBIDDEN', async () => {
    const ids = await admins('rc20-a', 'rc20-b');
    const [a = '', b = ''] = ids;
    try {
      const race = await duringOpenChange(a, sql`select app.assign_role(${b}, 'user')`, () =>
        run(b, sql`select app.assign_role(${b}, 'admin')`),
      );

      expect({ ...race, role: (await accountState(b))?.role }).toStrictEqual({
        observed: 'waits',
        change: 'succeeded',
        call: 'FORBIDDEN',
        role: 'user',
      });
    } finally {
      await cleanup(ids);
    }
  });
});

// Holds the last-admin lock on its own connection while `during` runs. Without a successful unlock the connection is
// destroyed, so the session lock never goes back into the pool.
async function holdingLastAdminLock<T>(during: () => Promise<T>): Promise<T> {
  const holder = await migrator.connect();
  let unlocked = false;
  try {
    await holder.query('select pg_advisory_lock(hashtext($1))', [LOCK]);
    try {
      return await during();
    } finally {
      await holder.query('select pg_advisory_unlock(hashtext($1))', [LOCK]);
      unlocked = true;
    }
  } finally {
    holder.release(!unlocked);
  }
}

async function roleAudit(target: string): Promise<unknown[]> {
  const { rows } = await migrator.query<{ details: unknown }>(
    "select details from app.audit_log where action = 'core.role.assign' and target_id = $1 order by id",
    [target],
  );
  return rows.map((row) => row.details);
}

describe('which assignments take the lock (AC-21)', () => {
  test('rollenregister/AC-21: while the lock is held, an account without a role is assigned at once, with one audit row', async () => {
    const ids = await admins('rc21-a');
    const [a = ''] = ids;
    const fresh = uniqueId('rc21-new');
    const started: Promise<unknown>[] = [];
    try {
      await addAccount(migrator, fresh);
      const observed = await holdingLastAdminLock(async () => {
        const call = run(a, sql`select app.assign_role(${fresh}, 'user')`);
        started.push(call);
        return observe(call);
      });
      const [result] = await Promise.allSettled(started);

      expect({ observed, result: result?.status, audit: await roleAudit(fresh) }).toStrictEqual({
        observed: 'settled',
        result: 'fulfilled',
        audit: [{ role: 'user' }],
      });
    } finally {
      await Promise.allSettled(started);
      await cleanup([...ids, fresh]);
    }
  });

  test('rollenregister/AC-21: while the lock is held, an assignment to an account with a role waits', async () => {
    const ids = await admins('rc21-a');
    const [a = ''] = ids;
    const existing = uniqueId('rc21-old');
    const started: Promise<unknown>[] = [];
    try {
      await addAccount(migrator, existing, { role: 'user' });
      const observed = await holdingLastAdminLock(async () => {
        const call = run(a, sql`select app.assign_role(${existing}, 'admin')`);
        started.push(call);
        return observe(call);
      });
      const [result] = await Promise.allSettled(started);

      expect({ observed, result: result?.status, role: (await accountState(existing))?.role }).toStrictEqual({
        observed: 'waits',
        result: 'fulfilled',
        role: 'admin',
      });
    } finally {
      await Promise.allSettled(started);
      await cleanup([...ids, existing]);
    }
  });
});

// The locktypes a backend waits for, as soon as it waits; empty when it settled or did not wait within about 2 s.
async function waitedLocktypes(pid: number, call: Promise<unknown>): Promise<string[]> {
  const state = { settled: false };
  const done = () => {
    state.settled = true;
  };
  void call.then(done, done);
  for (let attempt = 0; attempt < 40 && !state.settled; attempt += 1) {
    const { rows } = await migrator.query<{ locktype: string }>(
      'select locktype from pg_locks where pid = $1 and not granted',
      [pid],
    );
    if (rows.length > 0) return rows.map((row) => row.locktype);
    await pause();
  }
  return [];
}

async function assignTogether(target: string, first: pg.PoolClient, second: pg.PoolClient) {
  const { rows } = await second.query<{ pid: number }>('select pg_backend_pid() as pid');
  await first.query('begin');
  await first.query("select app.assign_role($1, 'user')", [target]);
  const call = second.query("select app.assign_role($1, 'admin')", [target]);
  const settled = Promise.allSettled([call]);
  const locktypes = await waitedLocktypes(rows[0]?.pid ?? 0, call).finally(() => first.query('commit'));
  const [result] = await settled;
  return { locktypes, second: outcomeOf(result) };
}

describe('two assignments to the same account without a role (AC-21)', () => {
  test('rollenregister/AC-21: the second waits for the transaction of the first, the last role counts and names previous', async () => {
    const target = uniqueId('rc21-both');
    const first = await migrator.connect();
    const second = await migrator.connect();
    try {
      await addAccount(migrator, target);
      const race = await assignTogether(target, first, second);

      expect({ ...race, role: (await accountState(target))?.role, audit: await roleAudit(target) }).toStrictEqual({
        locktypes: ['transactionid'],
        second: 'succeeded',
        role: 'admin',
        audit: [{ role: 'user' }, { role: 'admin', previous: 'user' }],
      });
    } finally {
      await first.query('rollback');
      first.release();
      second.release();
      await cleanup([target]);
    }
  });
});

// B's assignment in a withUser transaction, with the pid of its backend so that the wait can be observed.
async function startAssign(actor: string, target: string) {
  const pid = Promise.withResolvers<number>();
  const call = withUser({ userId: UserId.parse(actor), sessionStrength: 'mfa' }, async (tx) => {
    const { rows } = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
    pid.resolve(rows[0]?.pid ?? 0);
    await tx.execute(sql`select app.assign_role(${target}, 'admin')`);
  });
  const settled = Promise.allSettled([call]);
  return { call, settled, pid: await Promise.race([pid.promise, call.then(() => 0)]) };
}

// The outcome of a call that must not wait: 'waiting' when it has not finished within 2 s.
async function withoutWaiting(call: Promise<unknown>): Promise<string> {
  const timeout = Promise.withResolvers<string>();
  const timer = setTimeout(() => {
    timeout.resolve('waiting');
  }, 2000);
  const finished = Promise.allSettled([call]).then(([result]) => outcomeOf(result));
  try {
    return await Promise.race([finished, timeout.promise]);
  } finally {
    clearTimeout(timer);
  }
}

// T1 (`first`) keeps its assignment to `target` open, B waits on it, A blocks B and commits, T1 rolls back.
async function rollBackAfterBlock(ids: { a: string; b: string; target: string }, first: pg.PoolClient) {
  await first.query('begin');
  const started: Promise<unknown>[] = [];
  try {
    await first.query("select app.assign_role($1, 'user')", [ids.target]);
    const second = await startAssign(ids.b, ids.target);
    started.push(second.settled);
    const locktypes = await waitedLocktypes(second.pid, second.call);
    const blocking = run(ids.a, sql`select app.set_account_blocked(${ids.b}, true)`);
    started.push(Promise.allSettled([blocking]));
    const block = await withoutWaiting(blocking);
    const stillWaiting = await waitedLocktypes(second.pid, second.call);
    await first.query('rollback');
    const [result] = await second.settled;
    return { locktypes, block, stillWaiting, second: outcomeOf(result) };
  } finally {
    await first.query('rollback');
    await Promise.all(started);
  }
}

describe('the first assignment rolls back after the actor of the second is blocked (AC-21)', () => {
  test('rollenregister/AC-21: the second gives FORBIDDEN, the account keeps no role and there is no audit row of B', async () => {
    const ids = await admins('rc21-rb-a', 'rc21-rb-b');
    const [a = '', b = ''] = ids;
    const target = uniqueId('rc21-rb-new');
    const first = await migrator.connect();
    try {
      await addAccount(migrator, target);
      const race = await rollBackAfterBlock({ a, b, target }, first);

      expect({
        ...race,
        blocked: (await accountState(b))?.blocked,
        target: await accountState(target),
        auditRowsByB: await auditRowsBy(b),
      }).toStrictEqual({
        locktypes: ['transactionid'],
        block: 'succeeded',
        stillWaiting: ['transactionid'],
        second: 'FORBIDDEN',
        blocked: true,
        target: null,
        auditRowsByB: 0,
      });
    } finally {
      first.release();
      await cleanup([...ids, target]);
    }
  });
});

describe('the only two counted admins demote themself (AC-22)', () => {
  test('rollenregister/AC-22: both wait, exactly one succeeds, the other gets LAST_ADMIN and stays an admin', async () => {
    const ids = await admins('rc22-a', 'rc22-b');
    const [a = '', b = ''] = ids;
    const started: Promise<unknown>[] = [];
    try {
      await onlyCountedBeheer(migrator, ids);
      const observed = await holdingLastAdminLock(async () => {
        started.push(run(a, sql`select app.assign_role(${a}, 'user')`));
        started.push(run(b, sql`select app.assign_role(${b}, 'user')`));
        return observe(Promise.allSettled(started), 2);
      });
      const results = await Promise.allSettled(started);
      const roles = [(await accountState(a))?.role, (await accountState(b))?.role];

      expect({ observed, outcomes: results.map(outcomeOf).toSorted(), roles }).toStrictEqual({
        observed: 'waits',
        outcomes: ['LAST_ADMIN', 'succeeded'],
        roles: results.map((result) => (result.status === 'fulfilled' ? 'user' : 'admin')),
      });
    } finally {
      await Promise.allSettled(started);
      await cleanup(ids);
    }
  });
});
