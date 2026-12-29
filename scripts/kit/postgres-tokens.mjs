// A lexer that follows the Postgres lexer (src/backend/parser/scan.l) for everything that can end a token: comments
// (`--` up to the first `\n` or `\r`, scan.l `non_newline`; nested `/* */`), strings (`''` doubling, `E'…'` with
// backslash escapes), quoted names, names with `$` (`t$a$` is one name) and dollar quotes. A string continues after
// its closing quote when whitespace with a newline (`--` comments allowed, no `/* */`) and a quote follow (scan.l
// `quotecontinue`); the continued part keeps the mode, so an E-string goes on with backslash escapes. It does not
// lean on the statement scanner of check-secdef.mjs, which differs from Postgres there (spec migratiepoorten, rule 5,
// issue #1304). Everything else is a single-character token; the end positions are what matters. `b'…'`, `x'…'`,
// `n'…'` and `u&'…'` become a word plus a plain string: same end. `regel` counts `\n` only, as check-migrations does:
// `\r\n` is one line break, a lone `\r` ends a comment but does not advance the reported line.

/** @typedef {'word' | 'qname' | 'string' | 'estring' | 'body' | 'param' | 'number' | 'char' | 'comment'} Kind */
/** @typedef {{ kind: Kind, text: string, line: number }} Token */
/** @typedef {{ tokens: Token[], error: number | null }} Lexing `fout`: the line where reading failed, or null. */
/** @typedef {{ kind: Kind, end: number }} Piece `eind` is exclusive; -1 means unterminated. */

const WHITE = /[ \t\n\r\f\v]/;
const NAME = /[A-Za-z_\u0080-￿][A-Za-z0-9_$\u0080-￿]*/y;
const DOLLAR = /\$(?:[A-Za-z_\u0080-￿][A-Za-z0-9_\u0080-￿]*)?\$/y;
const PARAM = /\$\d+/y;
const NUMBER = /[0-9]+(?:\.[0-9]*)?(?:[eE][-+]?[0-9]+)?/y;
const LINE_END = /[\n\r]/g;
// Settings that change how Postgres reads a string: a migration that names them is not read (fail-closed).
const SETTING = /standard_conforming_strings|backslash_quote/i;

/**
 * The end of a sticky match at `i`, or -1.
 * @param {RegExp} pattern a sticky pattern
 * @param {string} sql
 * @param {number} i
 */
function endOf(pattern, sql, i) {
  pattern.lastIndex = i;
  return pattern.test(sql) ? pattern.lastIndex : -1;
}

/**
 * The end of a nested block comment that starts at `i` (Postgres counts `/*` inside a comment as a deeper level).
 * @param {string} sql
 * @param {number} i
 */
function blockEnd(sql, i) {
  let depth = 1;
  let j = i + 2;
  while (j < sql.length) {
    if (sql.startsWith('/*', j)) {
      depth += 1;
      j += 2;
    } else if (sql.startsWith('*/', j)) {
      depth -= 1;
      j += 2;
      if (depth === 0) return j;
    } else j += 1;
  }
  return -1;
}

/**
 * The end of a quoted token whose body starts at `j`: a doubled quote stays inside; in an escape string a backslash
 * also takes the next character.
 * @param {string} sql
 * @param {number} j
 * @param {Kind} kind `string`, `estring` or `qname`
 */
function quoteEnd(sql, j, kind) {
  const quote = kind === 'qname' ? '"' : "'";
  let k = j;
  while (k < sql.length) {
    const char = sql[k];
    if (kind === 'estring' && char === '\\') k += 2;
    else if (char !== quote) k += 1;
    else if (sql[k + 1] === quote) k += 2;
    else return k + 1;
  }
  return -1;
}

/**
 * The position after the opening quote of a continuation that starts at `k` (just after a closing quote), or -1:
 * whitespace and `--` comments with at least one `\n` or `\r`, then `'` (scan.l `quotecontinue`).
 * @param {string} sql
 * @param {number} k
 */
