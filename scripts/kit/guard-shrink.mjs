// The `guard files touched` line of the review package (spec guard-shrink): per changed floor file the assertions and
// table rows before and after, with DROP at a drop. It counts and marks; it judges nothing and blocks nothing. Pure: the
// caller reads the texts. Tested in test/scripts/guard-shrink.test.ts.
import ts from 'typescript';
import { FLOOR_OWN } from './floor.mjs';
import { lexPostgres } from './postgres-tokens.mjs';

/** @typedef {{ label: string, value: string, items: string[], rows: string[] }} SignalLine */
/** @typedef {'base' | 'head'} Side */
/** @typedef {(side: Side, file: string) => string | null} Read null: the file is not there */
/** @typedef {{ assertions: number, rows: number }} Counts */
/** @typedef {import('./postgres-tokens.mjs').Token} Token */
/** @typedef {{ files: string[], readable: boolean }} FloorList the files a list names, also the known ones of a damaged list */

const LABEL = 'guard files touched';
const FLOOR_LIST = '.kit/floor.json';
const FLOOR_SCRIPT = 'scripts/kit/floor.mjs';
const ASSERTING_SCRIPT = /\.tsx?$/;
const NO_TEST_FILE = /\.(?:mjs|json)$/;
/** pgTAP calls that assert nothing. */
const NO_ASSERTION = new Set(['plan', 'no_plan', 'finish', 'skip', 'todo', 'todo_start', 'todo_end', 'diag']);

/** Byte-order compare. @param {string} a @param {string} b */
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/** @param {string} text @returns {{ value: unknown } | null} null: no JSON */
function json(text) {
  try {
    /** @type {unknown} */
    const value = JSON.parse(text);
    return { value };
  } catch {
    return null;
  }
}

/** @param {string} file */
function scriptKind(file) {
  if (file.endsWith('.json')) return ts.ScriptKind.JSON;
  if (/\.[tj]sx$/.test(file)) return ts.ScriptKind.TSX;
  return /\.[cm]?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
}

/** @param {string} text @param {string} file */
const parse = (text, file) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file));

/** @param {ts.Node} node */
const isWrapper = (node) =>
  ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node);

/** The expression inside `as`, `satisfies` and parentheses. @param {ts.Expression} expression @returns {ts.Expression} */
function inner(expression) {
  if (ts.isAsExpression(expression) || ts.isSatisfiesExpression(expression) || ts.isParenthesizedExpression(expression))
    return inner(expression.expression);
  return expression;
}

/** Whether a call is one of the counted assertion forms. @param {ts.CallExpression} call */
function isAssertion(call) {
  const callee = call.expression;
  if (ts.isIdentifier(callee))
    return callee.text === 'expect' || callee.text === 'assert' || /^(?:expect|assert)[A-Z]/.test(callee.text);
  if (!ts.isPropertyAccessExpression(callee) || !ts.isIdentifier(callee.expression)) return false;
  const [root, name] = [callee.expression.text, callee.name.text];
  return root === 'expect' ? name === 'soft' || name === 'poll' : root === 'assert' && name !== 'fail';
}

/** The elements of an array literal that is not itself a cell list. @param {ts.Node} node */
function arrayRows(node) {
  if (!ts.isArrayLiteralExpression(node)) return 0;
  let parent = node.parent;
  while (isWrapper(parent)) parent = parent.parent;
  return ts.isArrayLiteralExpression(parent) ? 0 : node.elements.length;
}

/** The properties of the object literals that are the value of a module-level variable. @param {ts.SourceFile} source */
function moduleRows(source) {
  const declarations = source.statements.flatMap((statement) =>
    ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : [],
  );
  return declarations.reduce((sum, { initializer }) => {
    const value = initializer === undefined ? undefined : inner(initializer);
    return value !== undefined && ts.isObjectLiteralExpression(value) ? sum + value.properties.length : sum;
  }, 0);
}

