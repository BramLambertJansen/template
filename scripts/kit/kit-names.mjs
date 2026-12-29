// The names and versions that are kept for the kit (R-DB-07, spec kit-names): what a migration makes, and the lines when an
// app takes one of the kit or the kit takes one of an app. Pure: no git, no file but kit-names.json.
import { readFileSync } from 'node:fs';
import { upPart } from './check-secdef.mjs';
import { objectIn, shown } from './kit-card.mjs';
import {
  depths,
  isChar,
  isUnsure,
  nameAt,
  readStatements,
  skip,
  skipAny,
  tableAt,
  word,
} from './migration-statements.mjs';
import { lexPostgres } from './postgres-tokens.mjs';

/** @typedef {import('./postgres-tokens.mjs').Token} Token */
/** @typedef {import('./migration-statements.mjs').Statement} Statement */
/** @typedef {'app' | 'kit'} Side */
/**
 * @typedef {object} DefinedName
 * @property {string} name the full name as on the fixed list, such as `app.audit` or `public.files.files_select_own`;
 *   an unknown schema is `?`, a part written as `U&"…"` stays as written
 * @property {number} line the line of the statement, from 1
 */
/** @typedef {{ parts: string[], line: number }} Made `parts`: the schema (none for a schema), its table if any, the name. */
/**
 * @typedef {{ schema: string, onTable: string }} SearchPath the schema of a name without one: `schema` for a new object
 *   (the first of the path), `onTable` for what is named as already there (unknown when the path has more than one)
 */
/** @typedef {SearchPath & { code: readonly Token[] }} Reading */
/** @typedef {{ onMain: boolean, versions: readonly string[] }} Context `versions`: every version in db/migrations */

const UNKNOWN = '?';
const PREFIX = 'kit_';
const FILE_NAME = /^(\d{14})_[a-z0-9_]+\.sql$/;
const FIRST_OF_KIT = 60;

const CREATE_MODIFIERS = new Set([
  ...['or', 'replace', 'global', 'local', 'temp', 'temporary', 'unlogged'],
  ...['unique', 'constraint', 'foreign', 'materialized', 'recursive'],
]);
const IN_SCHEMA = new Set([
  ...['table', 'view', 'sequence', 'type', 'domain', 'function', 'procedure', 'aggregate', 'statistics'],
]);
/** The word before the table, for what stands on a table. */
const ON_TABLE = new Map([
  ['trigger', 'on'],
  ['policy', 'on'],
  ['rule', 'to'],
]);
const RENAMED_IN_SCHEMA = new Set([...IN_SCHEMA, 'index', 'routine']);
const NOT_A_NEW_CONSTRAINT = new Set(['drop', 'validate', 'alter', 'rename']);

/**
 * The names of the fixed list in this text of kit-names.json. A list that is empty or holds something else than text is
 * refused: it would let every listed name through.
 * @param {string} text
 * @returns {ReadonlySet<string>}
 */
export function listedNames(text) {
  const names = objectIn(text)?.get('names');
  if (!Array.isArray(names) || names.length === 0 || !names.every((name) => typeof name === 'string'))
    throw new Error('scripts/kit/kit-names.json has no list of names, or an entry that is no text');
  return new Set(names);
}

const LISTED = listedNames(readFileSync(new URL('./kit-names.json', import.meta.url), 'utf8'));
// The listed names that stand in a schema, without it: what an unknown schema may hold.
const LISTED_IN_ANY_SCHEMA = new Set(
  [...LISTED].filter((name) => name.includes('.')).map((name) => name.slice(name.indexOf('.') + 1)),
);

/**
 * A name with its schema.
 * @param {Reading} reading
 * @param {string[] | undefined} parts
 * @returns {string[] | undefined}
 */
function qualified({ schema }, parts) {
  if (parts === undefined) return undefined;
  return parts.length > 1 ? parts.slice(-2) : [schema, ...parts];
}

/**
 * A table, or the object of a rename, that is there already: without its schema it can stand anywhere on the path.
 * @param {Reading} reading
 * @param {string[] | undefined} parts
 * @returns {string[] | undefined}
 */
function existing(reading, parts) {
  return qualified({ ...reading, schema: reading.onTable }, parts);
}

/**
 * The position of the first `wanted` word from `from` that is in no parentheses, or -1.
 * @param {readonly Token[]} code
 * @param {string} wanted
 * @param {number} from
 */
