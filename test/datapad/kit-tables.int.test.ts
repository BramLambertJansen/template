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
    // The tables the generator reads (scripts/db-introspect.mjs); dbmate's own bookkeeping is not one of them.
    const { rows } = await pool.query<{ name: string }>(`
      select table_schema || '.' || table_name as name
      from information_schema.tables
      where table_schema in ('public', 'app') and table_type in ('BASE TABLE', 'VIEW')
        and not (table_schema = 'public' and table_name = 'schema_migrations')`);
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
