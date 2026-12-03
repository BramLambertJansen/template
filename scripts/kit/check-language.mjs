// Shadow runner `check-language` of `pnpm ratchet` (spec english-conversion-tools, deel B; ADR 0116, criterion D1). It
// counts Dutch text units per directory and reports a directory whose count rose against the merge-base. A unit is a
// Markdown paragraph, a comment, a string, a test name or a file name (extractUnits); the language detector judges each
// (scripts/kit/language-detector.mjs). The runner reads only the files of `git diff -M <base>...HEAD`, so its cost
// follows the size of the change; `pnpm check:language` (check-language-cli.mjs) counts every tracked file. Only in the
// template: an app returns nothing. While in shadow the rulebook does not name the check (R-PRINC-10).
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import ts from 'typescript';
import { vergelijkingsbasis } from './basis.mjs';
import { isDutch, readParserKeywords } from './language-detector.mjs';
import { lexSpans } from './lexer.mjs';
import { inTemplate } from './template-release.mjs';

/** @typedef {{ kind: 'prose' | 'comment' | 'string' | 'testName' | 'path', text: string, line: number }} Unit */
/** @typedef {(ref: string, file: string) => string | null} ReadBlob */
/** @typedef {{ path: string, presentOnBase: boolean }} Exception */

/**
 * The closed exception list (spec english-conversion-tools, deel B). A path ending in `/` is a directory prefix.
 * `presentOnBase`: only the files that already exist on the merge-base are excepted.
 * @type {readonly Exception[]}
 */
export const EXCEPTIONS = Object.freeze(
  [
    { path: 'docs/reviews/', presentOnBase: false },
    { path: 'docs/roadmap-archief.md', presentOnBase: false },
    { path: 'docs/glossary.md', presentOnBase: false },
    { path: 'test/scripts/fixtures/english-conversion/', presentOnBase: false },
    { path: '.kit/rename-map.json', presentOnBase: false },
    { path: '.kit/parser-keywords.json', presentOnBase: false },
    { path: 'db/migrations/', presentOnBase: true },
    { path: 'docs/template-changelog.d/', presentOnBase: true },
  ].map((entry) => Object.freeze(entry)),
);

const CODE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const TEST_CALLS = new Set(['describe', 'it', 'test']);
const TEST_MODIFIERS = new Set(['skip', 'only', 'each']);
const FENCE = /^\s*(?:```|~~~)/;

/** @param {string} root @param {readonly string[]} args */
function git(root, args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return { ok: r.status === 0, out: r.stdout ?? '' };
}

/** @param {string} root @returns {ReadBlob} */
const gitReader = (root) => (ref, file) => {
  const r = git(root, ['show', `${ref}:${file}`]);
  return r.ok ? r.out : null;
};

/** The file name as one unit: the basename without extension, `-`, `_` and `.` as spaces. @param {string} file @returns {Unit} */
function pathUnit(file) {
  const base = path.posix.basename(file).replace(/\.[^.]*$/, '');
  return { kind: 'path', text: base.replace(/[-_.]/g, ' '), line: 0 };
}

/** One `prose` unit per paragraph outside fenced code. @param {string} text @returns {Unit[]} */
function markdownUnits(text) {
  /** @type {Unit[]} */
  const units = [];
  /** @type {{ line: number, lines: string[] } | null} */
  let paragraph = null;
  let fenced = false;
  const flush = () => {
    if (paragraph !== null) units.push({ kind: 'prose', text: paragraph.lines.join(' '), line: paragraph.line });
    paragraph = null;
  };
  text.split('\n').forEach((line, index) => {
    if (FENCE.test(line)) {
      flush();
      fenced = !fenced;
    } else if (fenced || line.trim() === '') flush();
    else if (paragraph === null) paragraph = { line: index + 1, lines: [line] };
    else paragraph.lines.push(line);
  });
  flush();
  return units;
}

/** Whether a call's callee is describe/it/test, optionally with .skip, .only or .each (also `test.each(t)(…)`). @param {ts.Expression} callee */
function isTestCallee(callee) {
  let node = callee;
  if (ts.isCallExpression(node)) node = node.expression;
  while (ts.isPropertyAccessExpression(node) && TEST_MODIFIERS.has(node.name.text)) node = node.expression;
  return ts.isIdentifier(node) && TEST_CALLS.has(node.text);
}

/** `line\0text` keys of the string first arguments of test calls. @param {string} file @param {string} text */
function testNameKeys(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  /** @type {Set<string>} */
  const keys = new Set();
  /** @param {ts.Node} node */
  const visit = (node) => {
    if (ts.isCallExpression(node) && isTestCallee(node.expression)) {
      const first = node.arguments[0];
      if (first !== undefined && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))) {
        const line = source.getLineAndCharacterOfPosition(first.getStart(source)).line + 1;
        keys.add(`${String(line)}\u0000${ts.isStringLiteral(first) ? first.text : (first.rawText ?? first.text)}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return keys;
}

/** @param {string} file @param {string} text @returns {Unit[]} */
function codeUnits(file, text) {
  const names = testNameKeys(file, text);
  /** @type {Unit[]} */
  const units = [];
  for (const span of lexSpans(text, { file })) {
    if (span.kind === 'regex') continue;
    /** @type {Unit['kind']} */
    let kind = 'comment';
    if (span.kind !== 'comment') kind = names.has(`${String(span.line)}\u0000${span.text}`) ? 'testName' : 'string';
    units.push({ kind, text: span.text, line: span.line });
  }
  return units;
}

/** String literals matched by `pattern`, decoded by `decode`. @param {string} text @param {RegExp} pattern @param {(raw: string) => string} decode @returns {Unit[]} */
function literalUnits(text, pattern, decode) {
  return [...text.matchAll(pattern)].map((match) => ({
    kind: 'string',
    text: decode(match[0]),
    line: text.slice(0, match.index).split('\n').length,
  }));
}

