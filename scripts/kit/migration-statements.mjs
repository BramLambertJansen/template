// Reading a migration for the safety rules (spec migration-safety): the statements of postgres-tokens.mjs and the
// names, words and places in them. No rule is judged here (scripts/kit/migration-safety.mjs).

/** @typedef {import('./postgres-tokens.mjs').Token} Token */
/** @typedef {{ code: Token[], line: number, first: boolean }} Statement `code`: without comments; `first`: first on its line. */
/** @typedef {{ parts: string[], end: number }} Name `parts` as Postgres folds them, `end`: the position after the name. */

// Marks a part written as U&"…": its escapes are not decoded, so which name it is stays unknown.
const UNSURE = '\u0001';

/** @param {string} part @returns {boolean} a part of a name that may be any name */
export const isUnsure = (part) => part.startsWith(UNSURE);

/**
 * @param {Token | undefined} token
 * @returns {string} the word in lower case, or '' for every other token
 */
export function word(token) {
  return token?.soort === 'word' ? token.tekst.toLowerCase() : '';
}

/**
 * @param {Token | undefined} token
 * @param {string} char
 */
export function isChar(token, char) {
  return token?.soort === 'char' && token.tekst === char;
}

/**
 * @param {readonly Token[]} code
 * @param {number} i
 * @param {...string} words
 * @returns {number} the position after `words` when they follow each other at `i`, else `i`
 */
export function skip(code, i, ...words) {
  return words.every((w, k) => word(code[i + k]) === w) ? i + words.length : i;
}

/**
 * @param {readonly Token[]} code
 * @param {number} i
 * @param {ReadonlySet<string>} words
 * @returns {number} the position after every word of `words` that stands at `i`
 */
export function skipAny(code, i, words) {
  let j = i;
  while (words.has(word(code[j]))) j += 1;
  return j;
}

/**
 * One part of a name: a word (Postgres folds ASCII only), a quoted name or `U&"…" [uescape '…']`.
 * @param {readonly Token[]} code
 * @param {number} i
 * @returns {{ part: string, end: number } | undefined}
 */
function identifierAt(code, i) {
  const token = code[i];
  const quoted = code[i + 2];
  if (word(token) === 'u' && isChar(code[i + 1], '&') && quoted?.soort === 'qname')
    return { part: `${UNSURE}${quoted.tekst}`, end: word(code[i + 3]) === 'uescape' ? i + 5 : i + 3 };
  if (token?.soort === 'word') return { part: token.tekst.replace(/[A-Z]+/g, (s) => s.toLowerCase()), end: i + 1 };
  return token?.soort === 'qname' ? { part: token.tekst.slice(1, -1).replaceAll('""', '"'), end: i + 1 } : undefined;
}

/**
 * A name with its schema, if it has one.
 * @param {readonly Token[]} code
 * @param {number} i
 * @returns {Name | undefined}
 */
export function nameAt(code, i) {
  const head = identifierAt(code, i);
  if (head === undefined) return undefined;
  const parts = [head.part];
  let { end } = head;
  while (isChar(code[end], '.')) {
    const next = identifierAt(code, end + 1);
    if (next === undefined) break;
    parts.push(next.part);
    end = next.end;
  }
  return { parts, end };
}

/**
 * A table reference: `[only] name [*]` or `only (name)`.
 * @param {readonly Token[]} code
 * @param {number} i
 * @returns {Name | undefined}
 */
export function tableAt(code, i) {
  const start = skip(code, i, 'only');
  const wrapped = start > i && isChar(code[start], '(');
  const name = nameAt(code, wrapped ? start + 1 : start);
  if (name === undefined || (wrapped && !isChar(code[name.end], ')'))) return undefined;
  const end = wrapped ? name.end + 1 : name.end;
  return { parts: name.parts, end: isChar(code[end], '*') ? end + 1 : end };
}

/**
 * The tables of `a, b, c` from `i`; an entry that is no name is undefined.
 * @param {readonly Token[]} code
 * @param {number} i
 * @returns {{ names: (string[] | undefined)[], end: number }}
 */
export function tableList(code, i) {
  const names = [];
  let j = i;
  for (;;) {
    const table = tableAt(code, j);
    names.push(table?.parts);
    j = table?.end ?? j;
    if (!isChar(code[j], ',')) return { names, end: j };
    j += 1;
  }
}

/**
 * @param {readonly Token[]} code
 * @returns {number[]} per token the number of open parentheses and brackets around it
 */
export function depths(code) {
  let depth = 0;
  return code.map((token) => {
    if (isChar(token, ')') || isChar(token, ']')) depth -= 1;
    const own = depth;
    if (isChar(token, '(') || isChar(token, '[')) depth += 1;
    return own;
  });
}

/**
 * @param {readonly Token[]} code
 * @returns {Token[][]} the parts between the commas that are in no parentheses
 */
export function splitActions(code) {
  const depth = depths(code);
  /** @type {Token[][]} */
  const parts = [[]];
  code.forEach((token, i) => {
    if (depth[i] === 0 && isChar(token, ',')) parts.push([]);
    else parts.at(-1)?.push(token);
  });
  return parts;
}

/** @param {Token} token @returns {number} the line on which the token ends */
export function endLine(token) {
  return token.regel + token.tekst.split('\n').length - 1;
}

/**
 * The statements as Postgres splits them: the code tokens between two `;`.
 * @param {readonly Token[]} tokens
 * @returns {Statement[]}
 */