function topWord(code, wanted, from) {
  const depth = depths(code);
  return code.findIndex((token, i) => i >= from && depth[i] === 0 && word(token) === wanted);
}

/**
 * @param {Reading} reading
 * @param {number} i the position after `index`
 * @returns {string[] | undefined} the schema is that of the table
 */
function createdIndex(reading, i) {
  const { code } = reading;
  const start = skip(code, skip(code, i, 'concurrently'), 'if', 'not', 'exists');
  const name = word(code[start]) === 'on' ? undefined : nameAt(code, start);
  if (name === undefined) return undefined;
  const table = existing(reading, tableAt(code, topWord(code, 'on', name.end) + 1)?.parts);
  return table && [...table.slice(0, -1), ...name.parts];
}

/**
 * @param {Reading} reading
 * @param {number} i the position of the name of a trigger, policy or rule
 * @param {string} before the word before its table
 * @returns {string[] | undefined}
 */
function createdOnTable(reading, i, before) {
  const name = nameAt(reading.code, i);
  if (name === undefined) return undefined;
  const at = topWord(reading.code, before, name.end);
  const table = at === -1 ? undefined : existing(reading, tableAt(reading.code, at + 1)?.parts);
  return table && [...table, ...name.parts];
}

/**
 * What a `create` statement makes by its own name; nothing for a temporary object.
 * @param {Reading} reading
 * @returns {string[] | undefined}
 */
function created(reading) {
  const { code } = reading;
  const i = skipAny(code, 1, CREATE_MODIFIERS);
  if (code.slice(1, i).some((token) => ['temp', 'temporary'].includes(word(token)))) return undefined;
  const kind = word(code[i]);
  if (kind === 'index') return createdIndex(reading, i + 1);
  const before = ON_TABLE.get(kind);
  if (before !== undefined) return createdOnTable(reading, i + 1, before);
  const start = skip(code, i + 1, 'if', 'not', 'exists');
  if (kind === 'schema') return nameAt(code, skip(code, start, 'authorization'))?.parts;
  if (!IN_SCHEMA.has(kind) || (kind === 'statistics' && word(code[start]) === 'on')) return undefined;
  return qualified(reading, nameAt(code, start)?.parts);
}

/**
 * The kind of the object of an `alter` statement and the position of its name.
 * @param {readonly Token[]} code
 */
function altered(code) {
  const i = skipAny(code, 1, new Set(['foreign', 'materialized']));
  return { kind: word(code[i]), at: skip(code, i + 1, 'if', 'exists') };
}

/**
 * Where the object of an `alter … rename to` stands: everything of its full name but the last part.
 * @param {Reading} reading
 * @returns {string[] | undefined} undefined: nothing that counts here, such as a role
 */
function placeOfRenamed(reading) {
  const { code } = reading;
  const { kind, at } = altered(code);
  if (kind === 'schema') return [];
  const before = ON_TABLE.has(kind) ? 'on' : undefined;
  if (before !== undefined) return existing(reading, tableAt(code, topWord(code, before, at) + 1)?.parts);
  if (!RENAMED_IN_SCHEMA.has(kind)) return undefined;
  return existing(reading, tableAt(code, at)?.parts)?.slice(0, -1);
}

/**
 * The new names of `rename to` and `rename constraint … to`.
 * @param {Reading} reading
 * @returns {string[] | undefined}
 */
function renamed(reading) {
  const { code } = reading;
  const i = topWord(code, 'rename', 1);
  if (i === -1) return undefined;
  if (word(code[i + 1]) === 'to') {
    const place = placeOfRenamed(reading);
    const name = nameAt(code, i + 2);
    return place && name && [...place, ...name.parts];
  }
  const { kind, at } = altered(code);
  if (word(code[i + 1]) !== 'constraint' || !['table', 'domain'].includes(kind)) return undefined;
  const table = existing(reading, tableAt(code, at)?.parts);
  const name = nameAt(code, topWord(code, 'to', i + 2) + 1);
  return table && name && [...table, ...name.parts];
}

/**
 * The constraints that `create` or `alter` of a table or domain names.
 * @param {Reading} reading
 * @returns {string[][]}
 */
