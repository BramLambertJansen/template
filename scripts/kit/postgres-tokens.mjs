// A lexer that follows the Postgres lexer (src/backend/parser/scan.l) for everything that can end a token: comments
// (`--` up to the first `\n` or `\r`, scan.l `non_newline`; nested `/* */`), strings (`''` doubling, `E'…'` with
// backslash escapes), quoted names, names with `$` (`t$a$` is one name) and dollar quotes. A string continues after
// its closing quote when whitespace with a newline (`--` comments allowed, no `/* */`) and a quote follow (scan.l
// `quotecontinue`); the continued part keeps the mode, so an E-string goes on with backslash escapes. It does not
// lean on the statement scanner of check-secdef.mjs, which differs from Postgres there (spec migratiepoorten, rule 5,
// issue #1304). Everything else is a single-character token; the end positions are what matters. `b'…'`, `x'…'`,
// `n'…'` and `u&'…'` become a word plus a plain string: same end. `regel` counts `\n` only, as check-migrations does:
// `\r\n` is one line break, a lone `\r` ends a comment but does not advance the reported line.

/** @typedef {'word' | 'qname' | 'string' | 'estring' | 'body' | 'param' | 'number' | 'char' | 'comment'} Soort */
/** @typedef {{ soort: Soort, tekst: string, regel: number }} Token */
/** @typedef {{ tokens: Token[], fout: number | null }} Lexing `fout`: the line where reading failed, or null. */
/** @typedef {{ soort: Soort, eind: number }} Stuk `eind` is exclusive; -1 means unterminated. */

const WIT = /[ \t\n\r\f\v]/;
const NAAM = /[A-Za-z_\u0080-￿][A-Za-z0-9_$\u0080-￿]*/y;
const DOLLAR = /\$(?:[A-Za-z_\u0080-￿][A-Za-z0-9_\u0080-￿]*)?\$/y;
const PARAM = /\$\d+/y;
const GETAL = /[0-9]+(?:\.[0-9]*)?(?:[eE][-+]?[0-9]+)?/y;
const REGELEINDE = /[\n\r]/g;
// Settings that change how Postgres reads a string: a migration that names them is not read (fail-closed).
const INSTELLING = /standard_conforming_strings|backslash_quote/i;

/**
 * The end of a sticky match at `i`, or -1.
 * @param {RegExp} patroon a sticky pattern
 * @param {string} sql
 * @param {number} i
 */
function eindVan(patroon, sql, i) {
  patroon.lastIndex = i;
  return patroon.test(sql) ? patroon.lastIndex : -1;
}

/**
 * The end of a nested block comment that starts at `i` (Postgres counts `/*` inside a comment as a deeper level).
 * @param {string} sql
 * @param {number} i
 */
function blokEinde(sql, i) {
  let diepte = 1;
  let j = i + 2;
  while (j < sql.length) {
    if (sql.startsWith('/*', j)) {
      diepte += 1;
      j += 2;
    } else if (sql.startsWith('*/', j)) {
      diepte -= 1;
      j += 2;
      if (diepte === 0) return j;
    } else j += 1;
  }
  return -1;
}

/**
 * The end of a quoted token whose body starts at `j`: a doubled quote stays inside; in an escape string a backslash
 * also takes the next character.
 * @param {string} sql
 * @param {number} j
 * @param {Soort} soort `string`, `estring` or `qname`
 */
