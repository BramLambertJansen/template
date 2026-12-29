// The ID columns declared by CREATE TABLE and the table changes after which they need no entry, or one under another name.
// In doubt a column is not reported: check:snapshot reads the real catalog, and a correct migration may never turn red.
// Known limit: SQL in a string or a do block is not read, so a foreign key added there leaves the finding in place.
import { upPart } from './check-secdef.mjs';
import {
  depths,
  isChar,
  isUnsure,
  nameAt,
  readStatements,
  skip,
  splitActions,
  tableAt,
  tableList,
  word,
} from './migration-statements.mjs';
import { lexPostgres } from './postgres-tokens.mjs';

/** @typedef {import('./postgres-tokens.mjs').Token} Token */
/** @typedef {[schema: string, table: string]} TableName */
/**
 * @typedef {{ kind: 'create', table: TableName, line: number } |
 *   { kind: 'forget', table: TableName } |
 *   { kind: 'rename', table: TableName, to: TableName }} IdChange
 */

/** The schemas that scripts/db-introspect.mjs reads. */
const SCHEMAS = ['public', 'app'];
/** The schema of a name without one, once the migration has changed the search path. */
const ANY = '?';

/** @param {readonly string[] | undefined} parts @param {string} home the schema of a name without one @returns {TableName | undefined} */
function tableName(parts, home) {
  if (parts === undefined || parts.length > 2 || parts.some(isUnsure)) return undefined;
  const [schema, table] = parts.length === 1 ? [home, ...parts] : parts;
  return schema === undefined || table === undefined ? undefined : [schema, table];
}

/** @param {readonly Token[]} column */
function isUuidId(column) {
  const name = nameAt(column, 0);
  if (name?.parts.length !== 1 || name.parts[0] !== 'id') return false;
  const type = nameAt(column, name.end);
  if (type?.parts.at(-1) !== 'uuid') return false;
  if (type.parts.length !== 1 && (type.parts.length !== 2 || type.parts[0] !== 'pg_catalog')) return false;
  if (isChar(column[type.end], '[') || word(column[type.end]) === 'array') return false;
  return !depths(column).some(
    (depth, i) => depth === 0 && i >= type.end && word(column[i]) === 'references' && !isChar(column[i - 1], '.'),
  );
}

/** @param {readonly Token[]} code */
function referencesFromId(code) {
  const kind = word(code[0]) === 'constraint' ? nameAt(code, 1)?.end : 0;
  if (kind === undefined) return false;
  const open = skip(code, kind, 'foreign', 'key');
  if (open === kind || !isChar(code[open], '(')) return false;
  const close = code.findIndex((token, i) => i > open && isChar(token, ')'));
  if (close < 0 || word(code[close + 1]) !== 'references') return false;
  return splitActions(code.slice(open + 1, close)).some((part) => nameAt(part, 0)?.parts[0] === 'id');
}

/** @param {readonly Token[]} code @param {string} home @returns {IdChange[]} */
function createdId(code, home) {
  const kind = skip(code, 1, 'unlogged');
  if (word(code[kind]) !== 'table') return [];
  const name = nameAt(code, skip(code, kind + 1, 'if', 'not', 'exists'));
  if (name === undefined || !isChar(code[name.end], '(')) return [];
  const table = tableName(name.parts, home);
  if (table === undefined || !SCHEMAS.includes(table[0])) return [];
  const close = depths(code).findIndex((depth, i) => i > name.end && depth === 0 && isChar(code[i], ')'));
  if (close < 0) return [];
  const definitions = splitActions(code.slice(name.end + 1, close));
  const id = definitions.find(isUuidId)?.[0];
  return id === undefined || definitions.some(referencesFromId) ? [] : [{ kind: 'create', table, line: id.line }];
}

/** @param {readonly Token[]} action @param {number} i @returns {boolean} `[column] [if exists] id` stands at `i` */
function isIdColumn(action, i) {
  return nameAt(action, skip(action, skip(action, i, 'column'), 'if', 'exists'))?.parts[0] === 'id';
}

/**
 * After this action the table has no ID column that needs an entry under this name.
 * @param {readonly Token[]} action one action of an `alter table`
 */
function endsId(action) {
  const verb = word(action[0]);
  if (verb === 'add') return referencesFromId(action.slice(1));
  if (verb === 'set') return word(action[1]) === 'schema';
  return (verb === 'drop' || verb === 'rename') && isIdColumn(action, 1);
}

/** @param {readonly Token[]} code @param {string} home @returns {IdChange[]} */
function alteredId(code, home) {
  const name = tableAt(code, skip(code, 2, 'if', 'exists'));
  const table = tableName(name?.parts, home);
  if (name === undefined || table === undefined) return [];
  if (splitActions(code.slice(name.end)).some(endsId)) return [{ kind: 'forget', table }];
  const rename = skip(code, name.end, 'rename', 'to');
  if (rename === name.end) return [];
  const target = nameAt(code, rename);
  const next = target?.parts[0];
  return target?.parts.length === 1 && next !== undefined && !isUnsure(next)
    ? [{ kind: 'rename', table, to: [table[0], next] }]
    : [{ kind: 'forget', table }];
}

/** @param {readonly Token[]} code @param {string} home @returns {IdChange[]} */
function changesOf(code, home) {
  const verb = word(code[0]);
  if (verb === 'create') return createdId(code, home);
  if (word(code[1]) !== 'table') return [];
  if (verb === 'alter') return alteredId(code, home);
  if (verb !== 'drop') return [];
  return tableList(code, skip(code, 2, 'if', 'exists')).names.flatMap((parts) => {
    const table = tableName(parts, home);
    return table === undefined ? [] : [{ kind: 'forget', table }];
  });
}

/**
 * The schema of a name without one after this statement. A reset brings back the path the migration started with.
 * @param {readonly Token[]} code
 * @param {string} home the schema before it
 */
function homeAfter(code, home) {
  const verb = word(code[0]);
  /** @param {string} setting */
  const names = (setting) => code.some((_, i) => nameAt(code, i)?.parts[0]?.toLowerCase() === setting);
  if (verb === 'set' && (names('search_path') || names('schema'))) return ANY;
  return verb === 'reset' && (names('search_path') || names('all')) ? 'public' : home;
}

/**
 * Read the ID changes in the up section, in statement order. Only explicit scalar UUID IDs without a foreign key count.
 * While the search path is changed a name without a schema creates nothing to report, and any other change to it ends
 * what was known of a table with that name.
 * @param {string} sql
 * @returns {IdChange[]}
 */
export function migrationIdChanges(sql) {
  const { tokens, error } = lexPostgres(upPart(sql));
  if (error !== null) return [];
  let home = 'public';
  return readStatements(tokens).flatMap(({ code }) => {
    home = homeAfter(code, home);
    return changesOf(code, home).flatMap((change) => {
      if (change.table[0] !== ANY) return [change];
      return SCHEMAS.map((schema) => ({
        kind: /** @type {const} */ ('forget'),
        table: /** @type {TableName} */ ([schema, change.table[1]]),
      }));
    });
  });
}
