// Turns the catalog of the database into the Drizzle schema with branded IDs: src/core/api/db/schema.ts (the tables core
// uses) and src/api/db/schema.ts (the rest, re-exporting the first). Pure: the introspection
// is in scripts/db-introspect.mjs, the tests in test/scripts/schema-source.test.ts. Only column types: foreign keys,
// checks and policies are guarded by the database itself (pgTAP), not by the TypeScript schema.

/**
 * @typedef {object} Column
 * @property {string} schema
 * @property {string} table
 * @property {string} name
 * @property {string} udt        udt_name from information_schema (for an array without the `_`)
 * @property {boolean} isArray
 * @property {boolean} nullable
 * @property {string | null} defaultExpr
 * @property {'ALWAYS' | 'BY DEFAULT' | null} identity
 * @property {string | null} generatedExpr
 * @property {number | null} length
 * @property {number | null} precision
 * @property {number | null} scale
 * @property {boolean} [isView]  column of a view: read-only, without a primary key or default
 */

/**
 * @typedef {object} ForeignKey
 * @property {string} from  `schema.table.column`
 * @property {string} to    `schema.table.column`
 */

/**
 * @typedef {object} Catalog
 * @property {Column[]} columns
 * @property {Record<string, string[]>} primaryKeys  `schema.table` → columns
 * @property {ForeignKey[]} foreignKeys
 */

// IDs that core defines (src/core/shared/ids.ts); the rest comes from src/shared/ids.ts of the app.
const CORE_BRANDS = new Set(['UserId']);
// Better Auth belongs to core: its user id is always a UserId. A column that references it inherits that.
const BUILT_IN = { 'better_auth.user.id': 'UserId' };

/** @param {string} name */
function camel(name) {
  return name.replace(/_([a-z0-9])/g, (_, letter) => String(letter).toUpperCase());
}

