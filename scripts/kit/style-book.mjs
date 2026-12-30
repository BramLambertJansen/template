// The style book of an app (spec style-book): one row with its reasons per own component. check:catalog runs it.
// Ships to apps.
import { saysEnough } from './component-search.mjs';

export const STYLE_BOOK = 'docs/design/style-book.md';
const HEADING = '## Own components';
const COLUMNS = ['Component', 'Why it exists', 'Why nothing existing was enough'];
const TABLE = `| ${COLUMNS.join(' | ')} |`;
const WRONG_FORM = `${STYLE_BOOK}: needs one heading "${HEADING}" with one table: ${TABLE}`;
const OPEN_COMMENT = `${STYLE_BOOK}: a comment (<!--) never closes; close it with -->`;
const MISSING = `${STYLE_BOOK} is missing, and src/web/ui has own components: make it with the heading "${HEADING}" and the table ${TABLE}`;

/** @typedef {{ name: string, file: string }} Own */
/** @typedef {{ line: number, cells: string[] }} Row */
/** @typedef {{ name: string, reasons: string[], line: number }} Named */

/** @param {string} line a line of a table @returns {string[]} its cells; `\|` is a bar inside one, the outer bars are optional */
function cellsOf(line) {
  const cells = line.split(/(?<!\\)\|/).map((cell) => cell.trim());
  if (line.trimStart().startsWith('|')) cells.shift();
  if (cells.at(-1) === '') cells.pop();
  return cells;
}

/** The text without its comments. A comment keeps its line breaks, so that the line numbers stay right. @param {string} text */
function withoutComments(text) {
  return text.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, ''));
}

/** The lines with a bar under the heading; undefined without exactly one heading. @param {string} shown @returns {Row[] | undefined} */
function tableOf(shown) {
  const lines = shown.split(/\r?\n/);
  const [start, second] = lines.flatMap((line, index) => (line.trimEnd() === HEADING ? [index] : []));
  if (start === undefined || second !== undefined) return undefined;
  const after = lines.slice(start + 1);
  const end = after.findIndex((line) => /^#{1,2}\s/.test(line));
  return after
    .slice(0, end === -1 ? after.length : end)
    .flatMap((line, index) => (line.includes('|') ? [{ line: start + index + 2, cells: cellsOf(line) }] : []));
}

/** The rows below the heading row and the line of dashes; undefined when the form is wrong. @param {string} shown */
function rowsOf(shown) {
  const [head, dashes, ...rows] = tableOf(shown) ?? [];
  const isHead = head?.cells.join('|') === COLUMNS.join('|');
  const isDashes = dashes?.cells.length === COLUMNS.length && dashes.cells.every((cell) => /^:?-+:?$/.test(cell));
  return isHead && isDashes ? rows : undefined;
}

/** @param {Row} row @returns {Named} the name, with or without backticks, and the two reasons */
function namedOf({ line, cells: [first = '', ...reasons] }) {
  return { name: first.replace(/^`(.*)`$/, '$1'), reasons, line };
}

/** @param {Named} row @param {(text: string) => string[]} keysOf @returns {string[]} */
function reasonErrors({ name, reasons, line }, keysOf) {
  return reasons.flatMap((reason, index) =>
    saysEnough(reason, name, keysOf)
      ? []
      : [
          `${STYLE_BOOK}:${String(line)}: "${String(COLUMNS[index + 1])}" of ${name} needs at least three words that are not in the name`,
        ],
  );
}

/** @param {Named[]} rows @param {Set<string>} own @param {(text: string) => string[]} keysOf @returns {string[]} */
function rowErrors(rows, own, keysOf) {
  const seen = new Set();
  return rows.flatMap((row) => {
    const { name, reasons, line } = row;
    const at = `${STYLE_BOOK}:${String(line)}:`;
    if (name === '' || reasons.length !== COLUMNS.length - 1)
      return [`${at} a row has three cells, the first with the name of the component`];
    if (!own.has(name))
      return [`${at} ${name} is no own component of src/web/ui; remove the row, or use the name that screens import`];
    if (seen.has(name)) return [`${at} a second row for ${name}; keep one`];
    seen.add(name);
    return reasonErrors(row, keysOf);
  });
}

/**
 * What the style book of an app lacks.
 * @param {readonly Own[]} own the own components, under the name that screens import
 * @param {string | null} text the content of the style book, null when there is none
 * @param {(text: string) => string[]} keysOf the words of a text
 * @returns {string[]} the messages, empty when all is well
 */
export function styleBookErrors(own, text, keysOf) {
  if (text === null) return own.length === 0 ? [] : [MISSING];
  const shown = withoutComments(text);
  if (shown.includes('<!--')) return [OPEN_COMMENT];
  const rows = rowsOf(shown)?.map(namedOf);
  if (rows === undefined) return [WRONG_FORM];
  // A row with the wrong cells counts as a row: its component gets one message.
  const named = new Set(rows.map(({ name }) => name));
  const missing = own
    .filter(({ name }) => !named.has(name))
    .map(({ name, file }) => `${name}: no row under "Own components" in ${STYLE_BOOK} (${file})`);
  const names = new Set(own.map(({ name }) => name));
  return [...missing, ...rowErrors(rows, names, keysOf)];
}
