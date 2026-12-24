// The actions of `alter table` for the safety rules (spec migration-safety, rules 2, 3, 5, 6 and 9), on the tokens of one
// action. Whether the table is new is judged by the caller (scripts/kit/migration-safety.mjs).
import { depths, isChar, isUnsure, nameAt, skip, word } from './migration-statements.mjs';

/** @typedef {import('./postgres-tokens.mjs').Token} Token */

const SERIALS = new Set(['serial', 'bigserial', 'smallserial', 'serial2', 'serial4', 'serial8']);
const STRINGS = new Set(['string', 'estring', 'body']);
const CONSTANTS = new Set(['null', 'true', 'false']);
const TIMES = new Set(['current_timestamp', 'current_date', 'current_time', 'localtimestamp', 'localtime']);
const CLOCKS = new Set(['now', 'transaction_timestamp', 'statement_timestamp']);
const AFTER_DEFAULT = new Set(['null', 'constraint', 'check', 'unique', 'references']);
// The type names of more than one word; the first word is read as a name.
const LONG_TYPES = [
  ['double', 'precision'],
  ['character', 'varying'],
  ['bit', 'varying'],
  ['timestamp', 'with', 'time', 'zone'],
  ['timestamp', 'without', 'time', 'zone'],
  ['time', 'with', 'time', 'zone'],
  ['time', 'without', 'time', 'zone'],
];

/** @param {Token | undefined} token */
const isString = (token) => token !== undefined && STRINGS.has(token.soort);

/**
 * The position after a type: a name with a schema, a length and `[]`; or -1.
 * @param {readonly Token[]} code
 * @param {number} i
 */
function typeEnd(code, i) {
  const name = nameAt(code, i);
  if (name === undefined) return -1;
  const long = LONG_TYPES.map((words) => skip(code, i, ...words)).find((end) => end > i);
  let j = long ?? name.end;
  if (isChar(code[j], '(')) {
    j += 1;
    while (code[j]?.soort === 'number' || isChar(code[j], ',')) j += 1;
    if (!isChar(code[j], ')')) return -1;
    j += 1;
  }
  while (isChar(code[j], '[') && isChar(code[j + 1], ']')) j += 2;
  return j;
}

/** @param {readonly Token[]} code @param {number} i @returns {number} the position after a constant, number or string, or -1 */
function plainEnd(code, i) {
  if (CONSTANTS.has(word(code[i])) || isString(code[i])) return i + 1;
  let j = isChar(code[i], '-') || isChar(code[i], '+') ? i + 1 : i;
  if (isChar(code[j], '.')) j += 1;
  return code[j]?.soort === 'number' ? j + 1 : -1;
}

/**
 * The position after `now()` or a word such as `current_date`, or -1.
 * @param {readonly Token[]} code
 * @param {number} i
 */
function clockEnd(code, i) {
  if (TIMES.has(word(code[i]))) return isChar(code[i + 1], '(') ? -1 : i + 1;
  const name = nameAt(code, i);
  if (name === undefined) return -1;
  const [head, tail, rest] = name.parts;
  const clock = tail === undefined ? head : head === 'pg_catalog' && rest === undefined ? tail : undefined;
  const call = isChar(code[name.end], '(') && isChar(code[name.end + 1], ')');
  return call && CLOCKS.has(clock ?? '') ? name.end + 2 : -1;
}

/**
 * The position after `cast(<literal> as <type>)`, or -1.
 * @param {readonly Token[]} code
 * @param {number} i
 */
function castEnd(code, i) {
  if (word(code[i]) !== 'cast' || !isChar(code[i + 1], '(')) return -1;
  const literal = plainEnd(code, i + 2);
  if (literal === -1 || word(code[literal]) !== 'as') return -1;
  const type = typeEnd(code, literal + 1);
  return type !== -1 && isChar(code[type], ')') ? type + 1 : -1;
}

/**
 * The position after a free default (spec migration-safety, "Free default"), or -1.
 * @param {readonly Token[]} code
 * @param {number} i
 */
