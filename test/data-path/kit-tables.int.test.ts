import { expect, test } from 'vitest';
import { KIT_TABLES } from '../../scripts/db/kit-tables.mjs';
import { createPool } from '../../src/core/api/db/testing.ts';

// Spec account-module, AC-4: the fixed list of the kit is complete. This test stays in the template: an app has tables
// of its own. That the assembly leaves it out is checked on the host, in test/scripts/schema-source.test.ts (the database
// runner has no .kit/ or starter/).

test('account-module/AC-4: every table and view of the migrated database is on the kit list, and no other name', async () => {
  const url = process.env['MIGRATOR_DATABASE_URL'];
  expect(url, 'MIGRATOR_DATABASE_URL: run via pnpm test:db').toBeDefined();
  const pool = createPool(url ?? '');
  try {
    // From pg_class, not from information_schema as the generator does: that view leaves out materialized views and what
    // this role has no right on. dbmate's own bookkeeping is not a table of the kit.
    const { rows } = await pool.query<{ name: string }>(`
      select n.nspname || '.' || c.relname as name
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('public', 'app') and c.relkind in ('r', 'p', 'v', 'm', 'f')
        and not (n.nspname = 'public' and c.relname = 'schema_migrations')`);
    const inDatabase = rows.map((row) => row.name);
    const listed = Object.keys(KIT_TABLES);

    expect({
      notOnTheList: inDatabase.filter((name) => !listed.includes(name)),
      notInTheDatabase: listed.filter((name) => !inDatabase.includes(name)),
    }).toStrictEqual({ notOnTheList: [], notInTheDatabase: [] });
  } finally {
    await pool.end();
  }
});
