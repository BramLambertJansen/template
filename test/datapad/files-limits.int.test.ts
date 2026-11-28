import pg from 'pg';
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { MAX_FILE_BYTES, MAX_FILENAME_LENGTH } from '../../src/core/shared/limits.ts';
import { required } from '../auth/harness.ts';

// De grenzen in src/core/shared/limits.ts zijn gelijk aan de CHECK-waarden van public.files (spec bestandsopslag, "Grenzen";
// zoals bij de audit log in audit-limits.int.test.ts): één bron in TypeScript, de database bewijst de grens. De rijen gaan als
// de gebruiker zelf erin (SET LOCAL ROLE app_authenticated in een transactie die terugdraait, zoals de testkit). `pnpm test:db`.
const pool = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 1 });
let client: pg.PoolClient;
beforeEach(async () => {
  client = await pool.connect();
  await client.query('begin');
  await client.query(
    `insert into better_auth."user" (id, name, email, "emailVerified") values ('files-limits', 'Limieten', 'files-limits@test.local', true)`,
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

// Voert één insert als de gebruiker uit in een savepoint; geeft 'ok' of de sqlstate.
async function insertState(columns: { filename?: string; contentType?: string; sizeBytes?: number }): Promise<string> {
  await client.query('savepoint poging');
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
    return parsed.success ? parsed.data.code : 'onbekend';
  } finally {
    await client.query('rollback to savepoint poging');
    await client.query('reset role');
  }
}

describe('limits.ts en de CHECKs van public.files (files/AC-9, files/AC-20)', () => {
  test('files/AC-9: de CHECK op size_bytes noemt MAX_FILE_BYTES, die op filename MAX_FILENAME_LENGTH', async () => {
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

  test('files/AC-9: size_bytes van precies MAX_FILE_BYTES slaagt, één byte meer faalt met 23514', async () => {
    expect(await insertState({ sizeBytes: MAX_FILE_BYTES })).toBe('ok');
    expect(await insertState({ sizeBytes: MAX_FILE_BYTES + 1 })).toBe('23514');
    expect(await insertState({ sizeBytes: 0 })).toBe('23514');
  });

  test('files/AC-20: een bestandsnaam van precies MAX_FILENAME_LENGTH tekens slaagt, één teken meer en een lege naam falen met 23514', async () => {
    expect(await insertState({ filename: 'a'.repeat(MAX_FILENAME_LENGTH) })).toBe('ok');
    expect(await insertState({ filename: 'a'.repeat(MAX_FILENAME_LENGTH + 1) })).toBe('23514');
    expect(await insertState({ filename: '' })).toBe('23514');
  });

  test('files/AC-20: content_type van precies 255 tekens slaagt, 256 faalt met 23514 (spec: 1 t/m 255)', async () => {
    expect(await insertState({ contentType: 'a'.repeat(255) })).toBe('ok');
    expect(await insertState({ contentType: 'a'.repeat(256) })).toBe('23514');
  });
});
