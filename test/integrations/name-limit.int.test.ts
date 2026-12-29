import pg from 'pg';
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'vitest';
import { INTEGRATION_NAME_MAX_LENGTH } from '../../src/core/shared/limits.ts';
import { required } from '../auth/harness.ts';

// Spec koppelingsregister, "Also affects": INTEGRATION_NAME_MAX_LENGTH in src/core/shared/limits.ts equals the CHECK on
// app.integration_switches.name and the name check of the functions (shape of test/data-path/audit-limits.int.test.ts).
// As app_migrator in a transaction that rolls back (`pnpm test:db`).
const pool = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 1 });
let client: pg.PoolClient;
beforeEach(async () => {
  client = await pool.connect();
  await client.query('begin');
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

// Runs one statement in a savepoint; returns 'ok' or the sqlstate.
async function stateOf(statement: string, values: unknown[], role?: string): Promise<string> {
  await client.query('savepoint attempt');
  try {
    if (role !== undefined) await client.query(`set local role ${role}`);
    await client.query(statement, values);
    return 'ok';
  } catch (error) {
    return error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : 'unknown';
  } finally {
    await client.query('rollback to savepoint attempt');
  }
}

const atLimit = 'a'.repeat(INTEGRATION_NAME_MAX_LENGTH);
const overLimit = 'a'.repeat(INTEGRATION_NAME_MAX_LENGTH + 1);

describe('limits.ts and the CHECK of app.integration_switches', () => {
  test('the CHECK on name names INTEGRATION_NAME_MAX_LENGTH', async () => {
    const { rows } = await client.query<{ def: string }>(
      "select pg_get_constraintdef(oid) as def from pg_constraint where conrelid = 'app.integration_switches'::regclass and contype = 'c'",
    );

    expect(rows.map((row) => row.def).filter((def) => def.includes(String(INTEGRATION_NAME_MAX_LENGTH)))).toHaveLength(
      1,
    );
  });

  test('a name of exactly INTEGRATION_NAME_MAX_LENGTH characters fits in the table, one character more fails with 23514', async () => {
    const insert = 'insert into app.integration_switches (name, enabled) values ($1, true)';

    expect(await stateOf(insert, [atLimit], 'app_definer')).toBe('ok');
    expect(await stateOf(insert, [overLimit], 'app_definer')).toBe('23514');
  });

  test('app.set_integration_enabled: exactly the limit is allowed, one character more is 22023', async () => {
    const call = 'select app.set_integration_enabled($1, true)';

    expect(await stateOf(call, [atLimit])).toBe('ok');
    expect(await stateOf(call, [overLimit])).toBe('22023');
  });
});
