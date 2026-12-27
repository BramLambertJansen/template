import pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createPurgeExpired } from '../../src/core/api/auth/purge.ts';
import { AUTH_RATE_LIMIT_KEEP_SECONDS, MAX_PURGE_BATCH } from '../../src/core/shared/limits.ts';
import { CORE_JOB_KEYS } from '../../src/core/api/jobs/index.ts';
import { Browser, createTestApp } from '../auth/harness.ts';
import { holdJobLock, required } from './harness.ts';

// purgeExpired() for better_auth (spec achtergrondtaken, part D: jobs/AC-34 through jobs/AC-38): as auth_service on the pool of
// Better Auth, in batches under the lock of core.purge_auth. Real database (`pnpm test:db`); what the tests commit they clean up.
const pool = new pg.Pool({ connectionString: required('AUTH_DATABASE_URL'), max: 4 });
const purgeExpired = createPurgeExpired(pool);
const USER = 'pa-user';

const count = z.object({ n: z.number() });
async function countRows(table: string, where: string): Promise<number> {
  const { rows } = await pool.query(`select count(*)::int as n from ${table} where ${where}`);
  return count.parse(rows[0]).n;
}

async function cleanup(): Promise<void> {
  await pool.query(`delete from better_auth.session where id like 'pa-%'`);
  await pool.query(`delete from better_auth.verification where id like 'pa-%'`);
  await pool.query(`delete from better_auth."rateLimit" where id like 'pa-%'`);
  await pool.query(`delete from better_auth."user" where id = $1`, [USER]);
}

beforeAll(async () => {
  await cleanup();
  // Expired rows of other tests do not count in the numbers below.
  await purgeExpired();
});
beforeEach(async () => {
  await pool.query(
    `insert into better_auth."user" (id, name, email, "emailVerified") values ($1, 'Purge', 'pa-user@example.test', true)`,
    [USER],
  );
});
afterEach(cleanup);
afterAll(async () => {
  await cleanup();
  await pool.end();
});

// Sets up n sessions with their own id prefix.
// What the test reads from a vi.spyOn on client.query: the arguments of each call.
interface QuerySpy {
  readonly mock: { readonly calls: readonly (readonly unknown[])[] };
}

interface SessionAge {
  readonly createdAgo: string;
  readonly expiresIn: string;
}

async function insertSessions(prefix: string, n: number, age: SessionAge): Promise<void> {
  await pool.query(
    `insert into better_auth.session (id, "expiresAt", token, "createdAt", "updatedAt", "userId")
     select $1 || g, pg_catalog.now() + $4::interval, $1 || 'token-' || g, pg_catalog.now() - $3::interval, pg_catalog.now(), $5
     from generate_series(1, $2::int) g`,
    [prefix, n, age.createdAgo, age.expiresIn, USER],
  );
}

describe('sessions and verifications (jobs/AC-34)', () => {
  test('jobs/AC-34: an expired session, and a session older than 7 days with expiresAt in the future, disappear; one of 6 days stays', async () => {
    await insertSessions('pa-expired-', 1, { createdAgo: '1 hour', expiresIn: '-1 minute' });
    await insertSessions('pa-old-', 1, { createdAgo: '7 days 1 minute', expiresIn: '1 day' });
    await insertSessions('pa-young-', 1, { createdAgo: '6 days', expiresIn: '1 day' });

    const report = await purgeExpired();

    expect(report.session).toBeGreaterThanOrEqual(2);
    expect(await countRows('better_auth.session', `id = 'pa-expired-1'`)).toBe(0);
    expect(await countRows('better_auth.session', `id = 'pa-old-1'`)).toBe(0);
    expect(await countRows('better_auth.session', `id = 'pa-young-1'`)).toBe(1);
  });

  test('jobs/AC-34: verifications with expiresAt in the past disappear, a valid one (invitation link) stays', async () => {
    await pool.query(
      `insert into better_auth.verification (id, identifier, value, "expiresAt") values
         ('pa-verify-expired', 'pa-i-1', 'v', pg_catalog.now() - interval '1 minute'),
         ('pa-verify-valid', 'pa-i-2', 'v', pg_catalog.now() + interval '1 day')`,
    );

    const report = await purgeExpired();

    expect(report.verification).toBeGreaterThanOrEqual(1);
    expect(await countRows('better_auth.verification', `id = 'pa-verify-expired'`)).toBe(0);
    expect(await countRows('better_auth.verification', `id = 'pa-verify-valid'`)).toBe(1);
  });
});

describe('rateLimit (jobs/AC-35)', () => {
  test('jobs/AC-35: a row with lastRequest of 61 s ago disappears, one of 59 s ago stays', async () => {
    expect(AUTH_RATE_LIMIT_KEEP_SECONDS).toBe(60);
    await pool.query(
      `insert into better_auth."rateLimit" (id, key, count, "lastRequest") values
         ('pa-rl-old', 'pa-key-old', 1, (extract(epoch from pg_catalog.now()) * 1000)::bigint - 61000),
         ('pa-rl-new', 'pa-key-new', 1, (extract(epoch from pg_catalog.now()) * 1000)::bigint - 59000)`,
    );

    const report = await purgeExpired();

    expect(report.rateLimit).toBeGreaterThanOrEqual(1);
    expect(await countRows('better_auth."rateLimit"', `id = 'pa-rl-old'`)).toBe(0);
    expect(await countRows('better_auth."rateLimit"', `id = 'pa-rl-new'`)).toBe(1);
  });
});

