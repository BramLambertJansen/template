import { once } from 'node:events';
import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, expect, test } from 'vitest';
import { createPool, createWithUser } from '../../src/core/api/db/testing.ts';
import { UserId } from '../../src/core/shared/ids.ts';

// An idle connection that drops (restart or failover of the database) does not stop the process: pg-pool reports it as
// 'error' on the pool, and without a listener that is an uncaught exception. Runs only via `pnpm test:db` (ADR 0044).
function url(): string {
  const value = process.env['DATABASE_URL'];
  if (value === undefined || value === '') throw new Error('DATABASE_URL ontbreekt: draai via pnpm test:db');
  return value;
}

const pool = createPool(url());
const withUser = createWithUser(pool);
const actor = { userId: UserId.parse('00000000-0000-4000-8000-000000000001'), sessionStrength: 'password' as const };

afterAll(async () => {
  await pool.end();
});

test('na het beëindigen van een idle verbinding werkt de volgende withUser()', async () => {
  await withUser(actor, async (tx) => tx.execute(sql`select 1`));
  expect(pool.idleCount).toBeGreaterThan(0);
  // Waits deterministically until the pool has reported the dropped connection (and proves that the report reaches the pool).
  const lost = once(pool, 'error');
  const admin = new pg.Client({ connectionString: url() });
  await admin.connect();
  try {
    // api_user may terminate backends of its own role; only those of this pool (application_name 'api').
    const { rows } = await admin.query<{ killed: boolean }>(
      "select pg_terminate_backend(pid) as killed from pg_stat_activity where application_name = 'api' and usename = current_user and state = 'idle'",
    );
    expect(rows.some((row) => row.killed)).toBe(true);
  } finally {
    await admin.end();
  }
  await lost;
  await expect(withUser(actor, async (tx) => tx.execute(sql`select 1`))).resolves.toBeDefined();
});