/** @param {string} value */
function quote(value) {
  return `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
}

/** @param {string} expr */
function sqlLiteral(expr) {
  if (expr.includes('`') || expr.includes('${')) throw new Error(`expression cannot be put in sql\`\`: ${expr}`);
  return `sql\`${expr}\``;
}

/** @param {Column} column  @returns {[builder: string, call: string]} */
function baseType(column) {
  const name = quote(column.name);
  switch (column.udt) {
    case 'text':
      return ['text', `text(${name})`];
    case 'varchar':
      return [
        'varchar',
        column.length === null ? `varchar(${name})` : `varchar(${name}, { length: ${String(column.length)} })`,
      ];
    case 'int2':
      return ['smallint', `smallint(${name})`];
    case 'int4':
      return ['integer', `integer(${name})`];
    // Cents and counters fit in a JS number up to 2^53 (framework §6: money as whole cents).
    case 'int8':
      return ['bigint', `bigint(${name}, { mode: 'number' })`];
    case 'numeric':
      return column.precision === null
        ? ['numeric', `numeric(${name})`]
        : [
            'numeric',
            `numeric(${name}, { precision: ${String(column.precision)}, scale: ${String(column.scale ?? 0)} })`,
          ];
    case 'float8':
      return ['doublePrecision', `doublePrecision(${name})`];
    case 'bool':
      return ['boolean', `boolean(${name})`];
    case 'uuid':
      return ['uuid', `uuid(${name})`];
    case 'jsonb':
      return ['jsonb', `jsonb(${name})`];
    // Time as an ISO string (framework §6), only timestamptz.
    case 'timestamptz':
      return ['timestamp', `timestamp(${name}, { withTimezone: true, mode: 'string' })`];
    case 'date':
      return ['date', `date(${name}, { mode: 'string' })`];
    // regclass (e.g. app.retention.table_name) is a table reference; Drizzle does not know it, text suffices.
    // The text form follows the search_path ('app.retention' or 'retention'): compare in SQL, not in TypeScript.
    case 'regclass':
      return ['text', `text(${name})`];
    case 'interval':
      return ['interval', `interval(${name})`];
    default:
      throw new Error(
        `${column.schema}.${column.table}.${column.name}: type ${column.udt} is not supported` +
          (column.udt === 'timestamp' ? ' (use timestamptz, framework §6)' : '') +
          '; extend scripts/db/schema-source.mjs.',
      );
  }
}

/**
 * The `brands` of the kit (scripts/db/kit-ids.json) and of the app (db/ids.json) as one map. A column is in one of the two,
 * and a column of a `core` table never in that of the app: it would change a file that is the same in every app.
 * @param {Record<string, string | null>} kit
 * @param {Record<string, string | null>} app
 * @param {Readonly<Record<string, 'core' | 'seed'>>} [kitTables]  `schema.table` → mark (scripts/db/kit-tables.mjs)
 * @returns {Record<string, string | null>}
 */
export function joinIds(kit, app, kitTables = {}) {
  const twice = Object.keys(app).filter((column) => Object.hasOwn(kit, column));
  if (twice.length > 0) {
    throw new Error(
      `Columns in both scripts/db/kit-ids.json and db/ids.json: ${twice.join(', ')}.\n` +
        '  → remove them from db/ids.json: the kit declares them.',
    );
  }
  const core = Object.keys(app).filter((column) => kitTables[column.split('.').slice(0, 2).join('.')] === 'core');
  if (core.length > 0) {
    throw new Error(
      `Columns of a kit table in db/ids.json: ${core.join(', ')}.\n` +
        '  → remove them: the kit decides their ids. If one is wrong, that is a lesson for the kit.',
    );
  }
  return { ...kit, ...app };
}

/**
 * Brands per column: the declared ones (joinIds), plus everything that references a branded column via a foreign key. A column `id`
 * or `*_id` without a brand and without an explicit `null` is an error: a new table forces that choice.
 * @param {Catalog} catalog
 * @param {Record<string, string | null>} declared
 */
export function resolveBrands(catalog, declared) {
  /** @type {Map<string, string | null>} */
  const brands = new Map([...Object.entries(BUILT_IN), ...Object.entries(declared)]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const { from, to } of catalog.foreignKeys) {
      const brand = brands.get(to);
      if (brand !== undefined && brand !== null && !brands.has(from)) {
        brands.set(from, brand);
        changed = true;
      }
    }
  }
  const missing = catalog.columns
    .map((column) => `${column.schema}.${column.table}.${column.name}`)
    .filter((key) => /^(id|.+_id)$/.test(key.split('.')[2] ?? '') && !brands.has(key));
  if (missing.length > 0) {
    throw new Error(
      `Columns without a branded ID: ${missing.join(', ')}.\n` +
        '  → put them in db/ids.json ("schema.table.column": "NameId", or null with a reason in the PR) and define the ID with\n' +
        '    brandedId() in src/shared/ids.ts. A kit column goes in scripts/db/kit-ids.json.',
    );
  }
  return brands;
}

/**
 * @param {Column} column
 * @param {Map<string, string | null>} brands
 * @param {string[]} primaryKey
 * @param {Set<string>} imports
 */
function renderColumn(column, brands, primaryKey, imports) {
  const [builder, call] = baseType(column);
  imports.add(builder);
  let out = call;
  if (column.isArray) out += '.array()';
  const brand = brands.get(`${column.schema}.${column.table}.${column.name}`);
  if (brand !== undefined && brand !== null) out += `.$type<${brand}${column.isArray ? '[]' : ''}>()`;
  if (primaryKey.length === 1 && primaryKey[0] === column.name) out += '.primaryKey()';
  else if (!column.nullable) out += '.notNull()';
  if (column.identity === 'ALWAYS') out += '.generatedAlwaysAsIdentity()';
  else if (column.identity === 'BY DEFAULT') out += '.generatedByDefaultAsIdentity()';
  else if (column.generatedExpr !== null) out += `.generatedAlwaysAs(${sqlLiteral(column.generatedExpr)})`;
  else if (column.defaultExpr !== null) out += `.default(${sqlLiteral(column.defaultExpr)})`;
  return `  ${camel(column.name)}: ${out},`;
}

