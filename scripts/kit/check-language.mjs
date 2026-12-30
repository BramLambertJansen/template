// The logic of `pnpm check:language` (specs english-part-tests-retired and english-conversion-contract, ADR 0132): the
// fast gate that stops new Dutch.
// Per changed file it compares the counted Dutch texts of the merge-base and of HEAD, and apart from those the Dutch
// names the file chooses (check-language-names.mjs). A text or name that the file had less often on the merge-base is a
// finding, unless it moved from another changed file. A text unit is
// a Markdown paragraph, a comment, a string, a test name or a file name (extractUnits); the language detector judges
// each (scripts/kit/language-detector.mjs). Not counted: file names, strings in test files and strings of at most two
// words (AC-22). It reads only the blobs of `git diff -M <base>...HEAD`, so its cost follows
// the size of the change. Only in the template: an app has nothing to check. `dutchInTree` is the list
// behind `--all`.
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import ts from 'typescript';
import { noBaseText, comparisonBase } from './base.mjs';
import { dutchNames } from './check-language-names.mjs';
import { dutchPaths } from './check-language-paths.mjs';
import { commentFileType, commentRanges } from './comment-ranges.mjs';
import { fileComments } from './file-comments.mjs';
import { isDutch } from './language-detector.mjs';
import { lexSpans } from './lexer.mjs';
import { literalSpans } from './literal-spans.mjs';
import { markdownUnits } from './markdown-units.mjs';
import { inTemplate } from './template-release.mjs';

/** @typedef {{ kind: 'prose' | 'comment' | 'string' | 'testName' | 'path', text: string, line: number }} Unit */
/** @typedef {{ path: string, presentOnBase: boolean }} Exception */

/**
 * The closed exception list (spec english-conversion-contract, rule 3). A path ending in `/` is a directory prefix.
 * `presentOnBase`: only the files that already exist on the merge-base are excepted.
 * @type {readonly Exception[]}
 */
export const EXCEPTIONS = Object.freeze(
  [
    { path: 'docs/reviews/', presentOnBase: false },
    { path: 'docs/glossary.md', presentOnBase: false },
    // The samples of the detector, and logs and files frozen as they were.
    { path: 'test/scripts/fixtures/language/', presentOnBase: false },
    { path: 'test/scripts/fixtures/ci-cause/', presentOnBase: false },
    { path: 'test/rails/fixtures/path-table/', presentOnBase: false },
    { path: '.kit/language-words.json', presentOnBase: false },
    { path: 'db/migrations/', presentOnBase: true },
    { path: 'docs/template-changelog.d/', presentOnBase: true },
    // The names and messages in the database (spec english-conversion-database), with the frozen copy of a test.
    { path: 'db/schema.snapshot.sql', presentOnBase: false },
    { path: 'test/rails/fixtures/kit-names/schema-61bd5668f.sql', presentOnBase: false },
    // The Dutch set files of the UI languages (spec ui-language, AC-11).
    { path: 'src/core/api/mail/texts.nl.ts', presentOnBase: false },
    { path: 'src/core/shared/account/mail-texts.nl.ts', presentOnBase: false },
    { path: 'src/core/shared/account/validation-texts.nl.ts', presentOnBase: false },
    { path: 'src/core/web/copy/account.nl.ts', presentOnBase: false },
    { path: 'src/core/web/copy/errors.nl.ts', presentOnBase: false },
    { path: 'src/core/web/copy/ui.nl.ts', presentOnBase: false },
    { path: 'src/web/copy/errors.nl.ts', presentOnBase: false },
    { path: 'src/web/copy/ui.nl.ts', presentOnBase: false },
    { path: 'src/web/dev/texts.nl.ts', presentOnBase: false },
    { path: 'scripts/kit/templates/copy.nl.ts.tmpl', presentOnBase: false },
  ].map((entry) => Object.freeze(entry)),
);

/** One row per dropped norm: a row of the base stays as it is, a new row and the prose are judged (AC-11). */
const DROPPED_NORMS = 'docs/normen-vervallen.md';
const isRow = (/** @type {string} */ line) => line.startsWith('- ');

const CODE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const TEST_CALLS = new Set(['describe', 'it', 'test']);
const GITLINK = '160000';

/** @param {string} root @param {readonly string[]} args @param {string} [input] */
function git(root, args, input) {
  const r = spawnSync('git', args, { cwd: root, input, maxBuffer: 256 * 1024 * 1024 });
  const out = r.stdout ?? Buffer.alloc(0);
  return { ok: r.status === 0, out, err: r.error?.message ?? (r.stderr ?? '').toString('utf8').trim() };
}