/** @param {string} raw */
function jsonString(raw) {
  try {
    const value = JSON.parse(raw);
    return typeof value === 'string' ? value : raw.slice(1, -1);
  } catch {
    return raw.slice(1, -1);
  }
}

/**
 * The text units of one file: by type, plus one `path` unit for the file name.
 * @param {string} file
 * @param {string} text
 * @returns {Unit[]}
 */
export function extractUnits(file, text) {
  /** @type {Unit[]} */
  let units = [];
  if (file.endsWith('.md')) units = markdownUnits(text);
  else if (CODE.test(file)) units = codeUnits(file, text);
  else if (file.endsWith('.json')) units = literalUnits(text, /"(?:[^"\\\n]|\\.)*"/g, jsonString);
  else if (file.endsWith('.sql'))
    units = literalUnits(text, /'(?:[^']|'')*'/g, (raw) => raw.slice(1, -1).replace(/''/g, "'"));
  return [...units, pathUnit(file)];
}

/** Whether `file` has content the extractor reads. @param {string} file */
const readable = (file) => /\.(?:md|json|sql)$/.test(file) || CODE.test(file);

/** The directory of a file: the first two segments, `.` for a root file. @param {string} file */
const directoryOf = (file) => (file.includes('/') ? file.split('/').slice(0, -1).slice(0, 2).join('/') : '.');

/** @param {Exception} entry @param {string} file */
const under = (entry, file) => (entry.path.endsWith('/') ? file.startsWith(entry.path) : file === entry.path);

/**
 * Whether a file is excepted. `onBase(file)` says whether it exists on the merge-base.
 * @param {string} file
 * @param {(file: string) => boolean} onBase
 */
const excepted = (file, onBase) =>
  EXCEPTIONS.some((entry) => under(entry, file) && (!entry.presentOnBase || onBase(file)));

/**
 * The number of Dutch units of one file, or 0 when it is missing.
 * @param {{ ref: string, file: string, keywords: readonly string[], readBlob: ReadBlob }} source
 */
function countFile({ ref, file, keywords, readBlob }) {
  const text = readable(file) ? readBlob(ref, file) : '';
  if (text === null) return 0;
  return extractUnits(file, text).filter((unit) => isDutch(unit.text, keywords)).length;
}

/** @param {string} root @param {string} ref */
function trackedFiles(root, ref) {
  return git(root, ['ls-tree', '-r', '--name-only', '-z', ref]).out.split('\u0000').filter(Boolean);
}

/**
 * Dutch units per directory over every file tracked at `ref`, minus the exceptions.
 * @param {string} root
 * @param {{ ref?: string, base?: string | null, readBlob?: ReadBlob }} [options]
 * @returns {Record<string, number>}
 */
export function perDirectory(root, options = {}) {
  const ref = options.ref ?? 'HEAD';
  const base = options.base === undefined ? vergelijkingsbasis(root).basis : options.base;
  const readBlob = options.readBlob ?? gitReader(root);
  const keywords = readParserKeywords(root);
  const baseFiles = new Set(base === null ? [] : trackedFiles(root, base));
  /** @type {Record<string, number>} */
  const counts = {};
  for (const file of trackedFiles(root, ref)) {
    if (excepted(file, (f) => baseFiles.has(f))) continue;
    const n = countFile({ ref, file, keywords, readBlob });
    if (n > 0) counts[directoryOf(file)] = (counts[directoryOf(file)] ?? 0) + n;
  }
  return counts;
}

/** @param {string} root @param {string} base @returns {{ status: string, from: string, to: string }[]} */
function changedPaths(root, base) {
  return git(root, ['diff', '-M', '--name-status', `${base}...HEAD`])
    .out.split('\n')
    .filter(Boolean)
    .map((line) => {
      const [status = '', from = '', to = from] = line.split('\t');
      return { status: status.charAt(0), from, to };
    });
}

/**
 * The shadow runner: one hit per directory whose Dutch count rose in the changed files.
 * @param {string} root
 * @param {{ readBlob?: ReadBlob }} [options]
 * @returns {Promise<{ treffers: string[] }>}
 */
export function checkLanguage(root, options = {}) {
  if (!inTemplate(root)) return Promise.resolve({ treffers: [] });
  const { basis } = vergelijkingsbasis(root);
  if (basis === null) return Promise.resolve({ treffers: ['check-language: no merge-base'] });
  const readBlob = options.readBlob ?? gitReader(root);
  const keywords = readParserKeywords(root);
  /** @type {Map<string, number>} */
  const delta = new Map();
  for (const { status, from, to } of changedPaths(root, basis)) {
    const hasBase = status !== 'A' && status !== 'C';
    const hasHead = status !== 'D';
    // A file under a presentOnBase entry is excepted when its (new) path exists on the base: modified or deleted.
    if (excepted(to, () => status === 'M' || status === 'D')) continue;
    const head = hasHead ? countFile({ ref: 'HEAD', file: to, keywords, readBlob }) : 0;
    const old = hasBase ? countFile({ ref: basis, file: from, keywords, readBlob }) : 0;
    delta.set(directoryOf(to), (delta.get(directoryOf(to)) ?? 0) + head - old);
  }
  const treffers = [...delta]
    .filter(([, n]) => n > 0)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([dir, n]) => `${dir}: +${String(n)} (Dutch units in changed files)`);
  return Promise.resolve({ treffers });
}

if (import.meta.main) {
  console.error('✗ check-language: run through pnpm ratchet (shadow runner).');
  process.exitCode = 1;
}
