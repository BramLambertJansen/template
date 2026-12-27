import pg from 'pg';
import { z } from 'zod';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createPurgeExpired } from '../../src/core/api/auth/purge.ts';
import { createTestApp } from '../auth/harness.ts';
import { required } from './harness.ts';

// Spec stay-signed-in, "Cleanup": core.purge_auth and the mark. Real database (`pnpm test:db`).
const pool = new pg.Pool({ connectionString: required('AUTH_DATABASE_URL'), max: 2 });
const USER = 'ps-user';
const IDLE = 1800;
// As a server with 1800 s makes it: createAuth hands the idle time and the switch to the cleanup.
const on = createTestApp({ sessionIdleSeconds: IDLE, staySignedIn: true });
const off = createTestApp({ sessionIdleSeconds: IDLE, staySignedIn: false });

async function cleanup(): Promise<void> {
  await pool.query(`delete from better_auth.session where id like 'ps-%'`);
  await pool.query(`delete from better_auth."user" where id = $1`, [USER]);
}

beforeAll(cleanup);
beforeEach(async () => {
  await pool.query(
    `insert into better_auth."user" (id, name, email, "emailVerified") values ($1, 'Purge', 'ps-user@example.test', true)`,
    [USER],
  );
});
afterEach(cleanup);
afterAll(async () => {
  await Promise.all([pool.end(), on.pool.end(), on.auth.closePool(), off.pool.end(), off.auth.closePool()]);
});

// Ordinary sessions of other tests that end too late would fill the batch: clean up until there are none.
async function drain(purge: () => Promise<unknown>): Promise<void> {
  for (let round = 0; round < 20; round += 1) {
    await purge();
    const { rows } = await pool.query(
      `select count(*)::int as n from better_auth.session
         where not kit_stay_signed_in and "expiresAt" > pg_catalog.now() + interval '${String(IDLE + 60)} seconds'`,
    );
    if (z.object({ n: z.number() }).parse(rows[0]).n === 0) return;
  }
}

interface Insert {
  readonly id: string;
  readonly marked: boolean;
  readonly expiresIn: string;
  readonly age?: string;
}

async function insert({ id, marked, expiresIn, age = '1 hour' }: Insert): Promise<void> {
  await pool.query(
    `insert into better_auth.session (id, "expiresAt", token, "createdAt", "updatedAt", "userId", kit_stay_signed_in)
     values ($1, pg_catalog.now() + $2::interval, $1 || '-token', pg_catalog.now() - $3::interval, pg_catalog.now(), $4, $5)`,
    [id, expiresIn, age, USER, marked],
  );
}

async function ends(id: string): Promise<{ expiresAt: Date; left: number } | undefined> {
  const { rows } = await pool.query<{ expiresAt: Date; left: number }>(
    `select "expiresAt", extract(epoch from ("expiresAt" - pg_catalog.now()))::float8 as left
       from better_auth.session where id = $1`,
    [id],
  );
  return rows[0];
}

describe('the cleanup and marked sessions', () => {
  test('stay-signed-in/AC-44: switch on: a marked session that ends in 5 days stays, a normal one goes to I', async () => {
    await drain(() => on.auth.purgeExpired());
    await insert({ id: 'ps-marked', marked: true, expiresIn: '5 days' });
    await insert({ id: 'ps-normal', marked: false, expiresIn: '5 days' });
    const before = await ends('ps-marked');

    await on.auth.purgeExpired();

    expect((await ends('ps-normal'))?.left).toBeLessThanOrEqual(IDLE);
    expect((await ends('ps-normal'))?.left).toBeGreaterThan(IDLE - 10);
    expect((await ends('ps-marked'))?.expiresAt).toStrictEqual(before?.expiresAt);
  });

  test('stay-signed-in/AC-45: switch off: a marked session that ends in 5 days is deleted, a normal one within I stays', async () => {
    await drain(() => off.auth.purgeExpired());
    await insert({ id: 'ps-marked', marked: true, expiresIn: '5 days' });
    await insert({ id: 'ps-normal', marked: false, expiresIn: '1700 seconds' });
    const before = await ends('ps-normal');
    expect(await ends('ps-marked')).toBeDefined();

    await off.auth.purgeExpired();

    expect(await ends('ps-marked')).toBeUndefined();
    expect((await ends('ps-normal'))?.expiresAt).toStrictEqual(before?.expiresAt);
  });

  test('stay-signed-in/AC-46: without the third argument, I = 1800: a marked session that ends in 1700 s is deleted too', async () => {
    const purge = createPurgeExpired(pool, IDLE);
    await drain(() => purge());
    await insert({ id: 'ps-soon', marked: true, expiresIn: '1700 seconds' });
    expect(await ends('ps-soon')).toBeDefined();

    await purge();

    expect(await ends('ps-soon')).toBeUndefined();
  });

  test('stay-signed-in/AC-47: switch on: a marked session with createdAt more than 7 days ago is deleted', async () => {
    await insert({ id: 'ps-old', marked: true, expiresIn: '1 day', age: '7 days 1 minute' });
    await insert({ id: 'ps-young', marked: true, expiresIn: '1 day', age: '6 days' });
    expect(await ends('ps-old')).toBeDefined();

    await createPurgeExpired(pool, IDLE, true)();

    expect(await ends('ps-old')).toBeUndefined();
    expect(await ends('ps-young')).toBeDefined();
  });
});
