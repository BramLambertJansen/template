import pg from 'pg';
import { z } from 'zod';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createPurgeExpired } from '../../src/core/api/auth/purge.ts';
import { MAX_PURGE_BATCH, SESSION_IDLE_SECONDS } from '../../src/core/shared/limits.ts';
import { createTestApp } from '../auth/harness.ts';
import { required } from './harness.ts';

// Spec idle-sign-out, "Sessions that exist when an app lowers its time": the cleanup of core.purge_auth shortens
// sessions that end too late. Real database (`pnpm test:db`); what the tests commit they clean up.
const pool = new pg.Pool({ connectionString: required('AUTH_DATABASE_URL'), max: 2 });
const USER = 'pi-user';
// As a server with 1800 s makes it: createAuth hands its own idle time to the cleanup.
const server = createTestApp({ sessionIdleSeconds: 1800 });

const count = z.object({ n: z.number() });
async function countSessions(where: string): Promise<number> {
  const { rows } = await pool.query(`select count(*)::int as n from better_auth.session where ${where}`);
  return count.parse(rows[0]).n;
}

async function secondsLeft(id: string): Promise<number> {
  const { rows } = await pool.query(
    `select extract(epoch from ("expiresAt" - pg_catalog.now()))::float8 as n from better_auth.session where id = $1`,
    [id],
  );
  return count.parse(rows[0]).n;
}

// Sessions of other tests that end too late would fill the batch: clean up until there are none. Bounded, so that a
// cleanup that does not shorten fails on the assertions of the test.
async function drain(purge: () => Promise<unknown>, idle: number): Promise<void> {
  for (let round = 0; round < 20; round += 1) {
    await purge();
    if ((await countSessions(`"expiresAt" > pg_catalog.now() + interval '${String(idle + 60)} seconds'`)) === 0) return;
  }
}

async function insertSessions(prefix: string, n: number, expiresIn: string): Promise<void> {
  await pool.query(
    `insert into better_auth.session (id, "expiresAt", token, "createdAt", "updatedAt", "userId")
     select $1 || g, pg_catalog.now() + $3::interval, $1 || 'token-' || g, pg_catalog.now() - interval '1 hour',
       pg_catalog.now(), $4
     from generate_series(1, $2::int) g`,
    [prefix, n, expiresIn, USER],
  );
}

async function cleanup(): Promise<void> {
  await pool.query(`delete from better_auth.session where id like 'pi-%'`);
  await pool.query(`delete from better_auth."user" where id = $1`, [USER]);
}

beforeAll(cleanup);
beforeEach(async () => {
  await pool.query(
    `insert into better_auth."user" (id, name, email, "emailVerified") values ($1, 'Purge', 'pi-user@example.test', true)`,
    [USER],
  );
});
afterEach(cleanup);
afterAll(async () => {
  await Promise.all([pool.end(), server.pool.end(), server.auth.closePool()]);
});

describe('sessions that end too late', () => {
  test('idle-sign-out/AC-10: an auth with 1800 s sets a session that would end in 11 hours to 1800 s from now', async () => {
    await drain(() => server.auth.purgeExpired(), 1800);
    await insertSessions('pi-long-', 1, '11 hours');

    await server.auth.purgeExpired();

    const left = await secondsLeft('pi-long-1');
    expect(left).toBeGreaterThan(1790);
    expect(left).toBeLessThanOrEqual(1800);
  });

  test('idle-sign-out/AC-11: the same cleanup leaves a session that ends in 1700 s, and one that ends in 1830 s, unchanged', async () => {
    await drain(() => server.auth.purgeExpired(), 1800);
    await insertSessions('pi-short-', 1, '1700 seconds');
    await insertSessions('pi-margin-', 1, '1830 seconds');
    await insertSessions('pi-control-', 1, '11 hours');
    const ends = async () => {
      const { rows } = await pool.query<{ id: string; expiresAt: Date }>(
        `select id, "expiresAt" from better_auth.session where id in ('pi-short-1', 'pi-margin-1') order by id`,
      );
      return rows;
    };
    const before = await ends();

    await server.auth.purgeExpired();

    // Control: this round did shorten.
    expect(await secondsLeft('pi-control-1')).toBeLessThanOrEqual(1800);
    expect(before).toHaveLength(2);
    expect(await ends()).toStrictEqual(before);
  });

  test('idle-sign-out/AC-51: with the default idle time a session of 24 hours (rememberMe: false) gets 12 hours from now', async () => {
    const purge = createPurgeExpired(pool);
    await drain(() => purge(), SESSION_IDLE_SECONDS);
    await insertSessions('pi-day-', 1, '24 hours');

    await purge();

    const left = await secondsLeft('pi-day-1');
    expect(left).toBeGreaterThan(SESSION_IDLE_SECONDS - 10);
    expect(left).toBeLessThanOrEqual(SESSION_IDLE_SECONDS);
  });

  test('idle-sign-out/AC-52: of 1001 sessions that end too late, the first call shortens 1000 and the second the last one', async () => {
    const purge = createPurgeExpired(pool, 1800);
    await drain(() => purge(), 1800);
    await insertSessions('pi-batch-', MAX_PURGE_BATCH + 1, '11 hours');
    const shortened = () =>
      countSessions(`id like 'pi-batch-%' and "expiresAt" <= pg_catalog.now() + interval '1800 seconds'`);

    await purge();
    expect(await shortened()).toBe(MAX_PURGE_BATCH);

    await purge();
    expect(await shortened()).toBe(MAX_PURGE_BATCH + 1);
  }, 30_000);
});