/** @param {string} text @param {string} file @returns {Counts} */
function scriptCounts(text, file) {
  const source = parse(text, file);
  const asserting = ASSERTING_SCRIPT.test(file);
  const counts = { assertions: 0, rows: moduleRows(source) };
  /** @param {ts.Node} node */
  const visit = (node) => {
    if (asserting && ts.isCallExpression(node) && isAssertion(node)) counts.assertions += 1;
    counts.rows += arrayRows(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return counts;
}

/** Whether a statement is `select <name>(` with an unqualified name that asserts. @param {Token[]} statement */
function isSqlAssertion([select, name, open]) {
  if (select?.text.toLowerCase() !== 'select' || name?.kind !== 'word' || open?.text !== '(') return false;
  return !NO_ASSERTION.has(name.text.toLowerCase());
}

/** The index after the `)` that closes the `(` at `start`. @param {Token[]} tokens @param {number} start */
function groupEnd(tokens, start) {
  let depth = 0;
  for (let i = start; i < tokens.length; i += 1) {
    const text = tokens[i]?.text;
    if (text === '(') depth += 1;
    else if (text === ')') depth -= 1;
    if (depth === 0) return i + 1;
  }
  return tokens.length;
}

/** The parenthesised groups of the list that starts at `start`, right after `values`. @param {Token[]} tokens @param {number} start */
function valueGroups(tokens, start) {
  let groups = 0;
  let i = start;
  while (tokens[i]?.text === '(') {
    groups += 1;
    i = groupEnd(tokens, i);
    if (tokens[i]?.text !== ',') break;
    i += 1;
  }
  return groups;
}

/** @param {string} sql @returns {Counts | null} null: the lexer cannot read it */
function sqlCounts(sql) {
  const lexed = lexPostgres(sql);
  if (lexed.error !== null) return null;
  const tokens = lexed.tokens.filter((token) => token.kind !== 'comment');
  const counts = { assertions: 0, rows: 0 };
  let start = 0;
  for (const [i, token] of tokens.entries()) {
    if (token.kind === 'word' && token.text.toLowerCase() === 'values') counts.rows += valueGroups(tokens, i + 1);
    if (token.text === ';') start = i + 1;
    else if (i === start && isSqlAssertion(tokens.slice(i, i + 3))) counts.assertions += 1;
  }
  return counts;
}

/** @param {string} text @param {string} file @returns {Counts | null} null: unreadable */
export function countsOf(text, file) {
  if (file.endsWith('.sql')) return sqlCounts(text);
  if (file.endsWith('.json') && json(text) === null) return null;
  return scriptCounts(text, file);
}

/** What `.kit/floor.json` names; a missing list names nothing. @param {string | null} text @returns {FloorList} */
function listedFiles(text) {
  if (text === null) return { files: [], readable: true };
  const list = json(text)?.value;
  const outcomes = isObject(list) ? list['outcomes'] : undefined;
  if (!isObject(outcomes)) return { files: [], readable: false };
  const arrays = Object.values(outcomes);
  const entries = arrays.flatMap((value) => (Array.isArray(value) ? [...value] : []));
  const files = entries.flatMap((entry) =>
    isObject(entry) && typeof entry['file'] === 'string' ? [entry['file']] : [],
  );
  return { files, readable: files.length === entries.length && arrays.every((value) => Array.isArray(value)) };
}

// `VLOER_EIGEN` is the name on a base from before the English names (spec english-conversion-identifiers).
const OWN_NAMES = new Set(['FLOOR_OWN', 'VLOER_EIGEN']);

/** The initializer of `FLOOR_OWN` without `Object.freeze(…)`. @param {string} text */
function ownValue(text) {
  const declaration = parse(text, FLOOR_SCRIPT)
    .statements.flatMap((statement) =>
      ts.isVariableStatement(statement) ? [...statement.declarationList.declarations] : [],
    )
    .find((d) => ts.isIdentifier(d.name) && OWN_NAMES.has(d.name.text));
  if (declaration?.initializer === undefined) return null;
  const value = inner(declaration.initializer);
  const frozen = ts.isCallExpression(value) && value.expression.getText() === 'Object.freeze';
  const argument = frozen ? value.arguments[0] : value;
  return argument === undefined ? null : inner(argument);
}

/** The floor files that `floor.mjs` names itself; a missing script names nothing. @param {string | null} text @returns {FloorList} */
function ownFiles(text) {
  if (text === null) return { files: [], readable: true };
  const value = ownValue(text);
  if (value === null || !ts.isArrayLiteralExpression(value)) return { files: [], readable: false };
  const files = value.elements.flatMap((element) => (ts.isStringLiteralLike(element) ? [element.text] : []));
  return { files, readable: files.length === value.elements.length };
}

/** The known floor files, and the sides where a list cannot be read. @param {Read} read */
function floorFiles(read) {
  const atBase = listedFiles(read('base', FLOOR_LIST));
  const own = ownFiles(read('base', FLOOR_SCRIPT));
  const atHead = listedFiles(read('head', FLOOR_LIST));
  const unreadable = [...(atBase.readable && own.readable ? [] : ['the base']), ...(atHead.readable ? [] : ['HEAD'])];
  return { known: new Set([...FLOOR_OWN, ...atBase.files, ...own.files, ...atHead.files]), unreadable };
}

/** @param {string} file @param {Counts} before @param {Counts} after */
function numbers(file, before, after) {
  const rows = `table rows ${String(before.rows)} → ${String(after.rows)}`;
  if (NO_TEST_FILE.test(file)) return `no test file, read the change; ${rows}`;
  return `assertions ${String(before.assertions)} → ${String(after.assertions)}, ${rows}`;
}

/** The row of one touched floor file. @param {string} file @param {Read} read */
function fileRow(file, read) {
  const none = { assertions: 0, rows: 0 };
  const [base, head] = [read('base', file), read('head', file)];
  const before = base === null ? none : countsOf(base, file);
  const after = head === null ? none : countsOf(head, file);
  const gone = head === null ? ' (file gone)' : '';
  if (before === null || after === null) {
    const sides = [...(before === null ? ['the base'] : []), ...(after === null ? ['HEAD'] : [])];
    return { file, drop: true, text: `unreadable at ${sides.join(' and ')}, DROP${gone}` };
  }
  const drop = gone !== '' || after.assertions < before.assertions || after.rows < before.rows;
  return { file, drop, text: `${numbers(file, before, after)}${drop ? `, DROP${gone}` : ''}` };
}

/** @param {readonly string[]} paths the changed paths @param {Read} read @returns {SignalLine} */
export function guardFilesLine(paths, read) {
  const { known, unreadable } = floorFiles(read);
  const found = paths.filter((file) => known.has(file)).map((file) => fileRow(file, read));
  found.sort((a, b) => Number(b.drop) - Number(a.drop) || compare(a.file, b.file));
  const counts = `${String(found.length)}, ${String(found.filter((row) => row.drop).length)} with a drop`;
  let value = found.length === 0 ? '0' : counts;
  if (unreadable.length > 0) value = `floor list unreadable at ${unreadable.join(' and ')}, ${counts}`;
  return { label: LABEL, value, items: [], rows: found.map((row) => `  - ${row.file}: ${row.text}`) };
}
