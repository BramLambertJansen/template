import { readFileSync } from 'node:fs';
import pg from 'pg';
import { afterAll, expect, test } from 'vitest';
import { required } from '../auth/harness.ts';

// The running server, not only the text of the Dockerfile (test/scripts/db-dockerfile.test.ts): another install step or an
// old digest under a new tag also makes the server differ from the tag (R-DB-18).
const pool = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 1 });
afterAll(async () => {
  await pool.end();
});

test('the running server has the patch that the Dockerfile names', async () => {
  const dockerfile = readFileSync(new URL('../../db/docker/Dockerfile', import.meta.url), 'utf8');
  const tag = /^FROM postgres:(\d+\.\d+)-/m.exec(dockerfile)?.[1];
  expect(tag).toBeDefined();
  // server_version is text such as "17.12 (Debian 17.12-1.pgdg12+1)".
  const { rows } = await pool.query("select split_part(current_setting('server_version'), ' ', 1) as version");
  expect(rows).toEqual([{ version: tag }]);
});
