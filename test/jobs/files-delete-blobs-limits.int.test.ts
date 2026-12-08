import pg from 'pg';
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { FILE_DELETION_BATCH, FILE_DELETION_CLAIM_SECONDS } from '../../src/shared/limits.ts';
import { required } from './harness.ts';

// The fixed limits in app.claim_file_deletions equal the constants in src/shared/limits.ts (R-CODE-07; spec
// bestandsopslag, part C): the upper bound of p_limit and the lease of a claim. One transaction as app_migrator that rolls back
// (`pnpm test:db`, ADR 0044): sample rows as app_definer, the claim as app_jobs (db/init/02-test-tools.sql).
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

const KEY = 'files/00000000-0000-4000-8000-00000000f0d1';

// A claim as app_jobs in a savepoint; returns '00000' or the SQLSTATE.
async function claimAs(limit: number): Promise<string> {
  await client.query('savepoint claim');
  try {
    await client.query('set local role app_jobs');
    await client.query('select * from app.claim_file_deletions($1, 0)', [limit]);
    await client.query('release savepoint claim');
    await client.query('reset role');
    return '00000';
  } catch (error) {
    await client.query('rollback to savepoint claim');
    await client.query('reset role');
    return z.object({ code: z.string() }).parse(error).code;
  }
}

describe('app.claim_file_deletions is gelijk aan limits.ts', () => {
  test('p_limit: FILE_DELETION_BATCH slaagt, één meer faalt met 22023', async () => {
    expect(await claimAs(FILE_DELETION_BATCH)).toBe('00000');
    expect(await claimAs(FILE_DELETION_BATCH + 1)).toBe('22023');
  });

  test('de lease: claimed_until ligt FILE_DELETION_CLAIM_SECONDS na now()', async () => {
    await client.query('set local role app_definer');
    await client.query('delete from app.file_deletions');
    await client.query(
      `insert into app.file_deletions (storage_key, queued_at) values ($1, now() - interval '1 hour')`,
      [KEY],
    );
    await client.query('reset role');
    expect(await claimAs(1)).toBe('00000');
    await client.query('set local role app_definer');
    const { rows } = await client.query(
      'select extract(epoch from claimed_until - now())::float8 as seconds from app.file_deletions where storage_key = $1',
      [KEY],
    );
    await client.query('reset role');
    expect(z.object({ seconds: z.number() }).parse(rows[0]).seconds).toBe(FILE_DELETION_CLAIM_SECONDS);
  });
});
