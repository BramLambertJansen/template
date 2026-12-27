// Comment scanners of the invariance CLI and the language check for the file types that are not JS or TS (spec
// english-conversion-comments, part A, Check rules 1, 2 and 7). Each scanner returns the comment ranges of a text by
// character offset; everything outside a range is code. A construct a scanner cannot place (an unterminated quote,
// comment or here-document) ends the scan, so the rest of the file is code and a change there is a token change (fail
// closed). Used by scripts/kit/invariance-files.mjs.
//   sql         `--` and nested `/* */`, not in '…', E'…', "…" or `$tag$…$tag$` (the tokenization of Postgres, as in
//               scripts/kit/check-policies.mjs); directive `-- migrate:up` / `-- migrate:down`
//   shell       `#` at a line start or after whitespace, not in quotes, `${…}`, `$#` or a here-document body; directives
//               `#!` on line 1 and `# shellcheck …`
//   yaml        `#` at a line start or after whitespace, not in a quoted or block scalar; the body of a `run:` block
//               scalar is scanned as shell; directive `# yaml-language-server: …`
//   toml        `#` outside strings
//   dockerfile  a line that starts with `#`; directives `# syntax=` and `# escape=` at the top
//   line        a line that starts with `#` (`.editorconfig` also `;`)
//   css         `/* */`, not in a quoted string or `url(…)`
//   html        `<!-- -->` outside `<script>` and `<style>`; their bodies follow the rules of JS and CSS
import path from 'node:path';
import ts from 'typescript';

/** @typedef {{ start: number, end: number, block: boolean, directive: boolean }} Range */

const LINE_FILES = new Set([
  '.gitignore',
  '.gitattributes',
  '.dockerignore',
  '.prettierignore',
  '.editorconfig',
  '.env.example',
  '.git-blame-ignore-revs',
]);
/** Pattern files where only a `#` in the first column starts a comment. */
const COLUMN0_FILES = new Set(['.gitignore', '.gitattributes', '.dockerignore', '.prettierignore']);

/**
 * The comment syntax of a file by its path, or null for a type without a comment scanner (code files have their own).
 * @param {string} file
 * @returns {'sql' | 'shell' | 'yaml' | 'toml' | 'dockerfile' | 'line' | 'css' | 'html' | null}
 */
export function commentFileType(file) {
  const base = path.posix.basename(file);
  if (LINE_FILES.has(base) || base.endsWith('.conf')) return 'line';
  if (base === 'Dockerfile') return 'dockerfile';
  const ext = path.posix.extname(base);
  if (ext === '.yml' || ext === '.yaml') return 'yaml';
  /** @type {Record<string, 'sql' | 'shell' | 'toml' | 'css' | 'html'>} */
  const byExt = { '.sql': 'sql', '.sh': 'shell', '.toml': 'toml', '.css': 'css', '.html': 'html' };
  return byExt[ext] ?? null;
}

/** The offset of the end of the line at `i` (the `\n` itself, or the end of the text). @param {string} text @param {number} i */
export function lineEnd(text, i) {
  const end = text.indexOf('\n', i);
  return end === -1 ? text.length : end;
}

/** Whether position `i` is at a line start or after whitespace. @param {string} text @param {number} i */
export const wordStart = (text, i) => i === 0 || /\s/.test(text.charAt(i - 1));

/**
 * The offset after a quoted text that opened before `i`, or -1 when it does not close.
 * @param {string} text
 * @param {number} i the first character inside the quote
 * @param {{ close: string, escape: boolean, doubled: boolean }} quote
 */
export function closeQuote(text, i, { close, escape, doubled }) {
  for (let j = i; j < text.length; j += 1) {
    const c = text.charAt(j);
    if (escape && c === '\\') j += 1;
    else if (c === close && doubled && text.charAt(j + 1) === close) j += 1;
    else if (c === close) return j + 1;
  }
  return -1;
}

// --- SQL ----------------------------------------------------------------------------------------------------------------

const IDENT_CHAR = /[\p{L}\p{N}_$]/u;
const DOLLAR_TAG = /^\$(?:[\p{L}_][\p{L}\p{N}_]*)?\$/u;
const MIGRATE = /^--\s*migrate:(?:up|down)\b/;