describe('cleanup does not shorten a running window (jobs/AC-36)', () => {
  test('jobs/AC-36: four anonymous requests to /api/auth/forget-password/x within 60 s give 429 on the fourth, also with purgeExpired() in between', async () => {
    const { app, auth, pool: appPool } = createTestApp();
    const browser = new Browser(app);
    try {
      const statuses: number[] = [];
      for (let attempt = 0; attempt < 4; attempt += 1) {
        if (attempt === 3) await auth.purgeExpired();
        statuses.push((await browser.post('/api/auth/forget-password/x', {})).status);
      }

      expect(statuses.slice(0, 3)).not.toContain(429);
      expect(statuses[3]).toBe(429);
    } finally {
      await pool.query(`delete from better_auth."rateLimit" where key like $1`, [`${browser.ip}%`]);
      await Promise.all([appPool.end(), auth.closePool()]);
    }
  });
});

describe('batches (jobs/AC-37)', () => {
  test('jobs/AC-37: 1001 expired sessions are gone after one call, in two transactions; the report counts 1001', async () => {
    await insertSessions('pa-batch-', MAX_PURGE_BATCH + 1, { createdAgo: '2 hours', expiresIn: '-1 minute' });
    await insertSessions('pa-valid-', 1, { createdAgo: '1 hour', expiresIn: '1 day' });
    const spied = new WeakSet<pg.PoolClient>();
    const spies: QuerySpy[] = [];
    pool.on('acquire', (client) => {
      if (spied.has(client)) return;
      spied.add(client);
      spies.push(vi.spyOn(client, 'query'));
    });

    try {
      const report = await purgeExpired();

      expect(report.session).toBe(MAX_PURGE_BATCH + 1);
      expect(await countRows('better_auth.session', `id like 'pa-batch-%'`)).toBe(0);
      expect(await countRows('better_auth.session', `id = 'pa-valid-1'`)).toBe(1);
      // Two batches for the sessions, one empty batch for verifications and one for rateLimit: each its own transaction.
      const commits = spies.flatMap((spy) => spy.mock.calls).filter((call) => call[0] === 'commit');
      expect(commits).toHaveLength(4);
    } finally {
      pool.removeAllListeners('acquire');
      vi.restoreAllMocks();
    }
  });
});

describe('two concurrent calls (jobs/AC-38)', () => {
  test('jobs/AC-38: two calls at once delete at least one full batch, no row twice and no valid row, and the next call clears what they left', async () => {
    const expired = 2 * MAX_PURGE_BATCH + 500;
    await insertSessions('pa-race-', expired, { createdAgo: '2 hours', expiresIn: '-1 minute' });
    await insertSessions('pa-racevalid-', 3, { createdAgo: '1 hour', expiresIn: '1 day' });

    const reports = await Promise.all([purgeExpired(), purgeExpired()]);

    const deleted = reports.reduce((sum, report) => sum + report.session, 0);
    const left = await countRows('better_auth.session', `id like 'pa-race-%'`);
    expect(deleted).toBeGreaterThanOrEqual(MAX_PURGE_BATCH);
    expect(deleted + left).toBe(expired);

    // All tables share one lock: a call busy with another table makes the other call skip the rest of its sessions
    // until the next round (spec achtergrondtaken, part D). So the two may leave rows; a call on its own takes them all.
    expect((await purgeExpired()).session).toBe(left);
    expect(await countRows('better_auth.session', `id like 'pa-race-%'`)).toBe(0);
    expect(await countRows('better_auth.session', `id like 'pa-racevalid-%'`)).toBe(3);
  }, 30_000);

  test('jobs/AC-38: a call that finds the lock held deletes nothing in any table, and the next call clears the rows', async () => {
    await insertSessions('pa-held-', 1, { createdAgo: '2 hours', expiresIn: '-1 minute' });
    await pool.query(
      `insert into better_auth.verification (id, identifier, value, "expiresAt")
       values ('pa-held-verify', 'pa-i-held', 'v', pg_catalog.now() - interval '1 minute')`,
    );
    await pool.query(
      `insert into better_auth."rateLimit" (id, key, count, "lastRequest")
       values ('pa-held-rl', 'pa-key-held', 1, (extract(epoch from pg_catalog.now()) * 1000)::bigint - 61000)`,
    );
    const heldRows = async () => [
      await countRows('better_auth.session', `id = 'pa-held-1'`),
      await countRows('better_auth.verification', `id = 'pa-held-verify'`),
      await countRows('better_auth."rateLimit"', `id = 'pa-held-rl'`),
    ];

    const holder = await holdJobLock(CORE_JOB_KEYS.purgeAuth);
    try {
      expect(await purgeExpired()).toEqual({ session: 0, verification: 0, rateLimit: 0 });
      expect(await heldRows()).toEqual([1, 1, 1]);
    } finally {
      await holder.release();
    }

    await purgeExpired();
    expect(await heldRows()).toEqual([0, 0, 0]);
  });
});