function constraints(reading) {
  const { code } = reading;
  const create = word(code[0]) === 'create';
  if (!create && word(code[0]) !== 'alter') return [];
  const i = skipAny(code, 1, CREATE_MODIFIERS);
  const temporary = create && code.slice(1, i).some((token) => ['temp', 'temporary'].includes(word(token)));
  if (temporary || !['table', 'domain'].includes(word(code[i]))) return [];
  const at = skip(code, skip(code, i + 1, 'if', 'not', 'exists'), 'if', 'exists');
  const place = create ? qualified : existing;
  const table = place(reading, tableAt(code, at)?.parts);
  if (table === undefined) return [];
  return code.flatMap((token, k) => {
    if (word(token) !== 'constraint' || NOT_A_NEW_CONSTRAINT.has(word(code[k - 1]))) return [];
    const name = nameAt(code, k + 1);
    return name === undefined ? [] : [[...table, ...name.parts]];
  });
}

/**
 * What `set search_path = …` leaves: the first schema, and whether more follow.
 * @param {readonly Token[]} code
 * @param {number} i the position of the value
 * @returns {SearchPath}
 */
function pathFrom(code, i) {
  const token = code[i];
  const more = isChar(code[i + 1], ',');
  const quoted = token?.kind === 'qname' ? /^"([A-Za-z_]\w*)"$/ : /^'([a-z_]\w*)'$/;
  let schema = quoted.exec(token?.text ?? '')?.[1];
  if (word(token) === 'default') schema = 'public';
  else if (token?.kind === 'word') schema = nameAt(code, i)?.parts[0];
  // Anything but a comma after the value makes it another value.
  if (i + 1 < code.length && !more) schema = undefined;
  const first = schema ?? UNKNOWN;
  return { schema: first, onTable: more ? UNKNOWN : first };
}

/** @param {string} schema @returns {SearchPath} a path of one schema */
const only = (schema) => ({ schema, onTable: schema });

/**
 * The search path after this statement.
 * @param {Reading} reading
 * @returns {SearchPath}
 */
function pathAfter({ code, schema, onTable }) {
  const same = { schema, onTable };
  const verb = word(code[0]);
  if (verb !== 'set' && verb !== 'reset') return same;
  const name = nameAt(code, skipAny(code, 1, new Set(['local', 'session'])));
  const setting = name?.parts.join('.') ?? '';
  if (verb === 'reset') return setting.toLowerCase() === 'search_path' || setting === 'all' ? only('public') : same;
  // `set schema 'x'` is another way to write the search path.
  if (setting === 'schema') return only(UNKNOWN);
  if (name === undefined || (setting.toLowerCase() !== 'search_path' && !isUnsure(setting))) return same;
  const to = isChar(code[name.end], '=') || word(code[name.end]) === 'to';
  return to && !isUnsure(setting) ? pathFrom(code, name.end + 1) : only(UNKNOWN);
}

/**
 * Every name that the up section makes, with its parts.
 * @param {string} sql
 * @returns {Made[]}
 */
function madeNames(sql) {
  const { tokens, error } = lexPostgres(upPart(sql));
  if (error !== null) return [];
  let path = only('public');
  return readStatements(tokens).flatMap(({ code, line }) => {
    const reading = { code, ...path };
    path = pathAfter(reading);
    const own = word(code[0]) === 'create' ? created(reading) : undefined;
    const moved = word(code[0]) === 'alter' ? renamed(reading) : undefined;
    return [own, moved, ...constraints(reading)]
      .filter((parts) => parts !== undefined && !parts.includes('pg_temp'))
      .map((parts) => ({ parts: parts ?? [], line }));
  });
}

/** @param {readonly string[]} parts */
const fullName = (parts) => parts.map((part) => (isUnsure(part) ? `U&${part.slice(1)}` : part)).join('.');

/**
 * Every name that the up section of a migration makes, in the order of the file; empty when the lexer cannot read it.
 * @param {string} sql
 * @returns {DefinedName[]}
 */
export function definedNames(sql) {
  return madeNames(sql).map(({ parts, line }) => ({ name: fullName(parts), line }));
}

/**
 * What is wrong with a name, or undefined.
 * @param {Side} side
 * @param {readonly string[]} parts
 * @returns {'prefix' | 'list' | 'new' | undefined}
 */
function nameFault(side, parts) {
  const prefixed = parts.at(-1)?.startsWith(PREFIX) === true;
  const listed = LISTED.has(fullName(parts));
  if (side === 'kit') {
    const free = prefixed || listed || (parts.length > 1 && parts[0] === 'better_auth');
    return free ? undefined : 'new';
  }
  if (prefixed) return 'prefix';
  const anywhere = parts[0] === UNKNOWN && LISTED_IN_ANY_SCHEMA.has(fullName(parts.slice(1)));
  return listed || anywhere ? 'list' : undefined;
}