/** The end of a nested `/* *\/` comment that opens at `i`, or -1. @param {string} text @param {number} i */
export function nestedBlockEnd(text, i) {
  let depth = 0;
  for (let j = i; j < text.length - 1; j += 1) {
    if (text.startsWith('/*', j)) depth += 1;
    else if (text.startsWith('*/', j)) depth -= 1;
    else continue;
    j += 1;
    if (depth === 0) return j + 1;
  }
  return -1;
}

/**
 * The offset after a quoted SQL construct at `i` (text, E-text, name or dollar quote): `i` itself when none opens
 * there, -1 when it does not close.
 * @param {string} text
 * @param {number} i
 */
export function sqlQuoteEnd(text, i) {
  const c = text.charAt(i);
  const free = i === 0 || !IDENT_CHAR.test(text.charAt(i - 1));
  if (c === "'") return closeQuote(text, i + 1, { close: "'", escape: false, doubled: true });
  if (c === '"') return closeQuote(text, i + 1, { close: '"', escape: false, doubled: true });
  if ((c === 'E' || c === 'e') && text.charAt(i + 1) === "'" && free)
    return closeQuote(text, i + 2, { close: "'", escape: true, doubled: true });
  const tag = c === '$' && free ? DOLLAR_TAG.exec(text.slice(i)) : null;
  if (tag === null) return i;
  const end = text.indexOf(tag[0], i + tag[0].length);
  return end === -1 ? -1 : end + tag[0].length;
}

/** @param {string} text @returns {Range[]} */
function sqlRanges(text) {
  /** @type {Range[]} */
  const ranges = [];
  let i = 0;
  while (i < text.length) {
    if (text.startsWith('--', i)) {
      const end = lineEnd(text, i);
      ranges.push({ start: i, end, block: false, directive: MIGRATE.test(text.slice(i, end)) });
      i = end;
    } else if (text.startsWith('/*', i)) {
      const end = nestedBlockEnd(text, i);
      if (end === -1) return ranges;
      ranges.push({ start: i, end, block: true, directive: false });
      i = end;
    } else {
      const end = sqlQuoteEnd(text, i);
      if (end === -1) return ranges;
      i = end === i ? i + 1 : end;
    }
  }
  return ranges;
}

// --- shell --------------------------------------------------------------------------------------------------------------

// A here-document opener: `<<WORD`, `<<-WORD`, `<<\WORD`, `<<'any text'` or `<<"any text"`. Any other `<<` (not `<<<`)
// ends the scan, so a body can never pass as comments (fail closed).
const HEREDOC = /^<<(-?)[ \t]*(?:\\?([\w-]+)|'([^'\n]*)'|"([^"\n]*)")/;

/**
 * The offset after the here-document bodies that start on the line after `i` (the `\n` of the line that opened them),
 * or -1 when a delimiter line is missing.
 * @param {string} text
 * @param {number} i
 * @param {{ strip: boolean, word: string }[]} pending
 */
function afterHeredocs(text, i, pending) {
  let at = i + 1;
  for (const { strip, word } of pending) {
    for (;;) {
      if (at >= text.length) return -1;
      const end = lineEnd(text, at);
      const line = text.slice(at, end);
      at = end + 1;
      if ((strip ? line.replace(/^\t+/, '') : line) === word) break;
    }
  }
  return at;
}

/**
 * The offset after a `$(…)` or `${…}` group whose body starts at `start`, with nested quotes, substitutions and
 * brackets; -1 when it does not close. Its content counts as code. A `case` inside `$(…)` ends the scan, because its
 * patterns end in an unbalanced `)` (fail closed).
 * @param {string} text
 * @param {{ start: number, open: string, close: string }} group
 * @returns {number}
 */
export function closeGroup(text, { start, open, close }) {
  let depth = 1;
  for (let j = start; j < text.length; j += 1) {
    const c = text.charAt(j);
    if (open === '(' && /^case\b/.test(text.slice(j, j + 5)) && !/[\w$-]/.test(text.charAt(j - 1))) return -1;
    const skip = c === open || c === close ? j : shellSkip(text, j);
    if (skip === -1) return -1;
    if (skip !== j) j = skip - 1;
    else if (c === open) depth += 1;
    else if (c === close) depth -= 1;
    if (depth === 0) return j + 1;
  }
  return -1;
}

