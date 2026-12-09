// A4 of the invariance CLI under the kind `strings` (spec english-conversion-strings, part A, Check rules 1 and 2). A
// `strings` commit may change the text of string literals, template parts, test names and regex bodies of a code file,
// the values of a `.json` file, the quoted literals of a `.sql` file and the quoted values, `echo`/`printf` arguments and
// here-document bodies of a `#` file (scripts/kit/invariance-literals.mjs); everything else stays. Per changed literal:
//   string references       the B1 buckets (AC ids, R-ids, ADR numbers, paths, URLs, code spans, numbers) and the
//                           `spec <namespace>` and `deel`/`part <x>` references (`deel X` read as `part X`)
//   placeholder changed     `${…}`, `%s %d %o %j`, `{name}` and `$1`, equal in order
//   symbol or prefix changed  `✓ ✗ → ⚠` as a multiset, and a leading `rolhek:` or `<package.json script>:` byte-equal
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { commentFileType, fileCommentCompare } from './invariance-files.mjs';
import { literalSpans, sqlWithoutBodyComments } from './invariance-literals.mjs';
import { bucketCompare } from './invariance-markdown.mjs';
import { stringsTokenCompare } from './invariance-tokens.mjs';

/** @typedef {import('./rename-map.mjs').Entry} Entry */
/** @typedef {{ file: string, prefixes?: readonly Entry[], scripts?: readonly string[] }} Options */

const CODE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
// A printf conversion keeps its flags, width and precision (`%-20s`, `%5d`, `%%`): they are behaviour.
const PLACEHOLDER = /\$\{\{[\s\S]*?\}\}|\$\{[^}]*\}|%[-+0#]*\d*(?:\.\d+)?[a-zA-Z%]|\{[A-Za-z_][\w.]*\}|\$\d+/g;
const SYMBOL = /[✓✗→⚠]/g;
const SPEC = /\bspec\s+([a-z0-9]+(?:-[a-z0-9]+)*)(,?\s+(?:deel|part)\s+[A-Z]\b)?/g;
const NUMBER = /\d+(?:[.,]\d+)*/g;
const PART = /\b(?:[Dd]eel|[Pp]art)\s+([A-Z])\b/g;
const MASK = '\u0001';

/** The script names of the package.json in `root`, longest first; [] when there is none. @param {string} root */
export function scriptNames(root) {
  const file = path.join(root, 'package.json');
  if (!existsSync(file)) return [];
  try {
    const scripts = Reflect.get(Object(JSON.parse(readFileSync(file, 'utf8'))), 'scripts');
    return Object.keys(Object(scripts)).sort((a, b) => b.length - a.length);
  } catch {
    return [];
  }
}

/** The leading tool prefix of a text (`rolhek:` or `<script>:` after symbols and spaces), or ''. @param {string} text @param {readonly string[]} scripts */
function leadingPrefix(text, scripts) {
  const rest = text.replace(/^[\s✓✗→⚠]+/, '');
  if (rest.startsWith('rolhek:')) return 'rolhek:';
  return scripts.map((name) => `${name}:`).find((prefix) => rest.startsWith(prefix)) ?? '';
}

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
function specReferences(text) {
  const named = [...text.matchAll(SPEC)].filter(
    (match) => (match[1] ?? '').includes('-') || match[2] !== undefined || specNames().has(match[1] ?? ''),
  );
  return [
    ...named.map((match) => `spec ${match[1] ?? ''}`),
    ...[...text.matchAll(PART)].map((match) => `part ${match[1] ?? ''}`),
  ].sort();
}

/** @param {readonly string[]} a @param {readonly string[]} b */
const sameList = (a, b) => a.length === b.length && a.every((item, i) => item === b[i]);

/**
 * The rule 2 differences of one changed literal.
 * @param {string} old
 * @param {string} now
 * @param {{ prefixes: readonly Entry[], scripts: readonly string[] }} context
 * @returns {string[]}
 */
export function literalChanges(old, now, { prefixes, scripts }) {
  /** @type {string[]} */
  const lines = [];
  const buckets = bucketCompare(old, now, prefixes);
  if (buckets.length > 0) lines.push(`string references: ${buckets[0] ?? ''}`);
  // D11: numbers stay byte-equal with their separators; the B1 buckets above normalise `1,5` and `1.5` to one number.
  const [oldNumbers, newNumbers] = [old.match(NUMBER) ?? [], now.match(NUMBER) ?? []];
  if (!sameList(oldNumbers, newNumbers))
    lines.push(
      `string references: numbers: ${JSON.stringify(oldNumbers.join(' '))} -> ${JSON.stringify(newNumbers.join(' '))}`,
    );
  const [oldSpecs, newSpecs] = [specReferences(old), specReferences(now)];
  if (!sameList(oldSpecs, newSpecs))
    lines.push(
      `string references: spec: ${JSON.stringify(oldSpecs.join(', '))} -> ${JSON.stringify(newSpecs.join(', '))}`,
    );
  const [oldHolders, newHolders] = [old.match(PLACEHOLDER) ?? [], now.match(PLACEHOLDER) ?? []];
  if (!sameList(oldHolders, newHolders))
    lines.push(
      `placeholder changed: ${JSON.stringify(oldHolders.join(' '))} -> ${JSON.stringify(newHolders.join(' '))}`,
    );
  const [oldSymbols, newSymbols] = [
    (old.match(SYMBOL) ?? []).sort().join(''),
    (now.match(SYMBOL) ?? []).sort().join(''),
  ];
  if (oldSymbols !== newSymbols)
    lines.push(`symbol or prefix changed: ${JSON.stringify(oldSymbols)} -> ${JSON.stringify(newSymbols)}`);
  const [oldPrefix, newPrefix] = [leadingPrefix(old, scripts), leadingPrefix(now, scripts)];
  if (oldPrefix !== newPrefix)
    lines.push(`symbol or prefix changed: ${JSON.stringify(oldPrefix)} -> ${JSON.stringify(newPrefix)}`);
  return lines;
}

/**
 * A text with each literal span replaced by one mask character, and the literal texts in order.
 * @param {string} text
 * @param {readonly { start: number, end: number }[]} spans
 */
function masked(text, spans) {
  let out = '';
  let at = 0;
  /** @type {string[]} */
  const literals = [];
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    if (span.start < at) continue;
    out += text.slice(at, span.start) + MASK;
    literals.push(text.slice(span.start, span.end));
    at = span.end;
  }
  return { text: out + text.slice(at), literals };
}

