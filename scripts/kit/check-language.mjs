// `check-language` (spec english-conversion-tools, deel B; ADR 0116, criterion D1), no longer a runner of `pnpm ratchet`
// (shadow mode is removed; this module goes with the English-conversion tooling). It
// counts Dutch text units per directory and reports a directory whose count rose against the merge-base. A unit is a
// Markdown paragraph, a comment, a string, a test name or a file name (extractUnits); the language detector judges each
// (scripts/kit/language-detector.mjs). Until phase 9 the count leaves out file names, strings in test files and strings
// of at most two words (AC-39, shadow adjustment 2026-12-16); the extractor still reports them. The runner reads only the files of `git diff -M <base>...HEAD`, so its cost
// follows the size of the change; `pnpm check:language` (check-language-cli.mjs) counts every tracked file. Only in the
// template: an app returns nothing.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import ts from 'typescript';
import { vergelijkingsbasis } from './basis.mjs';
import { commentFileType, fileComments } from './invariance-files.mjs';
import { literalSpans } from './invariance-literals.mjs';
import { commentRanges } from './invariance-scan.mjs';
import { isDutch, readParserKeywords } from './language-detector.mjs';
import { lexSpans } from './lexer.mjs';
import { markdownUnits } from './markdown-units.mjs';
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
    { path: '.kit/language-words.json', presentOnBase: false },
    { path: 'db/migrations/', presentOnBase: true },
    { path: 'docs/template-changelog.d/', presentOnBase: true },
    // The Dutch UI copy (shadow adjustment 2026-12-16); the ui-language spec replaces these by its Dutch set files.
    { path: 'src/web/copy/', presentOnBase: false },
    { path: 'src/core/web/copy/', presentOnBase: false },
  ].map((entry) => Object.freeze(entry)),
);

const CODE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const TEST_CALLS = new Set(['describe', 'it', 'test']);
const TEST_MODIFIERS = new Set(['skip', 'only', 'each']);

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
 * The `string` units of a `#` file (shell, YAML, TOML): one per group of literal spans of
 * scripts/kit/invariance-literals.mjs (a quoted value, the arguments of one `echo` or `printf`, a here-document body,
 * a YAML value), from its first span to its last; blank ones are left out (spec english-conversion-strings, Check rule 6).
 * @param {string} type
 * @param {string} text
 * @returns {Unit[]}
 */
function hashStringUnits(type, text) {
  /** @type {Map<number, { start: number, end: number }>} */
  const groups = new Map();
  for (const span of literalSpans(type, text) ?? []) {
    const group = groups.get(span.group);
    if (group === undefined) groups.set(span.group, { start: span.start, end: span.end });
    else group.end = Math.max(group.end, span.end);
  }
  return [...groups.values()]
    .filter(({ start, end }) => text.slice(start, end).trim() !== '')
    .map(({ start, end }) => ({
      kind: 'string',
      text: text.slice(start, end),
      line: text.slice(0, start).split('\n').length,
    }));
}

const HASH_STRINGS = new Set(['shell', 'yaml', 'toml']);

/**
 * A SQL text with every comment blanked (newlines kept, so offsets and line numbers stay): the comments at the top level
 * and those inside dollar-quoted bodies, whose text is SQL too. A quote in a comment (`-- a code owner's review`) then no
 * longer opens a literal (spec english-conversion-strings, Check rule 6).
 * @param {string} text
 */
function sqlWithoutComments(text) {
  /** @param {string} value @param {readonly { start: number, end: number }[]} ranges @param {number} offset */
  const blank = (value, ranges, offset) => {
    let out = value;
    for (const { start, end } of ranges)
      out =
        out.slice(0, start + offset) +
        out.slice(start + offset, end + offset).replace(/[^\n]/g, ' ') +
        out.slice(end + offset);
    return out;
  };
  const top = blank(text, commentRanges('sql', text, 'file.sql'), 0);
  let result = top;
  for (const match of top.matchAll(/(\$(?:[A-Za-z_]\w*)?\$)([\s\S]*?)\1/g)) {
    const [, tag = '', body = ''] = match;
    result = blank(result, commentRanges('sql', body, 'body.sql'), match.index + tag.length);
  }
  return result;
}

/**
 * The text units of one file: by type, plus one `path` unit for the file name. A `.sql`, `#`, `.css` or `.html` file
 * yields one `comment` unit per comment block of scripts/kit/invariance-files.mjs (spec english-conversion-comments,
 * Check rules 6 and 7); a `.sql` file also its string literals, a shell, YAML or TOML file its literal values. A
 * `.tmpl` file is read as the type its name carries before `.tmpl` (spec english-conversion-strings, Check rule 6).
 * @param {string} file
 * @param {string} text
 * @returns {Unit[]}
 */
