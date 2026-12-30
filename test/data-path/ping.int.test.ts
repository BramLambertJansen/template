import pg from 'pg';
import { afterAll, describe, expect, test } from 'vitest';
import { createPing, type Ping } from '../../src/core/api/db/testing.ts';

// Readiness (ADR 0049): the ping of GET /api/ready succeeds as api_user, directly and via PgBouncer (transaction mode), and
// fails on a refused login. Runs only via `pnpm test:db` in the runner (ADR 0044).
const TIMEOUT_MS = 900;

function url(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} missing: run via pnpm test:db`);
  return value;
}

const pings: Ping[] = [];
function ping(connectionString: string): Ping {
  const created = createPing(connectionString, TIMEOUT_MS);
  pings.push(created);
  return created;
}

afterAll(async () => {
  await Promise.all(pings.map(async (created) => created.end()));
});

describe.each([
  { name: 'direct', variable: 'DATABASE_URL' },
  { name: 'via PgBouncer (transaction mode)', variable: 'POOLER_DATABASE_URL' },
])('ping $name', ({ variable }) => {
  test('succeeds as api_user without withUser(), also repeated on the same connection', async () => {
    const { ping: run } = ping(url(variable));
    await expect(run()).resolves.toBeUndefined();
    await expect(run()).resolves.toBeUndefined();
  });

  test('fails on a refused login', async () => {
    const bad = new URL(url(variable));
    // The correct password with one extra character: the same role, but Postgres refuses the login (scram).
    bad.password += 'x';
    await expect(ping(bad.toString()).ping()).rejects.toThrow();
  });
});

test('an idle connection that drops does not stop the process; the next ping reconnects', async () => {
  const { ping: run } = ping(url('DATABASE_URL'));
  await run();
  const admin = new pg.Client({ connectionString: url('DATABASE_URL') });
  await admin.connect();
  try {
    // api_user may terminate backends of its own role; only the one of the ping (application_name).
    const { rows } = await admin.query<{ killed: boolean }>(
      "select pg_terminate_backend(pid) as killed from pg_stat_activity where application_name = 'readiness' and usename = current_user",
    );
    expect(rows.some((row) => row.killed)).toBe(true);
  } finally {
    await admin.end();
  }
  await new Promise((resolve) => setTimeout(resolve, 100));
  await expect(run()).resolves.toBeUndefined();
});