function freeEnd(code, i) {
  const call = Math.max(clockEnd(code, i), castEnd(code, i));
  if (call !== -1) return call;
  const plain = plainEnd(code, i);
  if (plain !== -1) {
    const cast = isChar(code[plain], ':') && isChar(code[plain + 1], ':');
    return cast ? typeEnd(code, plain + 2) : plain;
  }
  const type = typeEnd(code, i);
  return type !== -1 && isString(code[type]) ? type + 1 : -1;
}

/**
 * @param {readonly Token[]} code
 * @param {number} i the position after `default`
 */
function isFreeDefault(code, i) {
  const end = freeEnd(code, i);
  if (end === -1) return false;
  if (end >= code.length || AFTER_DEFAULT.has(word(code[end]))) return true;
  return skip(code, end, 'not', 'null') > end || skip(code, end, 'primary', 'key') > end;
}

/**
 * Rules 2e and 9 on `add [column] [if not exists] name type …`.
 * @param {readonly Token[]} action
 * @param {number} i the position after `add`
 * @returns {string[]}
 */
function newColumn(action, i) {
  const column = skip(action, skip(action, i, 'column'), 'if', 'not', 'exists');
  const rest = action.slice(nameAt(action, column)?.end ?? column + 1);
  const depth = depths(rest);
  const top = rest.map((token, k) => (depth[k] === 0 ? word(token) : ''));
  const inline = top.some((w, k) => w === 'check' || w === 'unique' || (w === 'primary' && top[k + 1] === 'key'));
  const constraint = inline || (top.includes('references') && top.includes('default'));
  const type = nameAt(rest, 0)?.parts.at(-1) ?? '';
  const serial = SERIALS.has(type) || isUnsure(type);
  const rewrite =
    serial ||
    top.includes('generated') ||
    top.some((w, k) => w === 'default' && top[k - 1] !== 'set' && !isFreeDefault(rest, k + 1));
  return [...(constraint ? ['constraint'] : []), ...(rewrite ? ['column-rewrite'] : [])];
}

/**
 * Rule 2a to 2c on `add …`, else the rules of a new column.
 * @param {readonly Token[]} action
 * @returns {string[]}
 */
function added(action) {
  const i = word(action[1]) === 'constraint' ? (nameAt(action, 2)?.end ?? 2) : 1;
  const kind = word(action[i]);
  const depth = depths(action);
  const notValid = action.some((_, k) => depth[k] === 0 && skip(action, k, 'not', 'valid') > k);
  if (kind === 'check' || kind === 'foreign') return notValid ? [] : ['constraint'];
  if (kind === 'unique' || kind === 'primary') {
    const after = kind === 'unique' ? i + 1 : skip(action, i + 1, 'key');
    return skip(action, after, 'using', 'index') > after ? [] : ['constraint'];
  }
  return kind === 'exclude' ? ['constraint'] : newColumn(action, 1);
}

/**
 * Rules 5 and 6 on `alter [column] name …`.
 * @param {readonly Token[]} action
 * @returns {string[]}
 */
function altered(action) {
  if (word(action[1]) === 'constraint') return [];
  const column = skip(action, 1, 'column');
  const after = nameAt(action, column)?.end ?? column + 1;
  if (word(action[after]) === 'type' || skip(action, after, 'set', 'data', 'type') > after) return ['column-type'];
  return skip(action, after, 'set', 'not', 'null') > after ? ['not-null'] : [];
}

/**
 * The rules that one action of `alter table` breaks on an existing table; rule 2d needs the other statements.
 * @param {readonly Token[]} action
 * @returns {string[]}
 */
export function actionRules(action) {
  const verb = word(action[0]);
  if (verb === 'add') return added(action);
  if (verb === 'alter') return altered(action);
  const takes = (verb === 'drop' || verb === 'rename') && word(action[1]) !== 'constraint';
  return takes || skip(action, 0, 'set', 'schema') > 0 ? ['drop-or-rename'] : [];
}
