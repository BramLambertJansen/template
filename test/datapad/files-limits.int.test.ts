import pg from 'pg';
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { MAX_FILE_BYTES, MAX_FILENAME_LENGTH } from '../../src/core/shared/limits.ts';
import { required } from '../auth/harness.ts';

// The limits in src/core/shared/limits.ts equal the CHECK values of public.files (spec bestandsopslag, "Grenzen";
// as for the audit log in audit-limits.int.test.ts): one source in TypeScript, the database proves the limit. The rows go in as
// the user themselves (SET LOCAL ROLE app_authenticated in a transaction that rolls back, like the test kit). `pnpm test:db`.
const pool = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 1 });
let client: pg.PoolClient;
beforeEach(async () => {
  client = await pool.connect();
  await client.query('begin');
  await client.query(
    `insert into better_auth."user" (id, name, email, "emailVerified") values ('files-limits', 'Limits', 'files-limits@test.local', true)`,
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
async function insertState(columns: { filename?: string; contentType?: string; sizeBytes?: number }): Promise<string> {
  await client.query('savepoint attempt');
  try {
    await client.query('set local role app_authenticated');
    await client.query("select set_config('app.user_id', 'files-limits', true)");
    await client.query(
      `insert into public.files (filename, content_type, size_bytes, upload_expires_at)
       values ($1, $2, $3, now() + interval '1 day')`,
      [columns.filename ?? 'a.pdf', columns.contentType ?? 'application/pdf', columns.sizeBytes ?? 1],
    );
    return 'ok';
  } catch (error) {
    const parsed = sqlstate.safeParse(error);
    return parsed.success ? parsed.data.code : 'unknown';
  } finally {
    await client.query('rollback to savepoint attempt');
    await client.query('reset role');
  }
}

describe('limits.ts and the CHECKs of public.files (files/AC-9, files/AC-20)', () => {
  test('files/AC-9: the CHECK on size_bytes names MAX_FILE_BYTES, the one on filename MAX_FILENAME_LENGTH', async () => {
    const { rows } = await client.query<{ def: string }>(
      "select pg_get_constraintdef(oid) as def from pg_constraint where conrelid = 'public.files'::regclass and contype = 'c'",
    );
    const defs = rows.map((row) => row.def);

    expect(
      defs.filter((def) => def.includes('size_bytes') && def.includes(`<= ${String(MAX_FILE_BYTES)}`)),
    ).toHaveLength(1);
    expect(
      defs.filter((def) => def.includes('filename') && def.includes(`<= ${String(MAX_FILENAME_LENGTH)}`)),
    ).toHaveLength(1);
  });

  test('files/AC-9: size_bytes of exactly MAX_FILE_BYTES succeeds, one byte more fails with 23514', async () => {
    expect(await insertState({ sizeBytes: MAX_FILE_BYTES })).toBe('ok');
    expect(await insertState({ sizeBytes: MAX_FILE_BYTES + 1 })).toBe('23514');
    expect(await insertState({ sizeBytes: 0 })).toBe('23514');
  });

  test('files/AC-20: a filename of exactly MAX_FILENAME_LENGTH characters succeeds, one character more and an empty name fail with 23514', async () => {
    expect(await insertState({ filename: 'a'.repeat(MAX_FILENAME_LENGTH) })).toBe('ok');
    expect(await insertState({ filename: 'a'.repeat(MAX_FILENAME_LENGTH + 1) })).toBe('23514');
    expect(await insertState({ filename: '' })).toBe('23514');
  });

  test('files/AC-20: content_type of exactly 255 characters succeeds, 256 fails with 23514 (spec: 1 through 255)', async () => {
    expect(await insertState({ contentType: 'a'.repeat(255) })).toBe('ok');
    expect(await insertState({ contentType: 'a'.repeat(256) })).toBe('23514');
  });
});