/**
 * The offset after a double-quoted shell string whose body starts at `i`: `\` escapes, and a `$(…)` or `` `…` `` inside
 * it is skipped whole, so its own quotes do not close the string; -1 when it does not close.
 * @param {string} text
 * @param {number} i
 * @returns {number}
 */
export function closeDouble(text, i) {
  for (let j = i; j < text.length; j += 1) {
    const c = text.charAt(j);
    let next = j;
    if (c === '\\') next = j + 1;
    else if (c === '$' && text.charAt(j + 1) === '(')
      next = closeGroup(text, { start: j + 2, open: '(', close: ')' }) - 1;
    else if (c === '$' && text.charAt(j + 1) === '{')
      next = closeGroup(text, { start: j + 2, open: '{', close: '}' }) - 1;
    else if (c === '`') next = text.indexOf('`', j + 1);
    else if (c === '"') return j + 1;
    if (next < 0) return -1;
    j = next;
  }
  return -1;
}

/**
 * The offset after a shell construct at `i` whose content is no comment: an escape, a quote, `$'…'`, `$#` or `${…}`;
 * `i` when none starts there, -1 when it does not close.
 * @param {string} text
 * @param {number} i
 * @returns {number}
 */
function shellSkip(text, i) {
  const c = text.charAt(i);
  const next = text.charAt(i + 1);
  if (c === '\\') return i + 2;
  if (c === "'") return closeQuote(text, i + 1, { close: "'", escape: false, doubled: false });
  if (c === '"') return closeDouble(text, i + 1);
  if (c !== '$') return i;
  if (next === "'") return closeQuote(text, i + 2, { close: "'", escape: true, doubled: false });
  if (next === '#') return i + 2;
  if (next === '{') return closeGroup(text, { start: i + 2, open: '{', close: '}' });
  return i;
}

/**
 * The here-document opener at `i`: its delimiter and length, null when no `<<` (or a `<<<`) starts there, `stop` for a
 * `<<` of a form the scanner does not know.
 * @param {string} text
 * @param {number} i
 * @returns {{ pending: { strip: boolean, word: string }, length: number } | 'stop' | null}
 */
export function heredocAt(text, i) {
  if (!text.startsWith('<<', i) || text.charAt(i + 2) === '<' || text.charAt(i - 1) === '<') return null;
  const match = HEREDOC.exec(text.slice(i));
  if (match === null) return 'stop';
  return {
    pending: { strip: match[1] === '-', word: match[2] ?? match[3] ?? match[4] ?? '' },
    length: match[0].length,
  };
}

/** The shell comment at `i`. @param {string} text @param {number} i @param {boolean} shebang @returns {Range} */
function shellComment(text, i, shebang) {
  const end = lineEnd(text, i);
  const body = text.slice(i, end);
  const directive = (shebang && i === 0 && body.startsWith('#!')) || /^#\s*shellcheck\s/.test(body);
  return { start: i, end, block: false, directive };
}

/**
 * Shell comment ranges of `text`.
 * @param {string} text
 * @param {{ shebang: boolean }} options `shebang`: line 1 may hold `#!` (a file, not a `run:` body)
 * @returns {Range[]}
 */
function shellRanges(text, { shebang }) {
  /** @type {Range[]} */
  const ranges = [];
  /** @type {{ strip: boolean, word: string }[]} */
  const pending = [];
  let i = 0;
  while (i < text.length) {
    const c = text.charAt(i);
    const heredoc = heredocAt(text, i);
    if (heredoc === 'stop') return ranges;
    if (c === '#' && wordStart(text, i)) {
      ranges.push(shellComment(text, i, shebang));
      i = ranges.at(-1)?.end ?? text.length;
    } else if (heredoc !== null) {
      pending.push(heredoc.pending);
      i += heredoc.length;
    } else if (c === '\n' && pending.length > 0) {
      i = afterHeredocs(text, i, pending.splice(0));
      if (i === -1) return ranges;
    } else {
      const end = shellSkip(text, i);
      if (end === -1) return ranges;
      i = end === i ? i + 1 : end;
    }
  }
  return ranges;
}