function aanhalingEinde(sql, j, soort) {
  const quote = soort === 'qname' ? '"' : "'";
  let k = j;
  while (k < sql.length) {
    const teken = sql[k];
    if (soort === 'estring' && teken === '\\') k += 2;
    else if (teken !== quote) k += 1;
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
function vervolgStart(sql, k) {
  let j = k;
  let regeleinde = false;
  while (j < sql.length) {
    const teken = sql[j] ?? '';
    if (teken === '\n' || teken === '\r') regeleinde = true;
    if (WIT.test(teken)) j += 1;
    else if (sql.startsWith('--', j)) j = commentaarEinde(sql, j);
    else return regeleinde && teken === "'" ? j + 1 : -1;
  }
  return -1;
}

/**
 * The end of a string or escape string whose body starts at `j`, with every continuation in the same mode.
 * @param {string} sql
 * @param {number} j
 * @param {Soort} soort `string` or `estring`
 */
function tekenreeksEinde(sql, j, soort) {
  let eind = aanhalingEinde(sql, j, soort);
  while (eind !== -1) {
    const vervolg = vervolgStart(sql, eind);
    if (vervolg === -1) return eind;
    eind = aanhalingEinde(sql, vervolg, soort);
  }
  return -1;
}

/**
 * The end of a `--` comment at `i`: the first `\n` or `\r` (scan.l `non_newline` is `[^\n\r]`), else the end of `sql`.
 * @param {string} sql
 * @param {number} i
 */
function commentaarEinde(sql, i) {
  REGELEINDE.lastIndex = i;
  const treffer = REGELEINDE.exec(sql);
  return treffer === null ? sql.length : treffer.index;
}

/**
 * At a `$`: a dollar quote up to the next occurrence of the same delimiter, else a parameter, else one character.
 * @param {string} sql
 * @param {number} i
 * @returns {Stuk}
 */
function dollarStuk(sql, i) {
  const open = eindVan(DOLLAR, sql, i);
  if (open !== -1) {
    const scheiding = sql.slice(i, open);
    const sluit = sql.indexOf(scheiding, open);
    return { soort: 'body', eind: sluit === -1 ? -1 : sluit + scheiding.length };
  }
  const param = eindVan(PARAM, sql, i);
  return param === -1 ? { soort: 'char', eind: i + 1 } : { soort: 'param', eind: param };
}

/**
 * The token that starts at `i` (not at whitespace).
 * @param {string} sql
 * @param {number} i
 * @returns {Stuk}
 */
function stuk(sql, i) {
  const teken = sql[i];
  const volgend = sql[i + 1];
  if (teken === '-' && volgend === '-') return { soort: 'comment', eind: commentaarEinde(sql, i) };
  if (teken === '/' && volgend === '*') return { soort: 'comment', eind: blokEinde(sql, i) };
  if (teken === "'") return { soort: 'string', eind: tekenreeksEinde(sql, i + 1, 'string') };
  if ((teken === 'e' || teken === 'E') && volgend === "'")
    return { soort: 'estring', eind: tekenreeksEinde(sql, i + 2, 'estring') };
  if (teken === '"') return { soort: 'qname', eind: aanhalingEinde(sql, i + 1, 'qname') };
  if (teken === '$') return dollarStuk(sql, i);
  const naam = eindVan(NAAM, sql, i);
  if (naam !== -1) return { soort: 'word', eind: naam };
  const getal = eindVan(GETAL, sql, i);
  if (getal !== -1) return { soort: 'number', eind: getal };
  return { soort: 'char', eind: i + 1 };
}

/**
 * @param {string} tekst
 * @returns {number} the number of line breaks
 */
function regeleinden(tekst) {
  return tekst.split('\n').length - 1;
}

/**
 * Reads `sql` as Postgres does. Fails (with a line) on an unterminated string, escape string, quoted name, comment or
 * dollar quote, and on any mention of `standard_conforming_strings` or `backslash_quote`.
 * @param {string} sql
 * @returns {Lexing}
 */
export function lexPostgres(sql) {
  const instelling = INSTELLING.exec(sql);
  if (instelling !== null) return { tokens: [], fout: 1 + regeleinden(sql.slice(0, instelling.index)) };
  /** @type {Token[]} */
  const tokens = [];
  let regel = 1;
  let i = 0;
  while (i < sql.length) {
    const teken = sql[i] ?? '';
    if (WIT.test(teken)) {
      if (teken === '\n') regel += 1;
      i += 1;
      continue;
    }
    const { soort, eind } = stuk(sql, i);
    if (eind === -1) return { tokens, fout: regel };
    const tekst = sql.slice(i, eind);
    tokens.push({ soort, tekst, regel });
    regel += regeleinden(tekst);
    i = eind;
  }
  return { tokens, fout: null };
}
