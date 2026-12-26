// The safety rules of check:migrations (spec migration-safety): an added migration that would lock or lose data in a
// filled database is red, unless the migration itself gives a reason. Reading: migration-statements.mjs; the actions of
// `alter table`: migration-columns.mjs. A table name that cannot be read, or is written as U&"…", counts as an existing
// table (red).
import { upDeel } from './check-secdef.mjs';
import { shown } from './kit-card.mjs';
import { actionRules } from './migration-columns.mjs';
import {
  atomicBody,
  depths,
  endLine,
  hasOwnWhere,
  insertsValuesOnly,
  isChar,
  isUnsure,
  nameAt,
  readStatements,
  rowChanges,
  skip,
  skipAny,
  splitActions,
  tableAt,
  tableList,
  word,
  wordsIn,
} from './migration-statements.mjs';
import { lexPostgres } from './postgres-tokens.mjs';

/** @typedef {import('./postgres-tokens.mjs').Token} Token */
/** @typedef {import('./migration-statements.mjs').Statement} Statement */
/** @typedef {{ parts: string[], words: Set<string> }} Made a function or procedure made in this file. */
/** @typedef {{ tokens: readonly Token[], schemaChange: boolean, fresh: Set<string>, made: Made[], altered: string[][] }} File */
/** @typedef {{ line: number, message: string }} Finding */

const RULES = {
  index: [
    'create index without concurrently blocks every write to an existing table until the index is built',
    'create index concurrently as the only statement of its own migration, which starts with -- migrate:up transaction:false (Postgres refuses it with 25001 in any other form)',
  ],
  constraint: [
    'this constraint makes Postgres check every row of an existing table while writes wait',
    'check or foreign key: add constraint … not valid, and validate constraint in a later migration; unique or primary key: create unique index concurrently in its own migration, then add constraint … using index; exclude has no safe form and needs a reason; on a new column: add the column first, without the constraint',
  ],
  'drop-or-rename': [
    'dropping or renaming a column or table, also through cascade, loses data or breaks the version that still runs',
    'add the new one, move code and rows, and drop the old one in a later release with a reason',
  ],
  backfill: [
    'changing existing rows in the same migration as a schema change, also a policy, trigger or RLS action, holds its locks until the last row is done',
    'the row change in a migration of its own, with the policy it needs in an earlier one (R-DB-08)',
  ],
  'column-type': [
    'changing a column type can rewrite the whole table while nobody can read it',
    'add a new column, copy the rows in a migration of its own, and drop the old column in a later release with a reason',
  ],
  'not-null': [
    'set not null reads the whole table while nobody can use it',
    'add constraint … check (<column> is not null) not valid, validate constraint in a later migration, then set not null with a reason that names that constraint',
  ],
  'empty-table': [
    'truncate, or delete without where, removes every row',
    'delete with a where, in a migration of its own',
  ],
  'dynamic-sql': [
    'do, prepare, execute, or a call of a function made here that runs create, alter, drop, truncate or execute, hides SQL from this check',
    'the statements written out in the migration',
  ],
  'column-rewrite': [
    'this new column makes Postgres rewrite the whole table while nobody can read it, or this check cannot tell',
    'add the column without a default, then alter column … set default, and fill the existing rows in a migration of its own; free defaults are a literal, now() and current_timestamp; serial and generated need a reason',
  ],
};
const BAD_REASON = `this unsafe-ok covers nothing; allowed: -- unsafe-ok(<rule>): <reason> directly above a statement that breaks that rule, with <rule> one of ${Object.keys(RULES).join(', ')} (R-DB-07)`;
const UNREADABLE =
  'the check cannot read this migration; allowed: every quote and comment closed, and no mention of standard_conforming_strings or backslash_quote (R-DB-07)';
const REASON = /^--\s*unsafe-ok\(([a-z-]+)\):\s*\S/;

const TABLE_MODIFIERS = new Set(['global', 'local', 'temp', 'temporary', 'unlogged']);
const SCHEMA_MODIFIERS = new Set([...TABLE_MODIFIERS, 'or', 'replace', 'unique', 'constraint', 'foreign', 'event']);
const SCHEMA_OBJECTS = new Set(['table', 'index', 'policy', 'trigger']);
const CALLERS = new Set(['select', 'with', 'call', 'values', 'insert', 'update', 'delete', 'merge']);
const ROW_WORDS = ['insert', 'update', 'delete', 'merge'];
const DDL_WORDS = ['create', 'alter', 'drop', 'truncate', 'execute'];