function continuationStart(sql, k) {
  let j = k;
  let lineEnd = false;
  while (j < sql.length) {
    const char = sql[j] ?? '';
    if (char === '\n' || char === '\r') lineEnd = true;
    if (WHITE.test(char)) j += 1;
    else if (sql.startsWith('--', j)) j = commentEnd(sql, j);
    else return lineEnd && char === "'" ? j + 1 : -1;
  }
  return -1;
}

/**
 * The end of a string or escape string whose body starts at `j`, with every continuation in the same mode.
 * @param {string} sql
 * @param {number} j
 * @param {Kind} kind `string` or `estring`
 */
function literalEnd(sql, j, kind) {
  let end = quoteEnd(sql, j, kind);
  while (end !== -1) {
    const continuation = continuationStart(sql, end);
    if (continuation === -1) return end;
    end = quoteEnd(sql, continuation, kind);
  }
  return -1;
}

/**
 * The end of a `--` comment at `i`: the first `\n` or `\r` (scan.l `non_newline` is `[^\n\r]`), else the end of `sql`.
 * @param {string} sql
 * @param {number} i
 */
function commentEnd(sql, i) {
  LINE_END.lastIndex = i;
  const hit = LINE_END.exec(sql);
  return hit === null ? sql.length : hit.index;
}

/**
 * At a `$`: a dollar quote up to the next occurrence of the same delimiter, else a parameter, else one character.
 * @param {string} sql
 * @param {number} i
 * @returns {Piece}
 */
function dollarPiece(sql, i) {
  const open = endOf(DOLLAR, sql, i);
  if (open !== -1) {
    const separator = sql.slice(i, open);
    const close = sql.indexOf(separator, open);
    return { kind: 'body', end: close === -1 ? -1 : close + separator.length };
  }
  const param = endOf(PARAM, sql, i);
  return param === -1 ? { kind: 'char', end: i + 1 } : { kind: 'param', end: param };
}

/**
 * The token that starts at `i` (not at whitespace).
 * @param {string} sql
 * @param {number} i
 * @returns {Piece}
 */
function piece(sql, i) {
  const char = sql[i];
  const next = sql[i + 1];
  if (char === '-' && next === '-') return { kind: 'comment', end: commentEnd(sql, i) };
  if (char === '/' && next === '*') return { kind: 'comment', end: blockEnd(sql, i) };
  if (char === "'") return { kind: 'string', end: literalEnd(sql, i + 1, 'string') };
  if ((char === 'e' || char === 'E') && next === "'")
    return { kind: 'estring', end: literalEnd(sql, i + 2, 'estring') };
  if (char === '"') return { kind: 'qname', end: quoteEnd(sql, i + 1, 'qname') };
  if (char === '$') return dollarPiece(sql, i);
  const name = endOf(NAME, sql, i);
  if (name !== -1) return { kind: 'word', end: name };
  const number = endOf(NUMBER, sql, i);
  if (number !== -1) return { kind: 'number', end: number };
  return { kind: 'char', end: i + 1 };
}

/**
 * @param {string} text
 * @returns {number} the number of line breaks
 */
function lineEnds(text) {
  return text.split('\n').length - 1;
}

/**
 * Reads `sql` as Postgres does. Fails (with a line) on an unterminated string, escape string, quoted name, comment or
 * dollar quote, and on any mention of `standard_conforming_strings` or `backslash_quote`.
 * @param {string} sql
 * @returns {Lexing}
 */
export function lexPostgres(sql) {
  const setting = SETTING.exec(sql);
  if (setting !== null) return { tokens: [], error: 1 + lineEnds(sql.slice(0, setting.index)) };
  /** @type {Token[]} */
  const tokens = [];
  let line = 1;
  let i = 0;
  while (i < sql.length) {
    const char = sql[i] ?? '';
    if (WHITE.test(char)) {
      if (char === '\n') line += 1;
      i += 1;
      continue;
    }
    const { kind, end } = piece(sql, i);
    if (end === -1) return { tokens, error: line };
    const text = sql.slice(i, end);
    tokens.push({ kind, text, line });
    line += lineEnds(text);
    i = end;
  }
  return { tokens, error: null };
}