export function readStatements(tokens) {
  const code = tokens.filter(({ soort }) => soort !== 'comment');
  /** @type {Statement[]} */
  const statements = [];
  /** @type {Token[]} */
  let current = [];
  code.forEach((token, i) => {
    if (isChar(token, ';')) current = [];
    else {
      if (current.length === 0) {
        const before = code[i - 1];
        const first = before === undefined || endLine(before) < token.regel;
        statements.push({ code: current, line: token.regel, first });
      }
      current.push(token);
    }
  });
  return statements;
}

/**
 * The tokens, comments included, of a `begin atomic` body that starts at `begin`: up to its closing `end`, or up to the
 * end of the file when that is missing.
 * @param {readonly Token[]} tokens
 * @param {Token} begin
 * @returns {Token[]}
 */
export function atomicBody(tokens, begin) {
  const from = tokens.indexOf(begin);
  let open = 0;
  for (let i = from; i < tokens.length; i += 1) {
    const w = word(tokens[i]);
    if (w === 'begin' || w === 'case') open += 1;
    else if (w === 'end') open -= 1;
    if (open === 0) return tokens.slice(from, i + 1);
  }
  return tokens.slice(from);
}

/**
 * The whole words in the text of these tokens, also in their comments and strings. The escapes of an escape string do
 * not stick to the next word.
 * @param {readonly Token[]} tokens
 * @returns {Set<string>}
 */
export function wordsIn(tokens) {
  return new Set(
    tokens.flatMap(({ soort, tekst }) =>
      (soort === 'estring' ? tekst.slice(1).replace(/\\./g, ' ') : tekst).toLowerCase().split(/[^\p{L}\p{N}_]+/u),
    ),
  );
}

const MAIN_VERBS = new Set(['select', 'insert', 'update', 'delete', 'merge', 'values', 'table']);

/**
 * The position of the verb that follows the list of the `with` at `i`, or -1.
 * @param {readonly Token[]} code
 * @param {readonly number[]} depth
 * @param {number} i
 */
function afterWith(code, depth, i) {
  let listed = false;
  for (let j = i + 1; j < code.length && (depth[j] ?? 0) >= (depth[i] ?? 0); j += 1) {
    if (depth[j] !== depth[i]) continue;
    if (isChar(code[j], ')') && !isChar(code[j - 1], '(')) listed = true;
    const verb = listed && MAIN_VERBS.has(word(code[j]));
    if (verb && !isChar(code[j - 1], ',') && word(code[j + 1]) !== 'as') return j;
  }
  return -1;
}

/**
 * Is the word at `i` the start of a row change, not a column or clause with that name?
 * @param {readonly Token[]} code
 * @param {number} i
 */
function isRowVerb(code, i) {
  const verb = word(code[i]);
  if (verb === 'delete') return word(code[i + 1]) === 'from';
  if (verb === 'insert' || verb === 'merge') return word(code[i + 1]) === 'into';
  return verb === 'update' && nameAt(code, i + 1) !== undefined;
}

/**
 * The places where a row change runs: the first word of the statement, of a part between parentheses, or after the list
 * of a `with`. So `for update` and `on conflict do update` do not count.
 * @param {readonly Token[]} code
 * @returns {number[]}
 */
export function rowChanges(code) {
  const depth = depths(code);
  const starts = code.flatMap((token, i) => {
    const own = i === 0 || isChar(code[i - 1], '(') ? [i] : [];
    return word(token) === 'with' ? [...own, afterWith(code, depth, i)] : own;
  });
  return [...new Set(starts)].filter((i) => i !== -1 && isRowVerb(code, i));
}

/**
 * @param {readonly Token[]} code
 * @param {number} i the position of a `delete`
 * @returns {boolean} a `where` of this delete itself, not one of a subquery or of the statement around it
 */
export function hasOwnWhere(code, i) {
  const depth = depths(code);
  for (let j = i + 1; j < code.length && (depth[j] ?? 0) >= (depth[i] ?? 0); j += 1)
    if (depth[j] === depth[i] && word(code[j]) === 'where') return true;
  return false;
}

/**
 * @param {readonly Token[]} code
 * @param {number} i the position after the name in `insert into name`
 * @returns {boolean} the rows come from `values` or `default values` and from nothing else
 */
export function insertsValuesOnly(code, i) {
  const depth = depths(code);
  // The closing parenthesis of the one at `open`: the first later token at the same depth.
  const close = (/** @type {number} */ open) => {
    for (let k = open + 1; k < depth.length; k += 1) if (depth[k] === depth[open]) return k;
    return -1;
  };
  let j = word(code[i]) === 'as' ? (nameAt(code, i + 1)?.end ?? i + 2) : i;
  const query = isChar(code[j + 1], '(') || ['select', 'with', 'values', 'table'].includes(word(code[j + 1]));
  if (isChar(code[j], '(') && !query) j = close(j) + 1;
  if (word(code[j]) === 'overriding') j += 3;
  if (skip(code, j, 'default', 'values') > j) return true;
  if (word(code[j]) !== 'values') return false;
  j += 1;
  while (isChar(code[j], '(') && close(j) !== -1) {
    j = close(j) + 1;
    if (!isChar(code[j], ',')) break;
    j += 1;
  }
  return j >= code.length || isChar(code[j], ')') || ['on', 'returning'].includes(word(code[j]));
}
