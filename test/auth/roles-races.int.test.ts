import { sql } from 'drizzle-orm';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createPool, createWithUser } from '../../src/core/api/db/testing.ts';
import { UserId } from '../../src/core/shared/ids.ts';
import { required } from './harness.ts';
import {
  addAccount,
  cleanupTestRoles,
  hasCountedBeheer,
  isLastAdmin,
  messageOf,
  migratorPool,
  onlyCountedBeheer,
  reasonOf,
  registerTestRoles,
  uniqueId,
} from './role-register-harness.ts';

// The last-admin rule under concurrency (spec rollenregister, ST-16: rollenregister/AC-10 a, b and c), against the real
// database with two or three connections (`pnpm test:db`). The roles planner, eigenaar and toezicht are committed; each test
// cleans them up in `finally` and the file in beforeAll (idempotent), because a leftover admin role breaks the existing
// race tests (test/auth/roles.int.test.ts and the account race tests count on `admin` as the only admin role).
const migrator = migratorPool(8);
const apiPool = createPool(required('DATABASE_URL'));
const withUser = createWithUser(apiPool);

beforeAll(async () => {
  await cleanupTestRoles(migrator);
});
afterAll(async () => {
  try {
    await cleanupTestRoles(migrator);
  } finally {
    await Promise.all([migrator.end(), apiPool.end()]);
  }
});

const mfa = (id: string) => ({ userId: UserId.parse(id), sessionStrength: 'mfa' }) as const;

// Both sides wait a moment, so that the calls probably overlap (like test/auth/roles.int.test.ts). AC-10a
// does not count on that but holds the lock (whileLockHeld).
const degrade = (actor: string, target: string) =>
  withUser(mfa(actor), async (tx) => {
    await tx.execute(sql`select pg_sleep(0.05)`);
    await tx.execute(sql`select app.assign_role(${target}, 'user')`);
  });
const block = (actor: string, target: string) =>
  withUser(mfa(actor), async (tx) => {
    await tx.execute(sql`select pg_sleep(0.05)`);
    await tx.execute(sql`select app.set_account_blocked(${target}, true)`);
  });

