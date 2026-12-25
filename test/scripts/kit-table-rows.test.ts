import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { KIT_TABLES as GENERATOR_TABLES } from '../../scripts/db/kit-tables.mjs';

// Spec kit-app-parts, PR 2: the kit tables are written out in db/tests/kit/tables.psql. The snapshot of the template has
// only kit tables, so both lists are equal here; an app has own tables, so this test stays in the template.
const REPO = path.join(import.meta.dirname, '../..');
const KIT_TABLES = path.join(REPO, 'db/tests/kit/tables.psql');

/** The tables and views of `public` and `app` that the snapshot creates. */
function snapshotTables(): string[] {
  const snapshot = readFileSync(path.join(REPO, 'db/schema.snapshot.sql'), 'utf8');
  const created = /^CREATE (?:UNLOGGED )?(?:TABLE|(?:MATERIALIZED )?VIEW|FOREIGN TABLE) ((?:public|app)\.[\w"]+)/gm;
  return [...snapshot.matchAll(created)].map((match) => match[1] ?? '').sort();
}

/** The names in the one `insert into kit_tables … values` of the kit file. */
function kitTables(source: string): string[] {
  const code = source.replace(/--.*$/gm, '');
  const inserts = [...code.matchAll(/insert\s+into\s+kit_tables\b[^;]*?\bvalues\b([^;]*);/gi)];
  expect(inserts, 'one insert into kit_tables').toHaveLength(1);
  return [...(inserts[0]?.[1] ?? '').matchAll(/'((?:[^']|'')*)'/g)].map((match) => match[1] ?? '').sort();
}

test('kit-app-parts/AC-27: the kit table list equals the tables and views of public and app in the snapshot', () => {
  expect(existsSync(KIT_TABLES), 'db/tests/kit/tables.psql exists').toBe(true);
  const source = readFileSync(KIT_TABLES, 'utf8');
  const expected = snapshotTables();

  expect(expected).toEqual(expect.arrayContaining(['app.rate_limits', 'public.schema_migrations', 'app.accounts']));
  expect(source).toMatch(/create\s+temp(?:orary)?\s+table\s+kit_tables\s*\(\s*table_name\s+text\s+primary\s+key\s*\)/i);
  expect(kitTables(source)).toStrictEqual(expected);
});

// The schema generator splits on its own list; dbmate's table is in no generated file, so only the pgTAP list has it.
test('kit-app-parts/AC-27: the kit table list equals the list of the schema generator plus the table of dbmate', () => {
  const expected = [...Object.keys(GENERATOR_TABLES), 'public.schema_migrations'].sort();

  expect(kitTables(readFileSync(KIT_TABLES, 'utf8'))).toStrictEqual(expected);
});
