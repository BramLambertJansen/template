// A4 of the invariance CLI for the file types that are not JS or TS, and their comment units for the language check
// (spec english-conversion-comments, part A, Check rules 1, 2, 4, 6 and 7). The comment ranges come from
// scripts/kit/invariance-scan.mjs; everything else is code.
//   fileCommentCompare  the code lines without comments equal, every directive comment kept before the same code line,
//                       and the references in the comment text (bucketCompare, B1) equal
//   fileComments        one entry per comment block (a run of line comments on consecutive lines, or one block comment)
//   directiveChanges    the shared difference lines of a directive list, also used by A4 for code
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bucketCompare, bucketDifference } from './invariance-markdown.mjs';
import { commentFileType, commentRanges } from './invariance-scan.mjs';

export { commentFileType };

/** @typedef {import('./invariance-scan.mjs').Range} Range */
/** @typedef {import('./rename-map.mjs').Entry} Entry */
/** @typedef {{ key: string, raw: string }} Directive */

/** The line (1-based) of offset `i`. @param {string} text @param {number} i */
const lineAt = (text, i) => text.slice(0, i).split('\n').length;

/** The text of a comment without its markers. @param {string} raw */
function commentBody(raw) {
  if (raw.startsWith('<!--')) return raw.slice(4, raw.endsWith('-->') ? -3 : undefined);
  if (raw.startsWith('/*')) return raw.slice(2, raw.endsWith('*/') ? -2 : undefined);
  if (raw.startsWith('--') || raw.startsWith('//')) return raw.slice(2);
  return raw.slice(1);
}

/**
 * The code lines (with their 1-based line number) of a text without its comment ranges.
 * @param {string} text
 * @param {readonly Range[]} ranges
 * @returns {{ text: string, line: number }[]}
 */
function codeLines(text, ranges) {
  /** @type {{ text: string, line: number }[]} */
  const lines = [];
  let start = 0;
  let line = 1;
  let index = 0;
  while (start <= text.length) {
    const end = text.indexOf('\n', start) === -1 ? text.length : text.indexOf('\n', start);
    let code = '';
    let touched = false;
    for (let at = start; at < end;) {
      const range = ranges[index];
      if (range !== undefined && range.end <= at) index += 1;
      // A comment between code keeps a token boundary: `foo/* x */bar` is two tokens, not `foobar`.
      else if (range !== undefined && range.start <= at)
        [at, touched, code] = [Math.min(range.end, end), true, range.end < end ? `${code} ` : code];
      else code += text.charAt(at++);
    }
    if (!(touched && code.trim() === '') && !(end === text.length && start === end))
      // Only a line a comment touched loses its line-end whitespace: elsewhere it may be inside a string or body.
      lines.push({ text: touched ? code.trimEnd() : code, line });
    start = end + 1;
    line += 1;
  }
  return lines;
}

/**
 * The directives of a text, each tied to the index of the first code line after it.
 * @param {string} text
 * @param {readonly Range[]} ranges
 * @param {readonly { line: number }[]} lines
 * @returns {Directive[]}
 */
function directivesOf(text, ranges, lines) {
  return ranges
    .filter((range) => range.directive)
    .map((range) => {
      const raw = text.slice(range.start, range.end).trim();
      const line = lineAt(text, range.start);
      const next = lines.findIndex((code) => code.line > line);
      return { key: `${raw} before line ${String(next === -1 ? lines.length : next)}`, raw };
    });
}

/**
 * The difference lines of two directive lists: a removed and an added directive in the same order form a pair,
 * `directive changed: "<old>" -> "<new>"`; the rest is `directive: removed or changed …` or `directive: added …`.
 * @param {readonly Directive[]} before
 * @param {readonly Directive[]} after
 * @returns {string[]}
 */
export function directiveChanges(before, after) {
  const left = [...after];
  /** @type {Directive[]} */
  const removed = [];
  for (const directive of before) {
    const index = left.findIndex((other) => other.key === directive.key);
    if (index === -1) removed.push(directive);
    else left.splice(index, 1);
  }
  const pairs = Math.min(removed.length, left.length);
  return [
    ...removed
      .slice(0, pairs)
      .map((d, i) => `directive changed: ${JSON.stringify(d.raw)} -> ${JSON.stringify(left[i]?.raw ?? '')}`),
    ...removed.slice(pairs).map((d) => `directive: removed or changed ${JSON.stringify(d.key)}`),
    ...left.slice(pairs).map((d) => `directive: added ${JSON.stringify(d.key)}`),
  ];
}

// D10 keeps measurements verbatim even where B1 normalizes decimal separators (lesson #1273).
/** @param {string} text */
function measurements(text) {
  return text.match(/(?<!\d)(?<!\d[.,])\d+(?:[.,]\d+)*[ \t]*(?:%|(?:ms|s|px|rem|em)\b)/g) ?? [];
}

const PART = /\b(?:[Dd]eel|[Pp]art)\s+([A-Z])\b/g;
const SPEC = /\bspec\s+([a-z0-9]+(?:-[a-z0-9]+)*)(,?\s+(?:deel|part)\s+[A-Z]\b)?/g;
/** @type {Set<string> | null} */
let specs = null;

