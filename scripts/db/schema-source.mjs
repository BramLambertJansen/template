// Turns the catalog of the database into src/api/db/schema.ts (Drizzle, with branded IDs). Pure: the introspection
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
 * @property {string} from  `schema.tabel.kolom`
 * @property {string} to    `schema.tabel.kolom`
 */

/**
 * @typedef {object} Catalog
 * @property {Column[]} columns
 * @property {Record<string, string[]>} primaryKeys  `schema.tabel` → columns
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
 * The `brands` of the kit (scripts/db/kit-ids.json) and of the app (db/ids.json) as one map. A column is in one of the two.
 * @param {Record<string, string | null>} kit
 * @param {Record<string, string | null>} app
 * @returns {Record<string, string | null>}
 */
export function joinIds(kit, app) {
  const twice = Object.keys(app).filter((column) => Object.hasOwn(kit, column));
  if (twice.length > 0) {
    throw new Error(
      `Columns in both scripts/db/kit-ids.json and db/ids.json: ${twice.join(', ')}.\n` +
        '  → remove them from db/ids.json: the kit declares them.',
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
        '  → put them in db/ids.json ("schema.tabel.kolom": "NaamId", or null with a reason in the PR) and define the ID with\n' +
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

/**
 * @param {Catalog} catalog
 * @param {Record<string, string | null>} declared  the joined `brands` of both id files
 * @returns {string}
 */
export function renderSchema(catalog, declared) {
  const brands = resolveBrands(catalog, declared);
  /** @type {Map<string, Column[]>} */
  const tables = new Map();
  for (const column of catalog.columns) {
    const key = `${column.schema}.${column.table}`;
    tables.set(key, [...(tables.get(key) ?? []), column]);
  }
  /** @type {Set<string>} */
  const imports = new Set();
  const schemas = new Set();
  const names = new Set();
  const blocks = [...tables.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, columns]) => {
      const [schema = '', table = ''] = key.split('.');
      const name = exportName(schema, table);
      if (names.has(name)) throw new Error(`two tables give the same export name ${name}`);
      names.add(name);
      const primaryKey = catalog.primaryKeys[key] ?? [];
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
      return `export const ${name} = ${factory}(${quote(table)}, {\n${body}\n}${composite})${isView ? '.existing()' : ''};`;
    });
  if (schemas.size > 0) imports.add('pgSchema');

  const used = new Set(
    [...brands.values()].flatMap((brand) =>
      brand !== null && blocks.some((b) => b.includes(`<${brand}`)) ? [brand] : [],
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
    ...[...schemas].sort().map((schema) => `const ${camel(schema)}Schema = pgSchema(${quote(schema)});\n`),
    blocks.join('\n\n'),
    '',
  ].join('\n');
}