/** @param {string[]} parts */
const key = (parts) => parts.join('\0');
/** @param {File} file @param {string[] | undefined} parts @returns {boolean} made earlier here, under the whole name */
const isNew = (file, parts) => parts !== undefined && !parts.some(isUnsure) && file.fresh.has(key(parts));
/** @param {string[]} a @param {string[]} b @returns {boolean} the last part is enough when a side has no schema */
function mayBeSame(a, b) {
  if ([a, b].some((parts) => isUnsure(parts.at(-1) ?? ''))) return true;
  return a.at(-1) === b.at(-1) && (a.length === 1 || b.length === 1 || key(a) === key(b));
}

/** @param {readonly Token[]} code @returns {boolean} a temporary table made here is no schema change */
function isSchemaChange(code) {
  if (!['create', 'alter', 'drop'].includes(word(code[0]))) return false;
  const i = skipAny(code, 1, SCHEMA_MODIFIERS);
  const temporary = code.slice(1, i).some((token) => ['temp', 'temporary'].includes(word(token)));
  if (temporary && word(code[0]) === 'create' && word(code[i]) === 'table') return false;
  return SCHEMA_OBJECTS.has(word(code[i]));
}

/**
 * Rule 1.
 * @param {readonly Token[]} code
 * @param {File} file
 * @returns {string[]}
 */
function createIndex(code, file) {
  const i = skip(code, 1, 'unique');
  if (word(code[i]) !== 'index' || word(code[i + 1]) === 'concurrently') return [];
  const on = code.findIndex((token, k) => k > i && word(token) === 'on');
  return isNew(file, tableAt(code, on + 1)?.parts) ? [] : ['index'];
}

/**
 * Remembers the table of `create table`; with `if not exists` it may exist already.
 * @param {readonly Token[]} code
 * @param {File} file
 */
function createTable(code, file) {
  const i = skipAny(code, 1, TABLE_MODIFIERS);
  if (word(code[i]) !== 'table' || skip(code, i + 1, 'if', 'not', 'exists') > i + 1) return;
  const name = nameAt(code, i + 1);
  if (name !== undefined) file.fresh.add(key(name.parts));
}

/**
 * Remembers a function or procedure and the words of its body.
 * @param {readonly Token[]} code
 * @param {File} file
 */
function createFunction(code, file) {
  const i = skip(code, 1, 'or', 'replace');
  if (!['function', 'procedure'].includes(word(code[i]))) return;
  const name = nameAt(code, i + 1);
  if (name === undefined) return;
  const depth = depths(code);
  const as = code.findIndex((token, k) => depth[k] === 0 && word(token) === 'as');
  const quoted = as === -1 ? [] : code.slice(as).filter(({ soort }) => ['string', 'estring', 'body'].includes(soort));
  const begin = code.find((_, k) => skip(code, k, 'begin', 'atomic') > k);
  const body = begin === undefined ? quoted : [...quoted, ...atomicBody(file.tokens, begin)];
  file.made.push({ parts: name.parts, words: wordsIn(body) });
}

/**
 * Rules 4b and 8 on the calls of functions made here.
 * @param {readonly Token[]} code
 * @param {File} file
 * @returns {string[]}
 */
function calls(code, file) {
  const i = skipAny(code, 1, TABLE_MODIFIERS);
  const depth = depths(code);
  const table = word(code[0]) === 'create' && word(code[i]) === 'table';
  const createAs = table && code.some((token, k) => depth[k] === 0 && word(token) === 'as');
  if (!createAs && !CALLERS.has(word(code.find((token) => !isChar(token, '('))))) return [];
  const called = code.flatMap((_, k) => {
    const name = isChar(code[k - 1], '.') ? undefined : nameAt(code, k);
    return name !== undefined && isChar(code[name.end], '(') ? [name.parts] : [];
  });
  const made = file.made.filter((fn) => called.some((parts) => mayBeSame(parts, fn.parts)));
  const runs = (/** @type {string[]} */ words) => made.some((fn) => words.some((w) => fn.words.has(w)));
  return [...(file.schemaChange && runs(ROW_WORDS) ? ['backfill'] : []), ...(runs(DDL_WORDS) ? ['dynamic-sql'] : [])];
}