/** @param {boolean} onMain @param {string} inPr what to do while the migration is not on main */
const remedy = (onMain, inPr) => (onMain ? 'it is on main already, so do not change it: the owner decides' : inPr);

/**
 * One line per name.
 * @param {Side} side
 * @param {{ fileName: string, sql: string }} migration
 * @param {boolean} onMain
 * @returns {string[]}
 */
function nameLines(side, { fileName, sql }, onMain) {
  const rename = remedy(onMain, side === 'app' ? 'give yours another name' : 'put kit_ before the last part');
  const message = {
    prefix: `starts with kit_, and such names are kept for the kit; ${rename}`,
    list: `is a name of the kit (scripts/kit/kit-names.json), and a later kit release may replace or drop it; ${rename}`,
    new: `is a new name of the kit and does not start with kit_; ${rename}`,
  };
  const seen = new Set();
  return madeNames(sql).flatMap(({ parts, line }) => {
    const fault = nameFault(side, parts);
    const name = fullName(parts);
    if (fault === undefined || seen.has(name)) return [];
    seen.add(name);
    return [`db/migrations/${shown(fileName)}:${String(line)}: ${shown(name)} ${message[fault]} (R-DB-07)`];
  });
}

/** @param {string} minute `yyyymmddhhmm` @returns {string} the minute after it on the clock */
function nextMinute(minute) {
  const part = (/** @type {number} */ from, length = 2) => Number(minute.slice(from, from + length));
  const next = new Date(Date.UTC(part(0, 4), part(4) - 1, part(6), part(8), part(10) + 1));
  return next.toISOString().replace(/\D/g, '').slice(0, 12);
}

/**
 * The first free version of the kit from the minute of `version` on.
 * @param {string} version
 * @param {readonly string[]} taken
 * @returns {string}
 */
function kitVersion(version, taken) {
  let minute = version.slice(0, 12);
  for (;;) {
    const used = taken.filter((one) => one.startsWith(minute)).map((one) => Number(one.slice(12)));
    const next = Math.max(FIRST_OF_KIT - 1, ...used) + 1;
    if (next <= 99) return `${minute}${String(next)}`;
    minute = nextMinute(minute);
  }
}

/**
 * The line about the version of a file, if any; advice for the kit is added to `taken`.
 * @param {Side} side
 * @param {string} fileName
 * @param {{ onMain: boolean, taken: string[] }} context
 * @returns {string[]}
 */
function versionLines(side, fileName, { onMain, taken }) {
  const version = FILE_NAME.exec(fileName)?.[1];
  if (version === undefined || Number(version.slice(12)) >= FIRST_OF_KIT === (side === 'kit')) return [];
  const file = `db/migrations/${shown(fileName)}`;
  if (side === 'app') {
    const rename = remedy(onMain, 'give your own migration a new timestamp (rename the file)');
    return [`${file}: the version ends in ${version.slice(12)}, and 60 to 99 is kept for the kit; ${rename} (R-DB-07)`];
  }
  const advised = kitVersion(version, taken);
  taken.push(advised);
  const rename = remedy(onMain, `rename it to ${shown(`${advised}${fileName.slice(14)}`)}`);
  return [
    `${file}: a migration of the kit has a version that ends in 60 to 99, so that no clock gives an app the same one; ${rename} (R-DB-07)`,
  ];
}

/**
 * The lines per migration that has any, without the closing line for an app (that one belongs to `reservedVerdict`).
 * @param {Side} side
 * @param {readonly { fileName: string, sql: string }[]} migrations the added migrations, `fileName` without folder
 * @param {Context} context
 * @returns {{ fileName: string, lines: string[] }[]}
 */
export function reservedLines(side, migrations, { onMain, versions }) {
  const taken = [...versions];
  // In version order, so that the advice of an earlier file counts as taken for a later one.
  return migrations
    .toSorted((a, b) => (a.fileName < b.fileName ? -1 : 1))
    .map((migration) => ({
      fileName: migration.fileName,
      lines: [...nameLines(side, migration, onMain), ...versionLines(side, migration.fileName, { onMain, taken })],
    }))
    .filter(({ lines }) => lines.length > 0);
}