/** The file name as one unit: the basename without extension, `-`, `_` and `.` as spaces. @param {string} file @returns {Unit} */
function pathUnit(file) {
  const base = path.posix.basename(file).replace(/\.[^.]*$/, '');
  return { kind: 'path', text: base.replace(/[-_.]/g, ' '), line: 0 };
}

/** Whether a callee is describe/it/test behind any chain of modifiers and calls (`test.skipIf(c)`, `it.each(t)`). @param {ts.Expression} callee */
function isTestCallee(callee) {
  let node = callee;
  for (;;) {
    if (ts.isPropertyAccessExpression(node) || ts.isCallExpression(node)) node = node.expression;
    else if (ts.isTaggedTemplateExpression(node)) node = node.tag;
    else return ts.isIdentifier(node) && TEST_CALLS.has(node.text);
  }
}

/** The literals of a test name: one string, or every literal part of a template. @param {ts.Expression | undefined} first */
function nameLiterals(first) {
  if (first === undefined) return [];
  if (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first)) return [first];
  if (ts.isTemplateExpression(first)) return [first.head, ...first.templateSpans.map((span) => span.literal)];
  return [];
}

/** `line\0text` keys of the string first arguments of test calls. @param {string} file @param {string} text */
function testNameKeys(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  /** @type {Set<string>} */
  const keys = new Set();
  /** @param {ts.Node} node */
  const visit = (node) => {
    if (ts.isCallExpression(node) && isTestCallee(node.expression)) {
      for (const part of nameLiterals(node.arguments[0])) {
        const line = source.getLineAndCharacterOfPosition(part.getStart(source)).line + 1;
        keys.add(`${String(line)}\u0000${ts.isStringLiteral(part) ? part.text : (part.rawText ?? part.text)}`);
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
 * scripts/kit/literal-spans.mjs (a quoted value, the arguments of one `echo` or `printf`, a here-document body,
 * a YAML value), from its first span to its last; blank ones are left out.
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
 * longer opens a literal (spec english-conversion-contract, AC-21).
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

/** The dropped norms: each row a unit of its own, the rest per paragraph. @param {string} text @returns {Unit[]} */
function normUnits(text) {
  const lines = text.split('\n');
  const prose = lines.map((line) => (isRow(line) ? '' : line)).join('\n');
  /** @type {Unit[]} */
  const rows = lines.flatMap((line, at) => (isRow(line) ? [{ kind: 'prose', text: line, line: at + 1 }] : []));
  return [...markdownUnits(prose), ...rows];
}

/**
 * The text units of one file: by type, plus one `path` unit for the file name. A `.sql`, `#`, `.css` or `.html` file
 * yields one `comment` unit per comment block of scripts/kit/file-comments.mjs; a `.sql` file also its string literals, a shell, YAML or TOML file its literal values. A
 * `.tmpl` file is read as the type its name carries before `.tmpl`.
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
  if (file === DROPPED_NORMS) units = normUnits(text);
  else if (file.endsWith('.md')) units = markdownUnits(text);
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
 * Whether a unit counts (AC-22): no file name, no string in a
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

/** The counted Dutch texts of a file. @param {string} file @param {string} text @returns {Text[]} */
const textsIn = (file, text) =>
  extractUnits(file, text)
    .filter((unit) => counted(file, unit) && isDutch(unit.text))
    .map((unit) => ({ line: unit.line, text: unit.text }));

/** The files of a commit, without submodules. @param {string} root @param {string} ref */
function trackedFiles(root, ref) {
  const { ok, out, err } = git(root, ['ls-tree', '-r', '-z', ref]);
  if (!ok) throw new Error(`git ls-tree ${ref} failed: ${err}`);
  return out
    .toString('utf8')
    .split('\u0000')
    .filter((line) => line !== '' && !line.startsWith(`${GITLINK} `))
    .map((line) => ({ file: line.slice(line.indexOf('\t') + 1), sha: line.split(/[ \t]/)[2] ?? '' }));
}

/** The rows of the dropped norms that the base has: they never change, so `--all` leaves them out. @param {string} root @param {string} base */
function rowsOnBase(root, base) {
  const r = git(root, ['show', `${base}:${DROPPED_NORMS}`]);
  return new Set(r.ok ? r.out.toString('utf8').split('\n').filter(isRow) : []);
}

/**
 * Every Dutch text, name and path of the files tracked at HEAD, minus the exceptions.
 * @param {string} root
 * @returns {{ texts: Found[], names: Found[], paths: Found[], files: number }}
 */
export function dutchInTree(root) {
  const { baseRef: base, error } = comparisonBase(root);
  // A first commit has no parent and no error: nothing is on the base.
  if (base === null && error !== null) throw new Error(error);
  const onBase = new Set(base === null ? [] : trackedFiles(root, base).map(({ file }) => file));
  const rows = base === null ? new Set() : rowsOnBase(root, base);
  const files = trackedFiles(root, 'HEAD').filter(({ file }) => !excepted(file, (f) => onBase.has(f)));
  const read = files.filter(({ file }) => readable(file));
  const blobs = readBlobs(root, read);
  /** @type {Found[]} */
  const texts = [];
  /** @type {Found[]} */
  const names = [];
  for (const { file, sha } of read) {
    const text = blobs.get(sha) ?? '';
    const found = textsIn(file, text).filter((unit) => file !== DROPPED_NORMS || !rows.has(unit.text));
    texts.push(...found.map((unit) => ({ file, ...unit })));
    names.push(...dutchNames(file, text).map((name) => ({ file, ...name })));
  }
  const paths = dutchPaths(
    files.map(({ file }) => file),
    [],
  ).flatMap(({ file, fresh }) => fresh.map((part) => ({ file, ...part })));
  return { texts, names, paths, files: files.length };
}

/** @typedef {{ status: string, from: string, to: string, fromMode: string, toMode: string, fromSha: string, toSha: string }} Change */
/** @typedef {{ file: string, sha: string }} Blob */
/** @typedef {Blob | null} Side a side of a change that the check reads */
/** @typedef {{ file: string, old: Side, head: Side }} Pair */
/** @typedef {{ file: string, line: number, text: string }} Found */
/** @typedef {{ line: number, text: string }} Text */
/** @typedef {{ file: string, fresh: Text[], left: Map<string, number>, gone: number }} Delta */
/** @typedef {{ file: string, fresh: Text[], gone: number }} Finding */
/** @typedef {{ findings: Finding[], names: Finding[], paths: Finding[], files: number, app: boolean, error: string | null }} Result `paths`: added files and directories with a Dutch name (check-language-paths.mjs) */

/**
 * The changed paths of `<base>...HEAD` with their blobs, NUL-separated so a non-ASCII name is not quoted.
 * @param {string} root @param {string} base @returns {Change[]}
 */
function changedPaths(root, base) {
  const diff = git(root, ['diff', '--raw', '--no-abbrev', '-M', '-z', `${base}...HEAD`]);
  if (!diff.ok) throw new Error(`git diff failed: ${diff.err}`);
  const fields = diff.out.toString('utf8').split('\u0000');
  /** @type {Change[]} */
  const changes = [];
  for (let i = 0; i < fields.length - 1;) {
    const [fromMode = '', toMode = '', fromSha = '', toSha = '', code = ''] = (fields[i] ?? '').slice(1).split(' ');
    const status = code.charAt(0);
    const from = fields[i + 1] ?? '';
    const pair = status === 'R' || status === 'C';
    const to = pair ? (fields[i + 2] ?? '') : from;
    changes.push({ status, from, to, fromMode, toMode, fromSha, toSha });
    i += pair ? 3 : 2;
  }
  return changes;
}

/** A blob with texts to read; a submodule has none. @param {string} file @param {string} mode @param {string} sha */
const side = (file, mode, sha) => (readable(file) && mode !== GITLINK ? { file, sha } : null);

/**
 * What to read of one change: nothing when its new path is excepted, no old side when its old path is. A path under a
 * `presentOnBase` entry is excepted when it exists on the base.
 * @param {Change} change @returns {Pair}
 */
function pairOf({ status, from, to, fromMode, toMode, fromSha, toSha }) {
  const hasBase = status !== 'A' && status !== 'C';
  if (excepted(to, () => hasBase && from === to)) return { file: to, old: null, head: null };
  const old = hasBase && !excepted(from, () => true) ? side(from, fromMode, fromSha) : null;
  return { file: to, old, head: status === 'D' ? null : side(to, toMode, toSha) };
}

/** The contents of blobs, in one git call. @param {string} root @param {readonly Blob[]} files */
function readBlobs(root, files) {
  const wanted = new Map(files.map(({ sha, file }) => [sha, file]));
  /** @type {Map<string, string>} */
  const blobs = new Map();
  if (wanted.size === 0) return blobs;
  const input = [...wanted.keys()].map((sha) => `${sha}\n`).join('');
  const { ok, out, err } = git(root, ['cat-file', '--batch'], input);
  let at = 0;
  for (const [sha, file] of wanted) {
    const end = out.indexOf('\n', at);
    const [, type, size] = end === -1 ? [] : out.subarray(at, end).toString('utf8').split(' ');
    const next = end + 1 + Number(size);
    if (type !== 'blob' || next > out.length)
      throw new Error(`${file}: git cat-file cannot read object ${sha} ${err}`.trim());
    blobs.set(sha, out.subarray(end + 1, next).toString('utf8'));
    at = next + 1;
  }
  if (!ok) throw new Error(`git cat-file failed: ${err}`);
  return blobs;
}

/**
 * The files with a new text or name, read by `find` from both sides.
 * @param {readonly Pair[]} pairs @param {Map<string, string>} blobs @param {(file: string, text: string) => Text[]} find
 * @returns {Finding[]}
 */
function findingsOf(pairs, blobs, find) {
  const read = (/** @type {Side} */ from) => (from === null ? [] : find(from.file, blobs.get(from.sha) ?? ''));
  const deltas = pairs.map(({ file, old, head }) => deltaOf(file, read(old), read(head)));
  settleMoves(deltas);
  return deltas.filter(({ fresh }) => fresh.length > 0).map(({ file, fresh, gone }) => ({ file, fresh, gone }));
}

/**
 * The new and the departed texts of one file, each as often as it occurs.
 * @param {string} file @param {readonly Text[]} before @param {readonly Text[]} after @returns {Delta}
 */
function deltaOf(file, before, after) {
  /** @type {Map<string, number>} */
  const left = new Map();
  for (const { text } of before) left.set(text, (left.get(text) ?? 0) + 1);
  const fresh = after.filter(({ text }) => {
    const n = left.get(text) ?? 0;
    if (n > 0) left.set(text, n - 1);
    return n === 0;
  });
  return { file, fresh, left, gone: [...left.values()].reduce((sum, n) => sum + n, 0) };
}

/**
 * Lets each new text that left another file use up that departed text: from the file with the most departed texts over
 * new ones, at a tie from the first path.
 * @param {Delta[]} deltas sorted by file
 */
function settleMoves(deltas) {
  const spare = (/** @type {Delta} */ delta) => delta.gone - delta.fresh.length;
  for (const delta of deltas) {
    for (const unit of [...delta.fresh]) {
      const donors = deltas.filter((other) => (other.left.get(unit.text) ?? 0) > 0);
      if (donors.length === 0) continue;
      const donor = donors.reduce((best, other) => (spare(other) > spare(best) ? other : best));
      donor.left.set(unit.text, (donor.left.get(unit.text) ?? 0) - 1);
      donor.gone -= 1;
      delta.fresh.splice(delta.fresh.indexOf(unit), 1);
    }
  }
}

/** The findings in texts and, apart from those, in names. @param {string} root @param {readonly Change[]} changes */
function findingsIn(root, changes) {
  const pairs = changes.map(pairOf).toSorted((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  const blobs = readBlobs(
    root,
    pairs.flatMap(({ old, head }) => [old, head]).filter((from) => from !== null),
  );
  return {
    findings: findingsOf(pairs, blobs, textsIn),
    names: findingsOf(pairs, blobs, dutchNames),
  };
}

/** The merge-base; throws without one. @param {string} root */
function baseOf(root) {
  const { baseRef, error } = comparisonBase(root);
  if (baseRef === null) throw new Error(error ?? noBaseText());
  return baseRef;
}

/** @param {string} root @returns {Result} */
function newDutch(root) {
  /** @type {Result} */
  const none = { findings: [], names: [], paths: [], files: 0, app: false, error: null };
  try {
    if (!inTemplate(root)) return { ...none, app: true };
    const baseRef = baseOf(root);
    const changes = changedPaths(root, baseRef);
    const added = changes.filter(({ status }) => ['A', 'C', 'R'].includes(status)).map(({ to }) => to);
    const paths =
      added.length === 0
        ? []
        : dutchPaths(
            added,
            trackedFiles(root, baseRef).map(({ file }) => file),
          );
    return { ...none, files: changes.length, paths, ...findingsIn(root, changes) };
  } catch (error) {
    return { ...none, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * The check: the files of the branch that gained Dutch texts or names. `error` is set when git or a file cannot be read.
 * @param {string} root @returns {Promise<Result>}
 */
export function checkLanguage(root) {
  return Promise.resolve(newDutch(root));
}

if (import.meta.main) {
  console.error('✗ check-language: run through pnpm check:language.');
  process.exitCode = 1;
}