/** The namespaces of the specs of this kit (`docs/template/specs`, `docs/specs`): the one-word ones are real references. */
function specNames() {
  if (specs !== null) return specs;
  const docs = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../docs');
  specs = new Set(
    ['template/specs', 'specs'].flatMap((dir) => {
      try {
        return readdirSync(path.join(docs, dir))
          .filter((name) => name.endsWith('.md') && !name.startsWith('_'))
          .map((name) => name.slice(0, -3));
      } catch {
        return [];
      }
    }),
  );
  return specs;
}

/** `spec <ns>` and `part <x>` items of a text, as sorted keys. A one-word namespace counts with `deel`/`part` after it or as a spec name. @param {string} text */
export function specReferences(text) {
  const named = [...text.matchAll(SPEC)].filter(
    (match) => (match[1] ?? '').includes('-') || match[2] !== undefined || specNames().has(match[1] ?? ''),
  );
  return [
    ...named.map((match) => `spec ${match[1] ?? ''}`),
    ...[...text.matchAll(PART)].map((match) => `part ${match[1] ?? ''}`),
  ].sort();
}

/**
 * The comment references check (Check rule 4): the B1 buckets over all comment text.
 * @param {readonly string[]} before
 * @param {readonly string[]} after
 * @param {readonly Entry[]} prefixes
 */
export function referenceChanges(before, after, prefixes) {
  const oldText = before.join('\n');
  const newText = after.join('\n');
  return [
    ...bucketCompare(oldText, newText, prefixes),
    ...bucketDifference('specs', specReferences(oldText), specReferences(newText)),
    ...bucketDifference('measurements', measurements(oldText), measurements(newText)),
  ].map((line) => `comment references: ${line}`);
}

/** @param {readonly { text: string, line: number }[]} before @param {readonly { text: string, line: number }[]} after */
function lineDifferences(before, after) {
  if (before.length !== after.length) {
    const index = before.findIndex((line, i) => line.text !== after[i]?.text);
    const at = index === -1 ? Math.min(before.length, after.length) : index;
    return [
      `tokens: ${String(before.length)} -> ${String(after.length)} code lines; first change at line ${String(after[at]?.line ?? before[at]?.line ?? 0)}: ${JSON.stringify(before[at]?.text ?? '')} -> ${JSON.stringify(after[at]?.text ?? '')}`,
    ];
  }
  return before.flatMap((line, i) => {
    const next = after[i];
    if (next === undefined || next.text === line.text) return [];
    return [`tokens: line ${String(next.line)}: ${JSON.stringify(line.text)} -> ${JSON.stringify(next.text)}`];
  });
}

/** @param {string} file @param {string} text */
function scan(file, text) {
  const type = commentFileType(file);
  if (type === null) return null;
  const ranges = commentRanges(type, text, file);
  const lines = codeLines(text, ranges);
  return {
    lines,
    directives: directivesOf(text, ranges, lines),
    comments: ranges.filter((r) => !r.directive).map((r) => commentBody(text.slice(r.start, r.end))),
  };
}

/**
 * A4 for a `.sql`, `#`, `.css` or `.html` file: `tokens: …`, `directive changed: …`, `directive: …` and `comment
 * references: …` lines; null for a file type without a scanner.
 * @param {string} oldText
 * @param {string} newText
 * @param {{ file: string, prefixes?: readonly Entry[] }} options
 * @returns {string[] | null}
 */
export function fileCommentCompare(oldText, newText, { file, prefixes = [] }) {
  const before = scan(file, oldText);
  const after = scan(file, newText);
  if (before === null || after === null) return null;
  return [
    ...lineDifferences(before.lines, after.lines),
    ...directiveChanges(before.directives, after.directives),
    ...referenceChanges(before.comments, after.comments, prefixes),
  ];
}

/**
 * The comment blocks of a file of a scanned type: line comments on consecutive lines join into one block, a block
 * comment is one block; directives are left out. Null for a type without a scanner.
 * @param {string} file
 * @param {string} text
 * @returns {{ text: string, line: number }[] | null}
 */
export function fileComments(file, text) {
  const type = commentFileType(file);
  if (type === null) return null;
  /** @type {{ text: string, line: number, last: number, own: boolean }[]} */
  const blocks = [];
  for (const range of commentRanges(type, text, file)) {
    if (range.directive) continue;
    const line = lineAt(text, range.start);
    const body = commentBody(text.slice(range.start, range.end));
    const previous = blocks.at(-1);
    // Only whole-line comments join: a comment after code on its line starts a block of its own.
    const own = !range.block && text.slice(text.lastIndexOf('\n', range.start - 1) + 1, range.start).trim() === '';
    if (previous !== undefined && previous.own && own && previous.last === line - 1) {
      previous.text += `\n${body}`;
      previous.last = line;
    } else blocks.push({ text: body, line, last: lineAt(text, range.end), own });
  }
  return blocks.map(({ text: body, line }) => ({ text: body, line }));
}
