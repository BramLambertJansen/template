// Parser keyword scan of the English conversion (spec english-conversion-tools, deel F; risk map item 1 of
// docs/english-conversion.md). The kit and the hooks read Dutch keywords from documents, GitHub texts and reports; those
// literals must all be in .kit/parser-keywords.json, so phase 2 knows every parser that has to learn English and the
// language detector can mask them. The strict channel `parser-keywords` in `pnpm ratchet` scans `scripts/kit/*.mjs`
// and `rails/hooks/**/*.mjs` and is red for a Dutch parser literal that is not listed for its file, and for a listed
// literal that no longer occurs in its file. Only in the template. `node scripts/kit/parser-keywords.mjs --write`
// regenerates the file: it keeps every listed literal that still occurs and adds every Dutch literal the scan finds.
//
// A parser literal is a regex (its source without a leading `^`), a string member of `new Set([...])`, or the string
// argument of `.startsWith()`, `.endsWith()` or `.includes()`. It is Dutch when the deel B detector says so, or when one
// of its words is a Dutch term of the glossary: a word of a code span in the Dutch column of docs/glossary.md that occurs
// nowhere in the English column. Single words are too short for the detector, the frozen terms are not.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { isDutch, PARSER_KEYWORDS } from './language-detector.mjs';
import { lexSpans } from './lexer.mjs';
import { inTemplate } from './template-release.mjs';

export const CLASSES = Object.freeze(['document', 'github', 'report', 'config', 'cli']);
const CALLS = new Set(['startsWith', 'endsWith', 'includes']);
const KIT_ROOT = path.join(import.meta.dirname, '../..');

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {{ file: string, literal: string }} Literal */
/** @typedef {{ literal: string, file: string, class: string }} Entry */

/** The words of a literal, without regex escapes such as `\s`. @param {string} text */
function words(text) {
  return (text.replaceAll(/\\[a-zA-Z]/g, ' ').match(/\p{L}{2,}/gu) ?? []).map((word) => word.toLowerCase());
}

// Words in a Dutch code span of the glossary that are technical or English, not Dutch: file extensions, tool names and
// English words that the glossary quotes as they are.
const NOT_DUTCH = new Set(['az', 'za', 'claude', 'door', 'gates', 'json', 'mjs', 'pnpm', 'prompts']);