/** @param {string} schema @param {string} table */
function exportName(schema, table) {
  return camel(schema === 'public' ? table : `${schema}_${table}`);
}

/** @param {Catalog} catalog  @returns {Map<string, Column[]>} `schema.table` → columns, sorted on the key */
function tablesOf(catalog) {
  /** @type {Map<string, Column[]>} */
  const tables = new Map();
  for (const column of catalog.columns) {
    const key = `${column.schema}.${column.table}`;
    tables.set(key, [...(tables.get(key) ?? []), column]);
  }
  return new Map([...tables.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * Also over both files of renderSchemas together: a local export would silently hide the one from `export *`.
 * @param {Iterable<string>} keys  `schema.table`
 */
function assertUniqueExportNames(keys) {
  /** @type {Map<string, string>} */
  const names = new Map();
  for (const key of keys) {
    const [schema = '', table = ''] = key.split('.');
    const name = exportName(schema, table);
    const other = names.get(name);
    if (other !== undefined) {
      throw new Error(
        `two tables give the same export name ${name}: ${other} and ${key}.\n` +
          '  → rename the table of the app in a new migration.',
      );
    }
    names.set(name, key);
  }
}

/**
 * @param {string} key  `schema.table`
 * @param {Column[]} columns
 * @param {{ brands: Map<string, string | null>, primaryKey: string[], imports: Set<string>, schemas: Set<string> }} context
 *   `imports` and `schemas` collect what the file needs
 */
function renderTable(key, columns, { brands, primaryKey, imports, schemas }) {
  const [schema = '', table = ''] = key.split('.');
  const body = columns.map((column) => renderColumn(column, brands, primaryKey, imports)).join('\n');
  const composite =
    primaryKey.length > 1
      ? `, (table) => [primaryKey({ columns: [${primaryKey.map((c) => `table.${camel(c)}`).join(', ')}] })]`
      : '';
  if (composite !== '') imports.add('primaryKey');
  // A view (e.g. app.accounts) becomes an existing Drizzle view: read-only, the database supplies the definition.
  const isView = columns[0]?.isView === true;
  const kind = isView ? 'view' : 'table';
  const factory = schema === 'public' ? (isView ? 'pgView' : 'pgTable') : `${camel(schema)}Schema.${kind}`;
  if (schema === 'public') imports.add(isView ? 'pgView' : 'pgTable');
  else schemas.add(schema);
  return `export const ${exportName(schema, table)} = ${factory}(${quote(table)}, {\n${body}\n}${composite})${isView ? '.existing()' : ''};`;
}

/**
 * One generated file.
 * @param {[string, Column[]][]} tables  the tables of this file, in order
 * @param {{ brands: Map<string, string | null>, primaryKeys: Catalog['primaryKeys'], reexport?: string }} options
 */
function renderFile(tables, { brands, primaryKeys, reexport }) {
  /** @type {Set<string>} */
  const imports = new Set();
  /** @type {Set<string>} */
  const schemas = new Set();
  const blocks = tables.map(([key, columns]) =>
    renderTable(key, columns, { brands, primaryKey: primaryKeys[key] ?? [], imports, schemas }),
  );
  if (schemas.size > 0) imports.add('pgSchema');

  const used = new Set(
    [...brands.values()].flatMap((brand) =>
      brand !== null && blocks.some((b) => b.includes(`<${brand}>`) || b.includes(`<${brand}[]>`)) ? [brand] : [],
    ),
  );
  const core = [...used].filter((brand) => CORE_BRANDS.has(brand)).sort();
  const app = [...used].filter((brand) => !CORE_BRANDS.has(brand)).sort();
  const needsSql = blocks.some((block) => block.includes('sql`'));
  return [
    '// GENERATED by `pnpm db:generate` (scripts/db-introspect.mjs) from the migrated database. Do not edit.',
    `import { ${[...imports].sort().join(', ')} } from 'drizzle-orm/pg-core';`,
    ...(needsSql ? ["import { sql } from 'drizzle-orm';"] : []),
    ...(core.length > 0 ? [`import type { ${core.join(', ')} } from '#core/shared/ids.ts';`] : []),
    ...(app.length > 0 ? [`import type { ${app.join(', ')} } from '#shared/ids.ts';`] : []),
    '',
    ...(reexport === undefined ? [] : [`export * from ${quote(reexport)};`, '']),
    ...[...schemas].sort().map((schema) => `const ${camel(schema)}Schema = pgSchema(${quote(schema)});\n`),
    blocks.join('\n\n'),
    '',
  ].join('\n');
}

/**
 * The whole catalog as one file.
 * @param {Catalog} catalog
 * @param {Record<string, string | null>} declared  the joined `brands` of both id files
 * @returns {string}
 */
export function renderSchema(catalog, declared) {
  const brands = resolveBrands(catalog, declared);
  const tables = tablesOf(catalog);
  assertUniqueExportNames(tables.keys());
  return renderFile([...tables], { brands, primaryKeys: catalog.primaryKeys });
}

/**
 * A core file imports no app code, so a column of a `core` table may only carry a core brand.
 * @param {[string, Column[]][]} tables  @param {Map<string, string | null>} brands
 */
function assertCoreBrands(tables, brands) {
  for (const [key, columns] of tables) {
    for (const column of columns) {
      const brand = brands.get(`${key}.${column.name}`);
      if (brand === undefined || brand === null || CORE_BRANDS.has(brand)) continue;
      throw new Error(
        `${key}.${column.name}: ${key} is a table of the kit and ${brand} is an id of the app.\n` +
          '  → this is a lesson for the kit; do not edit the schema or the list in the app.',
      );
    }
  }
}

/**
 * The same catalog as two files. Brands are resolved over the whole catalog before the split.
 * - `core` (src/core/api/db/schema.ts) holds exactly the `core` rows of `kitTables`.
 * - `app` (src/api/db/schema.ts) holds `export * from '#core/api/db/schema.ts'` plus every other table, also an
 *   unlisted one.
 * Throws with the table name when a `core` table uses an id brand that is not a core brand, or when a listed table is
 * missing from the catalog. Throws when an export name is used in both files: a local export would silently hide the
 * one from `export *`.
 * @param {Catalog} catalog
 * @param {Record<string, string | null>} declared  the joined `brands` of both id files
 * @param {Readonly<Record<string, 'core' | 'seed'>>} kitTables  `schema.table` → mark (scripts/db/kit-tables.mjs)
 * @returns {{ core: string, app: string }}
 */
export function renderSchemas(catalog, declared, kitTables) {
  const brands = resolveBrands(catalog, declared);
  const tables = tablesOf(catalog);
  const missing = Object.keys(kitTables).filter((key) => !tables.has(key));
  if (missing.length > 0) {
    throw new Error(
      `Tables of the kit that the database does not have: ${missing.join(', ')}.\n` +
        '  → a migration of the app dropped or renamed them: undo that in a new migration. A change in the kit itself is a\n' +
        '    lesson for the kit (scripts/db/kit-tables.mjs).',
    );
  }
  assertUniqueExportNames(tables.keys());
  const core = [...tables].filter(([key]) => kitTables[key] === 'core');
  const app = [...tables].filter(([key]) => kitTables[key] !== 'core');
  assertCoreBrands(core, brands);
  const { primaryKeys } = catalog;
  return {
    core: renderFile(core, { brands, primaryKeys }),
    app: renderFile(app, { brands, primaryKeys, reexport: '#core/api/db/schema.ts' }),
  };
}
