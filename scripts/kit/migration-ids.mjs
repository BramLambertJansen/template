// The ID columns declared by CREATE TABLE and the table changes that can remove or rename them.
import { upDeel } from './check-secdef.mjs';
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
 *   { kind: 'drop', table: TableName } |
 *   { kind: 'rename', table: TableName, to: TableName }} IdChange
 */

/** @param {readonly string[] | undefined} parts @returns {TableName | undefined} */
function tableName(parts) {
  if (parts === undefined || parts.length > 2 || parts.some(isUnsure)) return undefined;
  const [schema, table] = parts.length === 1 ? ['public', ...parts] : parts;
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

/** @param {readonly Token[]} code @returns {IdChange[]} */
function createdId(code) {
  const kind = skip(code, 1, 'unlogged');
  if (word(code[kind]) !== 'table') return [];
  const name = nameAt(code, skip(code, kind + 1, 'if', 'not', 'exists'));
  if (name === undefined || !isChar(code[name.end], '(')) return [];
  const table = tableName(name.parts);
  if (table === undefined) return [];
  const close = depths(code).findIndex((depth, i) => i > name.end && depth === 0 && isChar(code[i], ')'));
  if (close < 0) return [];
  const definitions = splitActions(code.slice(name.end + 1, close));
  const id = definitions.find(isUuidId)?.[0];
  return id === undefined || definitions.some(referencesFromId) ? [] : [{ kind: 'create', table, line: id.regel }];
}

/** @param {readonly Token[]} code @returns {IdChange[]} */
function renamedId(code) {
  const name = tableAt(code, skip(code, 2, 'if', 'exists'));
  if (name === undefined) return [];
  const table = tableName(name.parts);
  const rename = skip(code, name.end, 'rename', 'to');
  if (table === undefined || rename === name.end) return [];
  const target = nameAt(code, rename);
  const next = target?.parts[0];
  return target?.parts.length === 1 && next !== undefined && !isUnsure(next)
    ? [{ kind: 'rename', table, to: [table[0], next] }]
    : [];
}

/**
 * Read the ID changes in the up section, in statement order. Only explicit scalar UUID IDs without a foreign key count.
 * @param {string} sql
 * @returns {IdChange[]}
 */
export function migrationIdChanges(sql) {
  const { tokens, fout } = lexPostgres(upDeel(sql));
  if (fout !== null) return [];
  return readStatements(tokens).flatMap(({ code }) => {
    const verb = word(code[0]);
    if (verb === 'create') return createdId(code);
    if (word(code[1]) !== 'table') return [];
    if (verb === 'alter') return renamedId(code);
    if (verb !== 'drop') return [];
    return tableList(code, skip(code, 2, 'if', 'exists')).names.flatMap((parts) => {
      const table = tableName(parts);
      return table === undefined ? [] : [{ kind: 'drop', table }];
    });
  });
}