/** `tokens: …` for the first differing line of two masked texts without comments. @param {string} before @param {string} after */
function lineDifference(before, after) {
  const [a, b] = [before.split('\n'), after.split('\n')];
  const index = a.findIndex((line, i) => line !== b[i]);
  const at = index === -1 ? a.length : index;
  if (index === -1 && a.length === b.length) return [];
  return [`tokens: line ${String(at + 1)}: ${JSON.stringify(a[at] ?? '')} -> ${JSON.stringify(b[at] ?? '')}`];
}

/**
 * The strings check of a `.json`, `.sql` or `#` file.
 * @param {string} type
 * @param {[string, string]} texts
 * @param {Required<Options>} options
 * @returns {string[] | null}
 */
function fileStrings(type, [oldText, newText], options) {
  const prepare = (/** @type {string} */ text) => (type === 'sql' ? sqlWithoutBodyComments(text) : text);
  const [oldSource, newSource] = [prepare(oldText), prepare(newText)];
  const before = masked(oldSource, literalSpans(type, oldSource, { mode: 'strings', file: options.file }) ?? []);
  const after = masked(newSource, literalSpans(type, newSource, { mode: 'strings', file: options.file }) ?? []);
  const tokens =
    type === 'json'
      ? lineDifference(before.text, after.text)
      : fileCommentCompare(before.text, after.text, { file: options.file, prefixes: options.prefixes });
  if (tokens === null) return null;
  if (tokens.length > 0) return tokens;
  if (before.literals.length !== after.literals.length)
    return [`tokens: literal count changed: ${String(before.literals.length)} -> ${String(after.literals.length)}`];
  return pairChanges(
    before.literals.map((old, i) => [old, after.literals[i] ?? '']),
    options,
  );
}

/** The rule 2 lines of all changed pairs, without repeats. @param {readonly [string, string][]} pairs @param {Required<Options>} options */
function pairChanges(pairs, { prefixes, scripts }) {
  const lines = pairs.flatMap(([old, now]) => (old === now ? [] : literalChanges(old, now, { prefixes, scripts })));
  return [...new Set(lines)];
}

/**
 * A4 under `strings`: the difference texts (without `A4: `), or null for a file type without a strings check (`.md`,
 * `.tmpl` and any other type: spec english-conversion-strings, D4 names the exception for templates).
 * @param {string} oldText
 * @param {string} newText
 * @param {Options} options
 * @returns {string[] | null}
 */
export function stringsCompare(oldText, newText, options) {
  // Only an R-id prefix in state both or new-only names the same id under its new name (english-conversion-expand/AC-30).
  const prefixes = (options.prefixes ?? []).filter((entry) => entry.kind === 'rid-prefix' && entry.state !== 'planned');
  const full = { scripts: [], ...options, prefixes };
  if (CODE.test(full.file)) {
    const { differences, pairs } = stringsTokenCompare(oldText, newText, { file: full.file, prefixes: full.prefixes });
    return [...differences, ...pairChanges(pairs, full)];
  }
  const type = full.file.endsWith('.json') ? 'json' : commentFileType(full.file);
  if (type === null || literalSpans(type, '') === null) return null;
  return fileStrings(type, [oldText, newText], full);
}