/** The words of the code spans of a cell: three letters or more, or a whole span. @param {string} cell */
const spanWords = (cell) =>
  (cell.match(/`[^`]+`/g) ?? []).flatMap((span) => {
    const found = words(span);
    return found.filter((word) => word.length >= 3 || found.length === 1);
  });

/**
 * The Dutch glossary terms, from the glossary next to this kit (fixed, not of the scanned root): the words of the code
 * spans in the Dutch column that occur nowhere in the English column, of three letters or more unless the word is a
 * whole code span (`Nu`).
 * @returns {Set<string>}
 */
function glossaryTerms() {
  const file = path.join(KIT_ROOT, 'docs/glossary.md');
  if (!existsSync(file)) return new Set();
  /** @type {Set<string>} */
  const dutch = new Set();
  /** @type {Set<string>} */
  const english = new Set();
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim().startsWith('|')) continue;
    const [left = '', right = ''] = line.trim().replace(/^\|/, '').split('|');
    for (const word of spanWords(left)) dutch.add(word);
    for (const word of words(right)) english.add(word);
  }
  return new Set([...dutch].filter((word) => !english.has(word) && !NOT_DUTCH.has(word)));
}

const TERMS = glossaryTerms();

/** @param {string} text */
export function isDutchLiteral(text) {
  return isDutch(text, []) || words(text).some((word) => TERMS.has(word));
}

/** The string members of `new Set([...])` and the string argument of a parsing call. @param {ts.Node} node */
function nodeLiterals(node) {
  if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Set') {
    const list = node.arguments?.[0];
    return list !== undefined && ts.isArrayLiteralExpression(list)
      ? list.elements.filter(ts.isStringLiteral).map((element) => element.text)
      : [];
  }
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    CALLS.has(node.expression.name.text)
  ) {
    const argument = node.arguments[0];
    return argument !== undefined && ts.isStringLiteral(argument) ? [argument.text] : [];
  }
  return [];
}

/**
 * Every parser literal of a file, Dutch or not: regexes from the shared lexer (never in a comment), Set members and
 * call arguments from the parse tree.
 * @param {string} text
 * @param {string} file
 * @returns {string[]}
 */
function fileLiterals(text, file) {
  const regexes = lexSpans(text, { file })
    .filter((span) => span.kind === 'regex')
    .map((span) => span.text.replace(/^\^/, ''));
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  /** @type {string[]} */
  const found = [];
  /** @param {ts.Node} node */
  const visit = (node) => {
    found.push(...nodeLiterals(node));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...regexes, ...found];
}

/** The scanned files of a root, relative and sorted. @param {string} root */
function scannedFiles(root) {
  /** @type {string[]} */
  const files = [];
  const kit = path.join(root, 'scripts/kit');
  if (existsSync(kit))
    for (const entry of readdirSync(kit, { withFileTypes: true }))
      if (entry.isFile() && entry.name.endsWith('.mjs')) files.push(`scripts/kit/${entry.name}`);
  const hooks = path.join(root, 'rails/hooks');
  if (existsSync(hooks))
    for (const entry of readdirSync(hooks, { withFileTypes: true, recursive: true }))
      if (entry.isFile() && entry.name.endsWith('.mjs'))
        files.push(path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
  return files.sort();
}

/** @param {Literal} a @param {Literal} b */
const byFileThenLiteral = (a, b) =>
  a.file === b.file ? (a.literal < b.literal ? -1 : a.literal > b.literal ? 1 : 0) : a.file < b.file ? -1 : 1;

/**
 * The Dutch parser literals of the scanned files, one per distinct (file, literal), sorted by file then literal.
 * @param {string} root
 * @returns {Literal[]}
 */
export function parserLiterals(root) {
  return scannedFiles(root)
    .flatMap((file) =>
      [...new Set(fileLiterals(readFileSync(path.join(root, file), 'utf8'), file))]
        .filter(isDutchLiteral)
        .map((literal) => ({ file, literal })),
    )
    .sort(byFileThenLiteral);
}

/**
 * The entries of the keyword file, or the reason it cannot be read.
 * @param {string} root
 * @returns {{ entries: Entry[] } | { error: string }}
 */
function readEntries(root) {
  const file = path.join(root, PARSER_KEYWORDS);
  if (!existsSync(file)) return { error: 'missing' };
  /** @type {unknown} */
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return { error: 'not valid JSON' };
  }
  if (typeof data !== 'object' || data === null || Reflect.get(data, 'version') !== 1)
    return { error: 'not version 1' };
  const entries = Reflect.get(data, 'entries');
  if (!Array.isArray(entries)) return { error: 'not version 1' };
  return {
    entries: entries.flatMap((/** @type {unknown} */ entry) => {
      if (typeof entry !== 'object' || entry === null) return [];
      const literal = Reflect.get(entry, 'literal');
      const owner = Reflect.get(entry, 'file');
      const kind = Reflect.get(entry, 'class');
      return typeof literal === 'string' && typeof owner === 'string' && typeof kind === 'string'
        ? [{ literal, file: owner, class: kind }]
        : [];
    }),
  };
}

/**
 * Whether a listed literal still occurs in its file: inside a string, template or regex of that file, never only in a
 * comment. A file that is gone has no literals.
 * @param {string} root
 * @param {Entry} entry
 * @param {Map<string, string[]>} cache
 */
function occurs(root, entry, cache) {
  let texts = cache.get(entry.file);
  if (texts === undefined) {
    const file = path.join(root, entry.file);
    texts = existsSync(file)
      ? lexSpans(readFileSync(file, 'utf8'), { file: entry.file })
          .filter((span) => span.kind !== 'comment')
          .map((span) => span.text)
      : [];
    cache.set(entry.file, texts);
  }
  return texts.some((text) => text.includes(entry.literal));
}

/**
 * Whether a found literal is listed for its file: each of its Dutch words is in a literal listed for that file, so a
 * known keyword inside a larger regex (`/^Toets:\s*(\S+)/`) is covered and a new one beside it (`Nu|Klaar als:`) is not.
 * @param {Literal} found
 * @param {readonly Entry[]} entries
 */
function listed(found, entries) {
  const own = entries.filter((entry) => entry.file === found.file);
  if (own.some((entry) => entry.literal === found.literal)) return true;
  const dutch = words(found.literal).filter((word) => TERMS.has(word) || isDutch(word, []));
  const covered = new Set(own.flatMap((entry) => words(entry.literal)));
  return dutch.length > 0 && dutch.every((word) => covered.has(word));
}

/**
 * Strict channel `parser-keywords`. Outside the template: `[]`.
 * @param {string} root
 * @returns {Violation[]}
 */
export function parserKeywordsViolations(root) {
  if (!inTemplate(root)) return [];
  const read = readEntries(root);
  if ('error' in read)
    return [{ key: `parser-keywords:${read.error}`, message: `parser keywords: ${PARSER_KEYWORDS} ${read.error}` }];
  const missing = parserLiterals(root)
    .filter((found) => !listed(found, read.entries))
    .map(({ file, literal }) => ({
      key: `parser-keywords:not-listed:${file}:${literal}`,
      message: `${file}: Dutch parser literal "${literal}" is not in ${PARSER_KEYWORDS}`,
    }));
  /** @type {Map<string, string[]>} */
  const cache = new Map();
  const stale = read.entries
    .filter((entry) => !occurs(root, entry, cache))
    .map(({ file, literal }) => ({
      key: `parser-keywords:stale:${file}:${literal}`,
      message: `${file}: Dutch parser literal "${literal}" listed but no longer in ${file}`,
    }));
  return [...missing, ...stale];
}

/** The files a listed literal may move to: the scanned files and `.claude/hooks/*.mjs`. @param {string} root */
function candidateFiles(root) {
  const hooks = path.join(root, '.claude/hooks');
  const own = existsSync(hooks)
    ? readdirSync(hooks)
        .filter((name) => name.endsWith('.mjs'))
        .map((name) => `.claude/hooks/${name}`)
    : [];
  return [...scannedFiles(root), ...own];
}

/**
 * A listed entry that still occurs in its file stays; one that no longer does moves to every candidate file that has it
 * inside a parser literal (a literal listed under the wrong file keeps masking it; a message that only mentions it does
 * not count), or goes.
 * @param {string} root
 * @param {readonly Entry[]} entries
 * @returns {Entry[]}
 */
function keptEntries(root, entries) {
  /** @type {Map<string, string[]>} */
  const cache = new Map();
  const parsers = candidateFiles(root).map((file) => ({
    file,
    literals: fileLiterals(readFileSync(path.join(root, file), 'utf8'), file),
  }));
  /** @type {Map<string, Entry>} */
  const kept = new Map();
  for (const entry of entries) {
    const homes = occurs(root, entry, cache)
      ? [entry.file]
      : parsers.filter(({ literals }) => literals.some((text) => text.includes(entry.literal))).map(({ file }) => file);
    for (const file of homes) kept.set(`${file}\n${entry.literal}`, { ...entry, file });
  }
  return [...kept.values()];
}

/**
 * The class of a new entry: `cli` for a flag, else the class of the other entries of its file, else `document`.
 * @param {Literal} found
 * @param {readonly Entry[]} kept
 */
const newClass = (found, kept) =>
  found.literal.startsWith('--') ? 'cli' : (kept.find((entry) => entry.file === found.file)?.class ?? 'document');

/**
 * The regenerated entries: every listed entry, in the file where it occurs, plus every unlisted Dutch literal.
 * @param {string} root
 * @returns {Entry[]}
 */
export function regeneratedEntries(root) {
  const read = readEntries(root);
  const kept = 'error' in read ? [] : keptEntries(root, read.entries);
  const added = parserLiterals(root)
    .filter((found) => !listed(found, kept))
    .map((found) => ({ literal: found.literal, file: found.file, class: newClass(found, kept) }));
  return [...kept, ...added];
}

if (import.meta.main) {
  if (process.argv.includes('--write')) {
    const entries = regeneratedEntries(process.cwd());
    mkdirSync(path.join(process.cwd(), path.dirname(PARSER_KEYWORDS)), { recursive: true });
    writeFileSync(path.join(process.cwd(), PARSER_KEYWORDS), `${JSON.stringify({ version: 1, entries }, null, 2)}\n`);
    console.info(`✓ parser-keywords: ${String(entries.length)} entries written to ${PARSER_KEYWORDS}`);
  } else {
    console.error('✗ parser-keywords: run through pnpm ratchet (strict channel).');
    process.exitCode = 1;
  }
}
