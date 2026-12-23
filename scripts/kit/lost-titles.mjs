// The `test titles lost` line of the review package (spec signals, AC-14 and AC-15): live test titles that a branch
// renames, removes or switches off, in script test files and in the pgTAP files of db/tests/. Pure: the caller reads the
// texts. Tested in test/scripts/signals.test.ts.
import { TESTBESTAND } from '../../rails/hooks/lib/ac-dekking.mjs';
import { liveTitles } from './floor-tests.mjs';
import { lexPostgres } from './postgres-tokens.mjs';

/** @typedef {{ status: string, path: string, old: string | null }} Change */
/** @typedef {(side: 'from' | 'head', file: string) => string} Read */
/** @typedef {{ file: string, before: Set<string>, after: Set<string> }} Titles the titles of one change, under its base path */

const SCRIPT_FILE = /\.(?:tsx?|mts|cts|jsx?|mjs|cjs)$/;
const SQL_TEST_FILE = /^db\/tests\/.*\.sql$/;
const FIXTURES = /(?:^|\/)fixtures\//;
const NOT_A_TITLE = new Set(['skip', 'todo', 'todo_start']);
const MAX_ROWS = 30;

/** Byte-order compare. @param {string} a @param {string} b */
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** @param {string} file */
const holdsTitles = (file) =>
  !FIXTURES.test(file) && (SQL_TEST_FILE.test(file) || (TESTBESTAND.test(file) && SCRIPT_FILE.test(file)));

/**
 * The string right before the `);` of a `select <name>(` statement without a schema; null for any other statement.
 * @param {import('./postgres-tokens.mjs').Token[]} statement the tokens before the `;`, without comments
 */
function titleOf(statement) {
  const [select, name, open] = statement;
  if (select?.tekst.toLowerCase() !== 'select' || name?.soort !== 'word' || open?.tekst !== '(') return null;
  if (NOT_A_TITLE.has(name.tekst.toLowerCase()) || statement.at(-1)?.tekst !== ')') return null;
  const last = statement.at(-2);
  return last?.soort === 'string' ? last.tekst.slice(1, -1).replaceAll("''", "'") : null;
}

/** The titles of a pgTAP text (AC-15); null when it cannot be read. @param {string} sql */
function sqlTitles(sql) {
  const { tokens, fout } = lexPostgres(sql);
  if (fout !== null) return null;
  /** @type {Set<string>} */
  const titles = new Set();
  /** @type {typeof tokens} */
  let statement = [];
  for (const token of tokens) {
    if (token.soort === 'comment') continue;
    if (token.tekst !== ';') {
      statement.push(token);
      continue;
    }
    const title = titleOf(statement);
    if (title !== null) titles.add(title);
    statement = [];
  }
  return titles;
}

/** The titles of one side of a change; empty without a file that holds titles, null when unreadable. @param {string | null} file @param {'from' | 'head'} side @param {Read} read */
function titlesOn(file, side, read) {
  if (file === null || !holdsTitles(file)) return new Set();
  const text = read(side, file);
  return file.endsWith('.sql') ? sqlTitles(text) : liveTitles(text, file, { testsOnly: true });
}

/**
 * The titles per change. A change with an unreadable side is left out on both sides and listed by its path.
 * @param {Change[]} changes @param {Read} read
 */
function collect(changes, read) {
  /** @type {Titles[]} */
  const files = [];
  /** @type {string[]} */
  const unreadable = [];
  for (const c of changes) {
    const file = c.old ?? c.path;
    const before = titlesOn(c.status === 'A' ? null : file, 'from', read);
    const after = titlesOn(c.status === 'D' ? null : c.path, 'head', read);
    if (before === null || after === null) unreadable.push(file);
    else files.push({ file, before, after });
  }
  return { files, unreadable };
}

/**
 * With a title in `b` files on the base and `h` at HEAD, `b - h` are lost: the first base files in byte order whose own
 * HEAD text no longer has it.
 * @param {Titles[]} files sorted by file @returns {{ file: string, title: string }[]}
 */
function lostRows(files) {
  /** @type {Map<string, number>} */
  const atHead = new Map();
  for (const { after } of files) for (const title of after) atHead.set(title, (atHead.get(title) ?? 0) + 1);
  /** @type {Map<string, { without: string[], balance: number }>} */
  const atBase = new Map();
  for (const { file, before, after } of files) {
    for (const title of before) {
      const seen = atBase.get(title) ?? { without: [], balance: -(atHead.get(title) ?? 0) };
      seen.balance += 1;
      if (!after.has(title)) seen.without.push(file);
      atBase.set(title, seen);
    }
  }
  return [...atBase].flatMap(([title, { without, balance }]) =>
    without.slice(0, Math.max(0, balance)).map((file) => ({ file, title })),
  );
}

/**
 * The signal line with one row per lost title or unreadable file.
 * @param {Change[]} changes @param {Read} read the text of a file on the base (`from`) or at `head`
 */
export function lostTitlesLine(changes, read) {
  const { files, unreadable } = collect(changes, read);
  files.sort((a, b) => compare(a.file, b.file));
  const found = [
    ...lostRows(files).map(({ file, title }) => ({ file, title, text: JSON.stringify(title) })),
    ...unreadable.map((file) => ({ file, title: '', text: 'unreadable' })),
  ].sort((a, b) => compare(a.file, b.file) || compare(a.title, b.title));
  const rows = found.slice(0, MAX_ROWS).map(({ file, text }) => `  - ${file}: ${text}`);
  const more = found.length > MAX_ROWS ? [`  - … ${String(found.length - MAX_ROWS)} more`] : [];
  return { label: 'test titles lost', value: String(found.length), items: [], rows: [...rows, ...more] };
}
