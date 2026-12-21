import pg from 'pg';
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { MAX_EMAIL_LENGTH } from '../../src/core/shared/limits.ts';
import { CUSTOMER_NAME_MAX_LENGTH, CUSTOMER_NOTE_MAX_LENGTH } from '../../src/shared/limits.ts';
import { required } from '../auth/harness.ts';

// The limits in src/shared/limits.ts (and MAX_EMAIL_LENGTH of the core) equal the CHECK values of public.customers (spec
// customers, AC-11, R-CODE-07): one source in TypeScript, the database proves the limit. Two ways: the constraint
// definitions are read from the catalogue and compared with the constants, and a row at the limit goes in while a row one
// over it is refused with 23514. The rows go in as the user themselves (SET LOCAL ROLE app_authenticated in a transaction
// that rolls back, like the test kit). `pnpm test:db`.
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
type Column = 'name' | 'email' | 'note';

// Runs one insert as the user in a savepoint; returns 'ok' or the sqlstate.
async function insertState(values: { name?: string; email?: string | null; note?: string | null }): Promise<string> {
  await client.query('savepoint attempt');
  try {
    await client.query('set local role app_authenticated');
    await client.query("select set_config('app.user_id', 'customers-limits', true)");
    await client.query('insert into public.customers (name, email, note) values ($1, $2, $3)', [
      values.name ?? 'Jansen BV',
      values.email ?? null,
      values.note ?? null,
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

// An email of exactly `length` characters (the database does not check the shape, only the length).
const emailOfLength = (length: number) => `${'a'.repeat(length - '@x.test'.length)}@x.test`;

// The CHECK definitions per column (a CHECK on exactly one column), as the catalogue prints them.
async function checkDefinitions(): Promise<Record<Column, string[]>> {
  const { rows } = await client.query<{ column: string; def: string }>(
    `select a.attname::text as "column", pg_get_constraintdef(k.oid) as def
     from pg_catalog.pg_constraint k
     join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attnum = any (k.conkey)
     where k.conrelid = 'public.customers'::regclass and k.contype = 'c' and cardinality(k.conkey) = 1`,
  );
  const per: Record<Column, string[]> = { name: [], email: [], note: [] };
  for (const row of rows) {
    if (row.column === 'name' || row.column === 'email' || row.column === 'note') per[row.column].push(row.def);
  }
  return per;
}

// The numbers a definition compares a length with: `<= 200`, `>= 1`.
const upperBounds = (defs: readonly string[]) =>
  defs.flatMap((def) => [...def.matchAll(/<=\s*(\d+)/g)].map((match) => Number(match[1])));

describe('limits.ts and the CHECKs of public.customers (customers/AC-11)', () => {
  test('customers/AC-11: the CHECK on name names CUSTOMER_NAME_MAX_LENGTH, on email MAX_EMAIL_LENGTH, on note CUSTOMER_NOTE_MAX_LENGTH', async () => {
    const defs = await checkDefinitions();

    expect(upperBounds(defs.name)).toStrictEqual([CUSTOMER_NAME_MAX_LENGTH]);
    expect(upperBounds(defs.email)).toStrictEqual([MAX_EMAIL_LENGTH]);
    expect(upperBounds(defs.note)).toStrictEqual([CUSTOMER_NOTE_MAX_LENGTH]);
  });

  test('customers/AC-11: the name is checked on its trimmed length and may not be empty', async () => {
    const defs = await checkDefinitions();

    expect(defs.name.join(' ')).toMatch(/btrim/);
    expect(defs.name.join(' ')).toMatch(/>=\s*1\b/);
  });

  test('customers/AC-11: a name of exactly CUSTOMER_NAME_MAX_LENGTH goes in, one more is refused with 23514', async () => {
    expect(await insertState({ name: 'n'.repeat(CUSTOMER_NAME_MAX_LENGTH) })).toBe('ok');
    expect(await insertState({ name: 'n'.repeat(CUSTOMER_NAME_MAX_LENGTH + 1) })).toBe('23514');
  });

  test('customers/AC-11: an email of exactly MAX_EMAIL_LENGTH goes in, one more is refused with 23514', async () => {
    expect(await insertState({ email: emailOfLength(MAX_EMAIL_LENGTH) })).toBe('ok');
    expect(await insertState({ email: emailOfLength(MAX_EMAIL_LENGTH + 1) })).toBe('23514');
  });

  test('customers/AC-11: a note of exactly CUSTOMER_NOTE_MAX_LENGTH goes in, one more is refused with 23514', async () => {
    expect(await insertState({ note: 'o'.repeat(CUSTOMER_NOTE_MAX_LENGTH) })).toBe('ok');
    expect(await insertState({ note: 'o'.repeat(CUSTOMER_NOTE_MAX_LENGTH + 1) })).toBe('23514');
  });
});