// --- YAML ---------------------------------------------------------------------------------------------------------------

/** @typedef {{ quote: string, block: { owner: number, run: boolean, start: number } | null }} YamlState */

const BLOCK_SCALAR = /(?:^|[\s:-])[|>][-+0-9]*$/;

/** The indentation of a line. @param {string} line */
export const indentOf = (line) => line.length - line.trimStart().length;

/**
 * The column a block scalar's body must exceed: the key's column, or the column of the last `-` for `- |`.
 * @param {string} line
 */
export function ownerColumn(line) {
  let col = indentOf(line);
  let dash = col;
  while (line.startsWith('-', col) && /\s/.test(line.charAt(col + 1))) {
    dash = col;
    col += 1;
    while (line.charAt(col) === ' ') col += 1;
  }
  return /^[|>]/.test(line.slice(col)) ? dash : col;
}

/**
 * Whether a quote after `before` (the line up to it) opens a quoted scalar: at the start of a value, also after a tag
 * (`!!str`) or an anchor (`&x`), never inside a plain scalar (`rock 'n roll`).
 * @param {string} before
 */
function opensScalar(before) {
  const rest = before.replace(/(?:(?:^|\s)[!&]\S*)+\s*$/, '').trimEnd();
  return rest === '' || /[:\-[{,?]$/.test(rest);
}

/**
 * Scans one YAML line outside a block scalar: pushes its comment, keeps the quote state across lines, and returns the
 * code part of the line (before the comment).
 * @param {{ text: string, start: number, end: number }} line
 * @param {YamlState} state
 * @param {Range[]} ranges
 */
function yamlLine({ text, start, end }, state, ranges) {
  for (let i = start; i < end; i += 1) {
    const c = text.charAt(i);
    if (state.quote !== '') {
      if (state.quote === '"' && c === '\\') i += 1;
      else if (c === state.quote && state.quote === "'" && text.charAt(i + 1) === "'") i += 1;
      else if (c === state.quote) state.quote = '';
    } else if (c === '#' && wordStart(text, i)) {
      ranges.push({ start: i, end, block: false, directive: /^#\s*yaml-language-server:/.test(text.slice(i, end)) });
      return text.slice(start, i);
    } else if ((c === "'" || c === '"') && opensScalar(text.slice(start, i))) state.quote = c;
  }
  return text.slice(start, end);
}

/**
 * Ends a block scalar at `end`: a `run:` body is scanned as shell.
 * @param {string} text @param {YamlState} state @param {{ end: number, ranges: Range[] }} out
 */
function closeBlock(text, state, { end, ranges }) {
  const block = state.block;
  state.block = null;
  if (block === null || !block.run) return;
  for (const range of shellRanges(text.slice(block.start, end), { shebang: false }))
    ranges.push({ ...range, start: range.start + block.start, end: range.end + block.start });
}

/** @param {string} text @returns {Range[]} */
function yamlRanges(text) {
  /** @type {Range[]} */
  const ranges = [];
  /** @type {YamlState} */
  const state = { quote: '', block: null };
  let start = 0;
  while (start <= text.length) {
    const end = lineEnd(text, start);
    const line = text.slice(start, end);
    if (state.block !== null && (line.trim() === '' || indentOf(line) > state.block.owner)) {
      start = end + 1;
      continue;
    }
    closeBlock(text, state, { end: start, ranges });
    const code = yamlLine({ text, start, end }, state, ranges).trimEnd();
    if (state.quote === '' && BLOCK_SCALAR.test(code))
      state.block = {
        owner: ownerColumn(line),
        run: /^(?:-\s+)*run:\s*(?:&[\w-]+\s+)?[|>]/.test(line.trimStart()),
        start: end + 1,
      };
    start = end + 1;
  }
  closeBlock(text, state, { end: text.length, ranges });
  return ranges;
}

// --- TOML, Dockerfile, line files ---------------------------------------------------------------------------------------

/** The offset after a multi-line basic string whose body starts at `i`: `\\` escapes the next character. @param {string} text @param {number} i */
function closeTripleBasic(text, i) {
  for (let j = i; j < text.length; j += 1) {
    if (text.charAt(j) === '\\') j += 1;
    else if (text.startsWith('"""', j)) return j + 3;
  }
  return -1;
}

/** The offset after a TOML string at `i`, `i` when none opens there, -1 when it does not close. @param {string} text @param {number} i */
export function tomlStringEnd(text, i) {
  if (text.startsWith('"""', i)) return closeTripleBasic(text, i + 3);
  if (text.startsWith("'''", i)) {
    const end = text.indexOf("'''", i + 3);
    return end === -1 ? -1 : end + 3;
  }
  const c = text.charAt(i);
  if (c !== '"' && c !== "'") return i;
  const end = closeQuote(text, i + 1, { close: c, escape: c === '"', doubled: false });
  return end === -1 || text.slice(i, end).includes('\n') ? -1 : end;
}

/** @param {string} text @returns {Range[]} */
function tomlRanges(text) {
  /** @type {Range[]} */
  const ranges = [];
  let i = 0;
  while (i < text.length) {
    if (text.charAt(i) === '#') {
      const end = lineEnd(text, i);
      ranges.push({ start: i, end, block: false, directive: false });
      i = end;
      continue;
    }
    const end = tomlStringEnd(text, i);
    if (end === -1) return ranges;
    i = end === i ? i + 1 : end;
  }
  return ranges;
}

/**
 * Whole-line comments: a line whose first non-blank character is one of `marks`; with `column0` only a mark in the
 * first column (git and docker read an indented `#` as a pattern). In a Dockerfile the `# syntax=`, `# escape=` and
 * `# check=` lines before any other line are directives, and a here-document (`<<`) ends the scan (fail closed).
 * @param {string} text
 * @param {{ marks: string, dockerfile: boolean, column0: boolean }} options
 * @returns {Range[]}
 */
function lineRanges(text, { marks, dockerfile, column0 }) {
  /** @type {Range[]} */
  const ranges = [];
  let top = dockerfile;
  let start = 0;
  while (start < text.length) {
    const end = lineEnd(text, start);
    const line = text.slice(start, end);
    const first = start + (column0 ? 0 : indentOf(line));
    const comment = first < end && marks.includes(text.charAt(first));
    if (dockerfile && !comment && line.includes('<<')) return ranges;
    const directive = top && comment && /^#\s*(?:syntax|escape|check)\s*=/i.test(line.trim());
    top = directive;
    if (comment) ranges.push({ start: first, end, block: false, directive });
    start = end + 1;
  }
  return ranges;
}

// --- CSS and HTML -------------------------------------------------------------------------------------------------------

/** The offset after a CSS string or unquoted `url(…)` at `i`, `i` when none, -1 when open. @param {string} text @param {number} i */
function cssSkip(text, i) {
  const c = text.charAt(i);
  if (c === '"' || c === "'") return closeQuote(text, i + 1, { close: c, escape: true, doubled: false });
  if (/^url\(\s*[^\s"')]/i.test(text.slice(i, i + 6)) && !/[\w-]/.test(text.charAt(i - 1))) {
    const end = text.indexOf(')', i);
    return end === -1 ? -1 : end + 1;
  }
  return i;
}

/** @param {string} text @returns {Range[]} */
function cssRanges(text) {
  /** @type {Range[]} */
  const ranges = [];
  let i = 0;
  while (i < text.length) {
    if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2);
      if (end === -1) return ranges;
      ranges.push({ start: i, end: end + 2, block: true, directive: false });
      i = end + 2;
      continue;
    }
    const end = cssSkip(text, i);
    if (end === -1) return ranges;
    i = end === i ? i + 1 : end;
  }
  return ranges;
}

/**
 * JS comment ranges from the TypeScript parse tree, so `//` in a string, template or regex is no comment.
 * @param {string} text
 * @returns {Range[]}
 */
function jsRanges(text) {
  const source = ts.createSourceFile('inline.js', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  /** @type {Map<number, Range>} */
  const found = new Map();
  /** @param {ts.Node} node */
  const visit = (node) => {
    for (const r of [
      ...(ts.getLeadingCommentRanges(text, node.pos) ?? []),
      ...(ts.getTrailingCommentRanges(text, node.pos) ?? []),
    ])
      found.set(r.pos, { start: r.pos, end: r.end, block: text.startsWith('/*', r.pos), directive: false });
    node.getChildren(source).forEach(visit);
  };
  visit(source);
  return [...found.values()].sort((a, b) => a.start - b.start);
}

/**
 * The ranges of an embedded `<script>` or `<style>` body at `open`, and the offset of its closing tag, or null when
 * the tag does not close.
 * @param {string} text
 * @param {{ open: number, tag: string }} element
 * @returns {{ ranges: Range[], next: number } | null}
 */
function embedded(text, { open, tag }) {
  // The body starts after the quote-aware end of the opening tag: a `>` in an attribute value does not end it.
  const bodyStart = tagEnd(text, open + 1);
  if (bodyStart === -1) return null;
  const close = text.toLowerCase().indexOf(`</${tag}`, bodyStart);
  if (close === -1) return null;
  const body = text.slice(bodyStart, close);
  /** @type {Record<string, (body: string) => Range[]>} */
  const scanners = { script: jsRanges, style: cssRanges };
  // A `<textarea>` or `<title>` body is text (RCDATA): it holds no comment.
  const ranges = (scanners[tag]?.(body) ?? []).map((r) => ({
    ...r,
    start: r.start + bodyStart,
    end: r.end + bodyStart,
  }));
  return { ranges, next: close + tag.length + 2 };
}

/** The offset after the `>` of a tag whose name starts at `i`, skipping quoted attribute values; -1 when open. @param {string} text @param {number} i */
function tagEnd(text, i) {
  for (let j = i; j < text.length; j += 1) {
    const c = text.charAt(j);
    if (c === '>') return j + 1;
    if (c !== '"' && c !== "'") continue;
    j = text.indexOf(c, j + 1);
    if (j === -1) return -1;
  }
  return -1;
}

/** @param {string} text @returns {Range[]} */
function htmlRanges(text) {
  /** @type {Range[]} */
  const ranges = [];
  let i = 0;
  while (i < text.length) {
    const element = /^<(script|style|textarea|title)[\s>]/i.exec(text.slice(i, i + 10));
    if (text.startsWith('<!--', i)) {
      const end = text.indexOf('-->', i + 4);
      if (end === -1) return ranges;
      ranges.push({ start: i, end: end + 3, block: true, directive: false });
      i = end + 3;
    } else if (element !== null) {
      const body = embedded(text, { open: i, tag: (element[1] ?? '').toLowerCase() });
      if (body === null) return ranges;
      ranges.push(...body.ranges);
      i = body.next;
    } else if (/^<[A-Za-z/!]/.test(text.slice(i, i + 2))) {
      // A tag with its attributes is markup: a `<!--` in an attribute value is no comment.
      const end = tagEnd(text, i + 1);
      if (end === -1) return ranges;
      i = end;
    } else i += 1;
  }
  return ranges;
}

/**
 * The comment ranges of a file of a scanned type, in order of their start.
 * @param {NonNullable<ReturnType<typeof commentFileType>>} type
 * @param {string} text
 * @param {string} file
 * @returns {Range[]}
 */
export function commentRanges(type, text, file) {
  return rangesOf(type, text, file).sort((a, b) => a.start - b.start);
}

/**
 * @param {NonNullable<ReturnType<typeof commentFileType>>} type
 * @param {string} text
 * @param {string} file
 * @returns {Range[]}
 */
function rangesOf(type, text, file) {
  if (type === 'sql') return sqlRanges(text);
  if (type === 'shell') return shellRanges(text, { shebang: true });
  if (type === 'yaml') return yamlRanges(text);
  if (type === 'toml') return tomlRanges(text);
  if (type === 'css') return cssRanges(text);
  if (type === 'html') return htmlRanges(text);
  const base = path.posix.basename(file);
  const marks = base === '.editorconfig' ? '#;' : '#';
  return lineRanges(text, { marks, dockerfile: type === 'dockerfile', column0: COLUMN0_FILES.has(base) });
}
