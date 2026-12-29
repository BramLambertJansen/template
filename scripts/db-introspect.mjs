// Reads the catalog of the migrated test database and writes the Drizzle schema (two files) to the output directory of the
// runner.
// Runs only in the runner (scripts/runner.sh gen, via pnpm db:generate); scripts/db-generate.sh then puts it in place.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import prettier from 'prettier';
import { guardDatabase } from './db/database-guard.mjs';
import { KIT_TABLES } from './db/kit-tables.mjs';
import { joinIds, renderSchemas } from './db/schema-source.mjs';

const TARGETS = /** @type {const} */ ([
  { part: 'app', target: 'src/api/db/schema.ts', output: 'schema.ts' },
  { part: 'core', target: 'src/core/api/db/schema.ts', output: 'core-schema.ts' },
]);
const url = process.env['MIGRATOR_DATABASE_URL'];
const outputDir = process.env['RUNNER_OUTPUT_DIR'];
if (url === undefined || outputDir === undefined) {
  console.error('db-introspect: only in the runner (MIGRATOR_DATABASE_URL and RUNNER_OUTPUT_DIR are missing)');
  process.exit(1);
}
try {
  await guardDatabase({
    script: 'db-introspect',
    urls: { MIGRATOR_DATABASE_URL: url },
    allow: 'local-and-test',
    person: false,
  });

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await generateSchemas(client, outputDir);
  } finally {
    await client.end();
  }
} catch (error) {
  try {
    const dir = path.join(outputDir, 'gen');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'schema-error.txt'), `${errorMessage(error, url)}\n`);
  } catch {
    // The failed build must still report the original error if the diagnostic cannot be saved.
  }
  throw error;
}

/** @param {unknown} error @param {string} connectionString */
function errorMessage(error, connectionString) {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const code = error instanceof Error && 'code' in error ? error.code : undefined;
  const fallback =
    typeof code === 'string' || typeof code === 'number' ? String(code) : 'Unknown schema generation error';
  const password = URL.parse(connectionString)?.password ?? '';
  let decodedPassword = password;
  try {
    decodedPassword = decodeURIComponent(password);
  } catch {
    // A malformed password escape can be the error being reported.
  }

  const detail = message.trim() === '' ? fallback : message;
  let safeMessage = detail
    .replaceAll(connectionString, '[redacted]')
    .replace(/postgres(?:ql)?:\/\/\S+/gi, '[redacted]');
  for (const secret of [password, decodedPassword]) {
    if (secret !== '') safeMessage = safeMessage.replaceAll(secret, '[redacted]');
  }
  return safeMessage;
}

/** @param {pg.Client} client @param {string} outputDir */
async function generateSchemas(client, outputDir) {
  const { rows: columns } = await client.query(`
    select c.table_schema as schema, c.table_name as "table", c.column_name as name,
           case when c.data_type = 'ARRAY' then substr(c.udt_name, 2) else c.udt_name end as udt,
           c.data_type = 'ARRAY' as "isArray", c.is_nullable = 'YES' as nullable,
           c.column_default as "defaultExpr",
           case when c.is_identity = 'YES' then c.identity_generation end as identity,
           case when c.is_generated = 'ALWAYS' then c.generation_expression end as "generatedExpr",
           c.character_maximum_length as length, c.numeric_precision as precision, c.numeric_scale as scale,
           t.table_type = 'VIEW' as "isView"
    from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
    where c.table_schema in ('public', 'app') and t.table_type in ('BASE TABLE', 'VIEW')
      and not (c.table_schema = 'public' and c.table_name = 'schema_migrations')
    order by c.table_schema, c.table_name, c.ordinal_position`);
  const { rows: keys } = await client.query(`
    select n.nspname || '.' || t.relname as "table", array_agg(a.attname::text order by k.ord) as columns
    from pg_catalog.pg_constraint con
    join pg_catalog.pg_class t on t.oid = con.conrelid
    join pg_catalog.pg_namespace n on n.oid = t.relnamespace
    cross join lateral unnest(con.conkey) with ordinality k (attnum, ord)
    join pg_catalog.pg_attribute a on a.attrelid = t.oid and a.attnum = k.attnum
    where con.contype = 'p' and n.nspname in ('public', 'app')
    group by 1`);
  const { rows: foreignKeys } = await client.query(`
    select fn.nspname || '.' || ft.relname || '.' || fa.attname as "from",
           tn.nspname || '.' || tt.relname || '.' || ta.attname as "to"
    from pg_catalog.pg_constraint con
    join pg_catalog.pg_class ft on ft.oid = con.conrelid
    join pg_catalog.pg_namespace fn on fn.oid = ft.relnamespace
    join pg_catalog.pg_class tt on tt.oid = con.confrelid
    join pg_catalog.pg_namespace tn on tn.oid = tt.relnamespace
    cross join lateral unnest(con.conkey, con.confkey) k (fattnum, tattnum)
    join pg_catalog.pg_attribute fa on fa.attrelid = ft.oid and fa.attnum = k.fattnum
    join pg_catalog.pg_attribute ta on ta.attrelid = tt.oid and ta.attnum = k.tattnum
    where con.contype = 'f' and fn.nspname in ('public', 'app')
    order by 1, 2`);

  const [kitIds, appIds] = await Promise.all(
    ['scripts/db/kit-ids.json', 'db/ids.json'].map(async (file) => JSON.parse(await readFile(file, 'utf8')).brands),
  );
  const sources = renderSchemas(
    { columns, primaryKeys: Object.fromEntries(keys.map((row) => [row.table, row.columns])), foreignKeys },
    joinIds(kitIds, appIds, KIT_TABLES),
    KIT_TABLES,
  );
  await mkdir(path.join(outputDir, 'gen'), { recursive: true });
  for (const { part, target, output } of TARGETS) {
    const options = await prettier.resolveConfig(target);
    const formatted = await prettier.format(sources[part], { ...options, filepath: target });
    await writeFile(path.join(outputDir, 'gen', output), formatted);
  }
  const count = new Set(columns.map((c) => `${c.schema}.${c.table}`)).size;
  console.log(`✓ ${TARGETS.map(({ target }) => target).join(' and ')}: ${String(count)} table(s)`);
}
