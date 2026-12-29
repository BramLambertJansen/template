import pg from 'pg';
import { afterAll, expect, test } from 'vitest';
import { pgTapSources, policiesWithoutTest } from '../../scripts/kit/check-policies.mjs';
import { required } from '../auth/harness.ts';

// check-policies against the migrated database: every policy in public and app has a pgTAP assert by name.
const pool = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 1 });
afterAll(async () => {
  await pool.end();
});

test('every RLS policy has a pgTAP test that names it', async () => {
  const { rows } = await pool.query<{ policyname: string }>(
    "select policyname from pg_policies where schemaname in ('public', 'app') order by policyname",
  );
  const policies = rows.map((row) => row.policyname);

  expect(policies.length).toBeGreaterThan(0);
  expect(policiesWithoutTest(policies, pgTapSources())).toStrictEqual([]);
});