/**
 * Rules 4a and 7 on the row changes of a statement.
 * @param {readonly Token[]} code
 * @param {File} file
 * @returns {string[]}
 */
function rows(code, file) {
  return rowChanges(code).flatMap((i) => {
    const verb = word(code[i]);
    const table = tableAt(code, verb === 'update' ? i + 1 : i + 2);
    if (isNew(file, table?.parts)) return [];
    if (verb === 'delete' && !hasOwnWhere(code, i)) return ['empty-table'];
    if (verb === 'insert' && table !== undefined && insertsValuesOnly(code, table.end)) return [];
    return file.schemaChange ? ['backfill'] : [];
  });
}

/**
 * Rules 2, 3, 5, 6 and 9 on `alter table`; a rename moves a new table within its schema.
 * @param {readonly Token[]} code
 * @param {File} file
 * @returns {string[]}
 */
function alterTable(code, file) {
  const table = tableAt(code, skip(code, 2, 'if', 'exists'));
  // Without the name it is unknown where the actions start.
  if (table === undefined) return ['drop-or-rename'];
  const { parts } = table;
  const actions = splitActions(code.slice(table.end));
  const validates = (/** @type {Token[]} */ action) => skip(action, 0, 'validate', 'constraint') > 0;
  const other = actions.some((action) => !validates(action));
  const changed = other || file.altered.some((name) => mayBeSame(name, parts));
  if (other) file.altered.push(parts);
  if (isNew(file, parts)) {
    moveTable(actions[0] ?? [], file, parts);
    return [];
  }
  return actions.flatMap((action) => (validates(action) ? (changed ? ['constraint'] : []) : actionRules(action)));
}

/**
 * What `rename to` and `set schema` do with the name of a new table.
 * @param {readonly Token[]} action
 * @param {File} file
 * @param {string[]} parts
 */
function moveTable(action, file, parts) {
  const renamed = skip(action, 0, 'rename', 'to') > 0 ? nameAt(action, 2) : undefined;
  if (renamed === undefined && skip(action, 0, 'set', 'schema') === 0) return;
  file.fresh.delete(key(parts));
  if (renamed !== undefined) file.fresh.add(key([...parts.slice(0, -1), ...renamed.parts]));
}

/**
 * Rule 3 on `alter schema … rename` and the rules of `alter table`.
 * @param {readonly Token[]} code
 * @param {File} file
 * @returns {string[]}
 */
function alter(code, file) {
  if (word(code[1]) === 'table') return alterTable(code, file);
  const renames = word(code[1]) === 'schema' && code.some((token) => word(token) === 'rename');
  return renames ? ['drop-or-rename'] : [];
}

/**
 * Rule 3 on `drop`; `drop table` takes the name of a new table away.
 * @param {readonly Token[]} code
 * @param {File} file
 * @returns {string[]}
 */
function drop(code, file) {
  const always = ['schema', 'owned'].includes(word(code[1])) || code.some((token) => word(token) === 'cascade');
  const table = word(code[1]) === 'foreign' ? 2 : 1;
  if (word(code[table]) !== 'table') return always ? ['drop-or-rename'] : [];
  const { names } = tableList(code, skip(code, table + 1, 'if', 'exists'));
  const existing = names.some((parts) => !isNew(file, parts));
  for (const parts of names) file.fresh.delete(key(parts ?? []));
  return always || existing ? ['drop-or-rename'] : [];
}

/**
 * Rule 7 on `truncate`.
 * @param {readonly Token[]} code
 * @param {File} file
 * @returns {string[]}
 */
function truncate(code, file) {
  const { names } = tableList(code, skip(code, 1, 'table'));
  const cascade = code.some((token) => word(token) === 'cascade');
  return cascade || names.some((parts) => !isNew(file, parts)) ? ['empty-table'] : [];
}

/**
 * After `set` or `reset` of the search path an unqualified name may be another table.
 * @param {readonly Token[]} code
 * @param {File} file
 * @returns {string[]}
 */