// T1 in (b): register_role in its own transaction, with the same wait.
async function registerInTransaction(name: string, beheer: boolean): Promise<void> {
  const client = await migrator.connect();
  try {
    await client.query('begin');
    await client.query('select pg_sleep(0.05)');
    await client.query('select app.register_role($1, $2)', [name, beheer]);
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

// Two admins with different admin roles; other holders of an admin role go back to user.
async function twoBeheerders(): Promise<[string, string]> {
  const [a, b] = [uniqueId('race-a'), uniqueId('race-b')];
  await addAccount(migrator, a, { role: 'eigenaar' });
  await addAccount(migrator, b, { role: 'toezicht' });
  await onlyCountedBeheer(migrator, [a, b]);
  return [a, b];
}

async function beheerdersAmong(ids: string[]): Promise<string[]> {
  const { rows } = await migrator.query<{ user_id: string }>(
    `select ur.user_id from public.user_roles ur join app.roles r on r.name = ur.role
     where r.beheer and ur.user_id = any($1) order by 1`,
    [ids],
  );
  return rows.map((row) => row.user_id);
}

async function blockedAmong(ids: string[]): Promise<string[]> {
  const { rows } = await migrator.query<{ id: string }>(
    'select id from better_auth."user" where id = any($1) and blocked_at is not null order by 1',
    [ids],
  );
  return rows.map((row) => row.id);
}

// Fixed overlap for AC-10a. assign_role and set_account_blocked check the actor (app.is_mfa_admin()) before and
// after the lock of the last-admin rule. If one side commits before the other starts, the first check already refuses
// and the test says nothing about the second one: a wait alone does not guarantee the overlap (CI run 45889240479). So
// a third connection holds the lock until both calls are past their first check and wait on the lock; then the check
// after the lock decides, as the AC asks.
async function whileLockHeld(
  start: () => [Promise<unknown>, Promise<unknown>],
): Promise<[PromiseSettledResult<unknown>, PromiseSettledResult<unknown>]> {
  const holder = await migrator.connect();
  // Without a successful release the connection is dropped instead of returned to the pool: a session-level lock must not stay.
  let unlocked = false;
  try {
    await holder.query("select pg_advisory_lock(hashtext('public.user_roles:last_admin'))");
    const calls = start();
    // Handle right away: a call that already fails before the lock is then no unhandled rejection.
    const settled = Promise.allSettled(calls);
    try {
      await waitForLockWaiters(2);
    } finally {
      await holder.query("select pg_advisory_unlock(hashtext('public.user_roles:last_admin'))");
      unlocked = true;
    }
    return await settled;
  } finally {
    holder.release(!unlocked);
  }
}

function expectOneWinner(results: PromiseSettledResult<unknown>[], loserCode: 'FORBIDDEN' | 'LAST_ADMIN'): void {
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  const losers = results.filter((result) => result.status === 'rejected');
  expect(losers).toHaveLength(1);
  // Exactly this code: FORBIDDEN when the race took the loser's own admin role, LAST_ADMIN when its actor stays valid.
  expect(losers.map(reasonOf).map(messageOf)).toStrictEqual([loserCode]);
}

describe('two admins with different admin roles (AC-10a)', () => {
  test('rollenregister/AC-10a: eigenaar and toezicht demote each other at the same time: exactly one succeeds, the other gets FORBIDDEN', async () => {
    try {
      await registerTestRoles(migrator);
      const [a, b] = await twoBeheerders();

      const results = await whileLockHeld(() => [degrade(a, b), degrade(b, a)]);

      expectOneWinner(results, 'FORBIDDEN');
      const winner = results[0].status === 'fulfilled' ? a : b;
      expect(await beheerdersAmong([a, b])).toStrictEqual([winner]);
      expect(await hasCountedBeheer(migrator)).toBe(true);
    } finally {
      await cleanupTestRoles(migrator);
    }
  });

  test('rollenregister/AC-10a: eigenaar and toezicht block each other at the same time: exactly one succeeds, the other gets FORBIDDEN', async () => {
    try {
      await registerTestRoles(migrator);
      const [a, b] = await twoBeheerders();

      const results = await whileLockHeld(() => [block(a, b), block(b, a)]);

      expectOneWinner(results, 'FORBIDDEN');
      const winner = results[0].status === 'fulfilled' ? a : b;
      const loser = winner === a ? b : a;
      expect(await blockedAmong([a, b])).toStrictEqual([loser]);
      expect(await hasCountedBeheer(migrator)).toBe(true);
    } finally {
      await cleanupTestRoles(migrator);
    }
  });

  test('rollenregister/AC-10a: one admin demotes the other while that one blocks them: exactly one succeeds, the other gets FORBIDDEN', async () => {
    try {
      await registerTestRoles(migrator);
      const [a, b] = await twoBeheerders();

      const results = await whileLockHeld(() => [degrade(a, b), block(b, a)]);

      expectOneWinner(results, 'FORBIDDEN');
      const degraded = results[0].status === 'fulfilled';
      expect(degraded ? await beheerdersAmong([a, b]) : await blockedAmong([a, b])).toStrictEqual([a]);
      expect(await hasCountedBeheer(migrator)).toBe(true);
    } finally {
      await cleanupTestRoles(migrator);
    }
  });
});

describe('register_role against blocking the last admin (AC-10b)', () => {
  test('rollenregister/AC-10b: register_role(eigenaar, false) and blocking the last admin: exactly one succeeds, the other gets LAST_ADMIN', async () => {
    try {
      await registerTestRoles(migrator);
      // A: the admin who gets blocked; E: eigenaar, counted. Z: an admin who does not count themselves (invited: no
      // credential account) but is a valid actor, and blocks, so that their own role does not change during the race.
      const [a, e, z] = [uniqueId('race-adm'), uniqueId('race-eig'), uniqueId('race-zon')];
      await addAccount(migrator, a, { role: 'admin' });
      await addAccount(migrator, e, { role: 'eigenaar' });
      await addAccount(migrator, z, { role: 'toezicht', credential: false });
      await onlyCountedBeheer(migrator, [a, e, z]);

      const results = await Promise.allSettled([registerInTransaction('eigenaar', false), block(z, a)]);

      expectOneWinner(results, 'LAST_ADMIN');
      const { rows } = await migrator.query<{ beheer: boolean }>(
        "select beheer from app.roles where name = 'eigenaar'",
      );
      expect(rows[0]?.beheer === false).toBe(results[0].status === 'fulfilled');
      expect((await blockedAmong([a])).length === 1).toBe(results[1].status === 'fulfilled');
      expect(await hasCountedBeheer(migrator)).toBe(true);
    } finally {
      await cleanupTestRoles(migrator);
    }
  });
});

// Waits until that many connections wait on an advisory lock (the lock of the last-admin rule); this way T2 and T3 of
// AC-10c stand in the queue in a fixed order and both calls of AC-10a are past their actor check (whileLockHeld),
// without counting on time. After the wait the test goes on: the asserts then report it. Counts via pg_locks, not via
// pg_stat_activity: that shows the wait state of sessions of another role (api_user, the AC-10a calls) to app_migrator
// as NULL. The int tests run serially (vitest.config.ts), so other advisory locks do not count.
async function waitForLockWaiters(count: number): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const { rows } = await migrator.query<{ n: number }>(
      "select count(*)::integer as n from pg_locks where locktype = 'advisory' and not granted",
    );
    if ((rows[0]?.n ?? 0) >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

describe('register_role without holders, open, against an assignment and a demotion (AC-10c)', () => {
  test('rollenregister/AC-10c: T1 register_role(eigenaar, false) open, T2 assigns eigenaar, T3 demotes the last admin: T3 refused with LAST_ADMIN and a counted admin remains', async () => {
    let t1: pg.PoolClient | undefined;
    try {
      await registerTestRoles(migrator);
      // A: the last counted admin; X: a counted account (user) that becomes eigenaar; eigenaar has no holders.
      const [a, x] = [uniqueId('race-c-adm'), uniqueId('race-c-x')];
      await addAccount(migrator, a, { role: 'admin' });
      await addAccount(migrator, x, { role: 'user' });
      await onlyCountedBeheer(migrator, [a]);

      t1 = await migrator.connect();
      await t1.query('begin');
      await t1.query("select app.register_role('eigenaar', false)");
      const second = migrator.query("select app.assign_role($1, 'eigenaar')", [x]);
      await waitForLockWaiters(1);
      const third = migrator.query("select app.assign_role($1, 'user')", [a]);
      await waitForLockWaiters(2);
      await t1.query('commit');
      const results = await Promise.allSettled([second, third]);

      // T1 was first: the role, without holders, is no longer an admin role; T2 succeeds and T3 would take away the last counted admin.
      expect(results[0].status).toBe('fulfilled');
      expect(results[1].status).toBe('rejected');
      expect(
        results
          .map(reasonOf)
          .filter((reason) => reason !== undefined)
          .map(isLastAdmin),
      ).toStrictEqual([true]);
      expect(await hasCountedBeheer(migrator)).toBe(true);
      expect(await beheerdersAmong([a])).toStrictEqual([a]);
    } finally {
      if (t1 !== undefined) {
        await t1.query('rollback').catch(() => undefined);
        t1.release();
      }
      await cleanupTestRoles(migrator);
    }
  });
});
