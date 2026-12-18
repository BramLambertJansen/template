import pg from 'pg';
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { CUSTOMER_LIMITS, MAX_EMAIL_LENGTH } from '../../src/shared/limits.ts';
import { required } from '../auth/harness.ts';

// The limits in src/shared/limits.ts equal the CHECK values of public.customers (spec customers, "Data changes"; as
// files-limits.int.test.ts): one source in TypeScript, the database proves the limit. The rows go in as the user
// themselves (SET LOCAL ROLE app_authenticated in a transaction that rolls back, like the test kit). `pnpm test:db`.
const pool = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 1 });
let client: pg.PoolClient;
beforeEach(async () => {
  client = await pool.connect();
  await client.query('begin');
  await client.query(
    `insert into better_auth."user" (id, name, email, "emailVerified") values ('customers-limits', 'Limits', 'customers-limits@test.local', true)`,
  );
});
afterEach(async () => {
  try {
    await client.query('rollback');
  } finally {
    client.release();
  }
});
afterAll(async () => {
  await pool.end();
});

const sqlstate = z.object({ code: z.string() });

// Runs one insert as the user in a savepoint; returns 'ok' or the sqlstate.
async function insertState(columns: { name?: string; email?: string | null; note?: string | null }): Promise<string> {
  await client.query('savepoint attempt');
  try {
    await client.query('set local role app_authenticated');
    await client.query("select set_config('app.user_id', 'customers-limits', true)");
    await client.query('insert into public.customers (name, email, note) values ($1, $2, $3)', [
      columns.name ?? 'Customer',
      columns.email ?? null,
      columns.note ?? null,
    ]);
    return 'ok';
  } catch (error) {
    const parsed = sqlstate.safeParse(error);
    return parsed.success ? parsed.data.code : 'unknown';
  } finally {
    await client.query('rollback to savepoint attempt');
    await client.query('reset role');
  }
}

describe('limits.ts and the CHECKs of public.customers (customers/AC-16)', () => {
  test('customers/AC-16: the limits have the values of the spec', () => {
    expect(CUSTOMER_LIMITS.maxNameLength).toBe(200);
    expect(CUSTOMER_LIMITS.maxNoteLength).toBe(2000);
    expect(MAX_EMAIL_LENGTH).toBe(254);
  });

  test('customers/AC-16: the CHECKs name CUSTOMER_LIMITS.maxNameLength, MAX_EMAIL_LENGTH and CUSTOMER_LIMITS.maxNoteLength', async () => {
    const { rows } = await client.query<{ def: string }>(
      "select pg_get_constraintdef(oid) as def from pg_constraint where conrelid = 'public.customers'::regclass and contype = 'c'",
    );
    const defs = rows.map((row) => row.def);

    const has = (column: string, limit: number) =>
      defs.filter((def) => def.includes(column) && def.includes(`<= ${String(limit)}`));
    expect(has('name', CUSTOMER_LIMITS.maxNameLength)).toHaveLength(1);
    expect(has('email', MAX_EMAIL_LENGTH)).toHaveLength(1);
    expect(has('note', CUSTOMER_LIMITS.maxNoteLength)).toHaveLength(1);
  });

  test('customers/AC-16: a name of exactly maxNameLength characters succeeds, one more and an empty name fail with 23514', async () => {
    expect(await insertState({ name: 'a'.repeat(CUSTOMER_LIMITS.maxNameLength) })).toBe('ok');
    expect(await insertState({ name: 'a'.repeat(CUSTOMER_LIMITS.maxNameLength + 1) })).toBe('23514');
    expect(await insertState({ name: '' })).toBe('23514');
  });

  test('customers/AC-16: an email of exactly MAX_EMAIL_LENGTH characters succeeds, one more fails with 23514', async () => {
    expect(await insertState({ email: 'a'.repeat(MAX_EMAIL_LENGTH) })).toBe('ok');
    expect(await insertState({ email: 'a'.repeat(MAX_EMAIL_LENGTH + 1) })).toBe('23514');
  });

  test('customers/AC-16: a note of exactly maxNoteLength characters succeeds, one more fails with 23514', async () => {
    expect(await insertState({ note: 'a'.repeat(CUSTOMER_LIMITS.maxNoteLength) })).toBe('ok');
    expect(await insertState({ note: 'a'.repeat(CUSTOMER_LIMITS.maxNoteLength + 1) })).toBe('23514');
  });
});