function setting(code, file) {
  const value = code.findIndex((token) => isChar(token, '=') || word(token) === 'to');
  const named = code.slice(1, value === -1 ? code.length : value).flatMap((_, k) => nameAt(code, k + 1)?.parts ?? []);
  if (!named.some((name) => isUnsure(name) || ['search_path', 'schema', 'all'].includes(name.toLowerCase()))) return [];
  for (const name of file.fresh) if (!name.includes('\0')) file.fresh.delete(name);
  return [];
}

/**
 * @param {readonly Token[]} code
 * @param {File} file
 * @returns {string[]}
 */
function create(code, file) {
  const rules = createIndex(code, file);
  createTable(code, file);
  createFunction(code, file);
  return rules;
}

const hidden = () => ['dynamic-sql'];
/** @type {ReadonlyMap<string, (code: readonly Token[], file: File) => string[]>} */
const BY_VERB = new Map([
  ['create', create],
  ['alter', alter],
  ['drop', drop],
  ['truncate', truncate],
  ['set', setting],
  ['reset', setting],
  ['do', hidden],
  ['prepare', hidden],
  ['execute', hidden],
]);

/**
 * The rules that each statement breaks, in the order of the file.
 * @param {readonly Token[]} tokens
 * @param {readonly Statement[]} statements
 * @returns {Set<string>[]}
 */
function judge(tokens, statements) {
  const schemaChange = statements.some(({ code }) => isSchemaChange(code));
  /** @type {File} */
  const file = { tokens, schemaChange, fresh: new Set(), made: [], altered: [] };
  return statements.map(({ code }) => {
    const own = BY_VERB.get(word(code[0]))?.(code, file) ?? [];
    return new Set([...own, ...rows(code, file), ...calls(code, file)]);
  });
}

/**
 * The `--` comments that stand on a line of their own, by line.
 * @param {readonly Token[]} tokens
 */
function commentLines(tokens) {
  const own = tokens.filter((token, i) => {
    const before = tokens[i - 1];
    const alone = before === undefined || endLine(before) < token.regel;
    return alone && token.soort === 'comment' && token.tekst.startsWith('--');
  });
  return new Map(own.map((token) => [token.regel, token]));
}

/**
 * The reasons above a statement cover its rules; every other comment with `unsafe-ok` is an error.
 * @param {readonly Token[]} tokens
 * @param {readonly Statement[]} statements
 * @returns {Finding[]}
 */
function findings(tokens, statements) {
  const broken = judge(tokens, statements);
  const lines = commentLines(tokens);
  /** @type {Set<Token>} */
  const used = new Set();
  const errors = statements.flatMap(({ line, first }, i) => {
    const rules = broken[i] ?? new Set();
    const covered = new Set();
    for (let above = line - 1; first && lines.has(above); above -= 1) {
      const comment = lines.get(above);
      const rule = REASON.exec(comment?.tekst ?? '')?.[1];
      if (comment === undefined || rule === undefined || !rules.has(rule)) continue;
      used.add(comment);
      covered.add(rule);
    }
    return Object.entries(RULES)
      .filter(([rule]) => rules.has(rule) && !covered.has(rule))
      .map(([rule, [what, form]]) => ({
        line,
        message: `${what ?? ''}; allowed: ${form ?? ''}, or a reason directly above the statement: -- unsafe-ok(${rule}): <reason> (R-DB-07)`,
      }));
  });
  const unused = tokens
    .filter((token) => token.soort === 'comment' && /unsafe-ok/i.test(token.tekst) && !used.has(token))
    .map(({ regel }) => ({ line: regel, message: BAD_REASON }));
  return [...errors, ...unused];
}

/**
 * @param {string} sql
 * @returns {Finding[]} the errors of one migration, sorted by line
 */
function fileFindings(sql) {
  const { tokens, fout } = lexPostgres(upDeel(sql));
  if (fout !== null) return [{ line: fout, message: UNREADABLE }];
  return findings(tokens, readStatements(tokens)).toSorted((a, b) => a.line - b.line);
}

/**
 * @param {readonly { naam: string, sql: string }[]} files the added migrations
 * @returns {string[]} the error lines, in the form `db/migrations/<file>:<line>: <what>; allowed: <form> (R-DB-07)`
 */
export function migrationSafetyLines(files) {
  return files.flatMap(({ naam, sql }) =>
    fileFindings(sql).map(({ line, message }) => `${shown(`db/migrations/${naam}`)}:${String(line)}: ${message}`),
  );
}