export function extractUnits(file, text) {
  if (file.endsWith('.tmpl'))
    return [
      ...extractUnits(file.slice(0, -'.tmpl'.length), text).filter((unit) => unit.kind !== 'path'),
      pathUnit(file),
    ];
  /** @type {Unit[]} */
  let units = [];
  if (file.endsWith('.md')) units = markdownUnits(text);
  else if (CODE.test(file)) units = codeUnits(file, text);
  else if (file.endsWith('.json')) units = literalUnits(text, /"(?:[^"\\\n]|\\.)*"/g, jsonString);
  else if (file.endsWith('.sql'))
    units = literalUnits(sqlWithoutComments(text), /'(?:[^']|'')*'/g, (raw) => raw.slice(1, -1).replace(/''/g, "'"));
  const type = commentFileType(file);
  if (type !== null && HASH_STRINGS.has(type)) units = hashStringUnits(type, text);
  const comments = CODE.test(file) ? null : fileComments(file, text);
  /** @type {Unit['kind']} */
  const kind = 'comment';
  if (comments !== null) units.push(...comments.map(({ text: body, line }) => ({ kind, text: body, line })));
  return [...units, pathUnit(file)];
}

/** Whether `file` has content the extractor reads. @param {string} file */
const readable = (file) => /\.(?:md|json|sql|tmpl)$/.test(file) || CODE.test(file) || commentFileType(file) !== null;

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

const TEST_FILE = /\.(?:test|spec)\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const MAX_SHORT_WORDS = 2;

/**
 * Whether a unit counts (english-conversion-tools/AC-39, shadow adjustment 2026-12-16): no file name, no string in a
 * test file (fixtures and expected output) and no string of at most two words (`open` reads as Dutch). The extractor
 * still reports these units (AC-6); only the count leaves them out.
 * @param {string} file @param {Unit} unit
 */
function counted(file, unit) {
  if (unit.kind === 'path') return false;
  if (unit.kind !== 'string') return true;
  // A `.tmpl` file is read as the type its name carries before `.tmpl`, as in extractUnits.
  const name = file.endsWith('.tmpl') ? file.slice(0, -'.tmpl'.length) : file;
  return !TEST_FILE.test(name) && unit.text.trim().split(/\s+/).length > MAX_SHORT_WORDS;
}

/**
 * The number of Dutch units of one file that count, or 0 when it is missing.
 * @param {{ ref: string, file: string, keywords: readonly string[], readBlob: ReadBlob }} source
 */
function countFile({ ref, file, keywords, readBlob }) {
  const text = readable(file) ? readBlob(ref, file) : '';
  if (text === null) return 0;
  return extractUnits(file, text).filter((unit) => counted(file, unit) && isDutch(unit.text, keywords)).length;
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

/**
 * The changed paths of `<base>...HEAD`, NUL-separated so a non-ASCII name is not quoted; null when git fails.
 * @param {string} root @param {string} base
 * @returns {{ status: string, from: string, to: string }[] | null}
 */
function changedPaths(root, base) {
  const diff = git(root, ['diff', '-M', '-z', '--name-status', `${base}...HEAD`]);
  if (!diff.ok) return null;
  const fields = diff.out.split('\u0000');
  /** @type {{ status: string, from: string, to: string }[]} */
  const changes = [];
  for (let i = 0; i < fields.length - 1;) {
    const status = (fields[i] ?? '').charAt(0);
    const from = fields[i + 1] ?? '';
    const pair = status === 'R' || status === 'C';
    changes.push({ status, from, to: pair ? (fields[i + 2] ?? '') : from });
    i += pair ? 3 : 2;
  }
  return changes;
}

/**
 * The change in Dutch units of one changed path: 0 when its new path is excepted. The old side counts 0 when its old
 * path is excepted, as in the full count (`perDirectory`); a path under a `presentOnBase` entry is excepted when it
 * exists on the base (every status but added and copied).
 * @param {{ status: string, from: string, to: string }} change
 * @param {{ basis: string, keywords: readonly string[], readBlob: ReadBlob }} context
 */
function changeDelta({ status, from, to }, { basis, keywords, readBlob }) {
  const hasBase = status !== 'A' && status !== 'C';
  if (excepted(to, () => hasBase && from === to)) return 0;
  const head = status === 'D' ? 0 : countFile({ ref: 'HEAD', file: to, keywords, readBlob });
  const old = hasBase && !excepted(from, () => true) ? countFile({ ref: basis, file: from, keywords, readBlob }) : 0;
  return head - old;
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
  const changes = changedPaths(root, basis);
  if (changes === null) return Promise.resolve({ treffers: ['check-language: git diff failed'] });
  const context = { basis, keywords: readParserKeywords(root), readBlob: options.readBlob ?? gitReader(root) };
  /** @type {Map<string, number>} */
  const delta = new Map();
  for (const change of changes)
    delta.set(directoryOf(change.to), (delta.get(directoryOf(change.to)) ?? 0) + changeDelta(change, context));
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
