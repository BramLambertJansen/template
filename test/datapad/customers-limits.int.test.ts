import pg from 'pg';
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { MAX_EMAIL_LENGTH } from '../../src/core/shared/limits.ts';
import { required } from '../auth/harness.ts';

// The limits in src/shared/limits.ts (CUSTOMER_LIMITS) and src/core/shared/limits.ts (MAX_EMAIL_LENGTH) equal the CHECK
// values of public.customers (spec customers, customers/AC-10; as in files-limits.int.test.ts): one source in TypeScript,
// the database proves the limit. The literal values (200, 2000, 254) are the spec; the test also names the constants, but
// reads CUSTOMER_LIMITS through a dynamic import so that a missing module is an assertion failure and not an import
// error. The rows go in as the user themselves (SET LOCAL ROLE app_authenticated in a transaction that rolls back).
// `pnpm test:db`.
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
const limitsModule = z.object({
  CUSTOMER_LIMITS: z.object({ nameMax: z.number(), noteMax: z.number(), pageSize: z.number() }),
});

const NAME_MAX = 200;
const NOTE_MAX = 2000;
const EMAIL_MAX = 254;

// A valid address of exactly `total` characters (local part 64, labels of at most 63).
function emailOf(total: number): string {
  const rest = total - (64 + 1 + 63 + 1 + 63 + 1);
  return `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(rest)}`;
}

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

describe('limits.ts and the CHECKs of public.customers (customers/AC-10)', () => {
  test('customers/AC-10: CUSTOMER_LIMITS equals the spec values and MAX_EMAIL_LENGTH is 254', async () => {
    const loaded = limitsModule.parse(await import('../../src/shared/limits.ts'));

    expect(loaded.CUSTOMER_LIMITS).toMatchObject({ nameMax: NAME_MAX, noteMax: NOTE_MAX, pageSize: 25 });
    expect(MAX_EMAIL_LENGTH).toBe(EMAIL_MAX);
  });

  test('customers/AC-10: the CHECKs name the values of CUSTOMER_LIMITS and MAX_EMAIL_LENGTH', async () => {
    const loaded = limitsModule.parse(await import('../../src/shared/limits.ts'));
    const { rows } = await client.query<{ def: string }>(
      "select pg_get_constraintdef(oid) as def from pg_constraint where conrelid = 'public.customers'::regclass and contype = 'c'",
    );
    const defs = rows.map((row) => row.def);

    expect(
      defs.filter((def) => def.includes('name') && def.includes(`<= ${String(loaded.CUSTOMER_LIMITS.nameMax)}`)),
    ).toHaveLength(1);
    expect(
      defs.filter((def) => def.includes('note') && def.includes(`<= ${String(loaded.CUSTOMER_LIMITS.noteMax)}`)),
    ).toHaveLength(1);
    expect(defs.filter((def) => def.includes('email') && def.includes(`<= ${String(MAX_EMAIL_LENGTH)}`))).toHaveLength(
      1,
    );
  });

  test('customers/AC-10: a name of exactly 200 characters succeeds, 201 and an empty or blank name fail with 23514', async () => {
    expect(await insertState({ name: 'n'.repeat(NAME_MAX) })).toBe('ok');
    expect(await insertState({ name: 'n'.repeat(NAME_MAX + 1) })).toBe('23514');
    expect(await insertState({ name: '' })).toBe('23514');
    expect(await insertState({ name: '   ' })).toBe('23514');
  });

  test('customers/AC-10: a note of exactly 2000 characters succeeds, 2001 and an empty note fail with 23514, null is allowed', async () => {
    expect(await insertState({ note: 'x'.repeat(NOTE_MAX) })).toBe('ok');
    expect(await insertState({ note: 'x'.repeat(NOTE_MAX + 1) })).toBe('23514');
    expect(await insertState({ note: '' })).toBe('23514');
    expect(await insertState({ note: null })).toBe('ok');
  });

  test('customers/AC-10: an email of exactly 254 characters succeeds, 255 fails with 23514, null is allowed, an address without @ fails', async () => {
    expect(await insertState({ email: emailOf(EMAIL_MAX) })).toBe('ok');
    expect(await insertState({ email: emailOf(EMAIL_MAX + 1) })).toBe('23514');
    expect(await insertState({ email: null })).toBe('ok');
    expect(await insertState({ email: 'no-at-sign.example' })).toBe('23514');
    expect(await insertState({ email: '@example.test' })).toBe('23514');
  });
});
