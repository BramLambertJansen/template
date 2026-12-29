// Conditionally registered tests (spec voorwaardelijke-tests, lesson #410): a pass over the tokens of test-counter.mjs that
// says per token whether a call there runs conditionally (inside `if`/`else`/`switch`/`catch`, after short-circuiting or a
// ternary, or after a `return`/`throw` in the same or an enclosing function), and that counts `test` as a value. Loops
// and `try`/`finally` do not count (OV-2). Lexical, without a dependency (R-CI-07).

/** @typedef {{ kind: 'naam' | 'teken' | 'literal', text: string }} Token */
/** @typedef {{ kind: 'functie' | 'voorwaarde' | 'neutraal', afterReturn: boolean }} Block */

const CONDITION_PARENS = new Set(['if', 'switch', 'catch']);
const LOOP_PARENS = new Set(['for', 'while', 'with']);
const NEUTRAL_WORDS = new Set(['try', 'finally', 'do']);
const TEST_NAMES = new Set(['test', 'it', 'describe', 'suite']);
/** After these words the name is a declaration, import or type, not a value (AC-2). */
const NO_VALUE_AFTER = new Set([
  'const', 'let', 'var', 'function', 'typeof', 'export', 'import', 'as', 'of', 'in', 'type', 'interface', 'class',
]);
const DECLARATION_LIST = new Set(['import', 'export', 'const', 'let', 'var']);

/** @param {Token | undefined} token @param {string} text */
function char(token, text) {
  return token?.kind === 'teken' && token.text === text;
}

/** @param {Token | undefined} token @param {string} text */
function name(token, text) {
  return token?.kind === 'naam' && token.text === text;
}

/** Per `)` the matching `(`. @param {Map<number, number>} paren */
function openers(paren) {
  /** @type {Map<number, number>} */
  const open = new Map();
  for (const [o, s] of paren) open.set(s, o);
  return open;
}

/** The word before the `(` that matches the `)` at `index`. @param {Token[]} tokens @param {number} index @param {Map<number, number>} open */
function parensWord(tokens, index, open) {
  const o = open.get(index);
  const before = o === undefined ? undefined : tokens[o - 1];
  return before?.kind === 'naam' ? before.text : null;
}

/** Kind of the block that opens with the `{` at `index` (AC-1c: every other `{` is a function boundary). @param {Token[]} tokens @param {number} index @param {Map<number, number>} open @returns {Block['kind']} */
function blockKind(tokens, index, open) {
  const previous = tokens[index - 1];
  if (name(previous, 'else') || name(previous, 'catch')) return 'voorwaarde';
  if (previous?.kind === 'naam' && NEUTRAL_WORDS.has(previous.text)) return 'neutraal';
  if (!char(previous, ')')) return 'functie';
  const word = parensWord(tokens, index - 1, open);
  if (word !== null && CONDITION_PARENS.has(word)) return 'voorwaarde';
  return word !== null && LOOP_PARENS.has(word) ? 'neutraal' : 'functie';
}

/**
 * Type arguments before a call (`test.each<[string, number]>(…)`): the index after the closing `>` if a `(` or template
 * follows there, otherwise null (then `<` was a comparison).
 * @param {Token[]} tokens @param {number} start
 */
export function typeArgs(tokens, start) {
  let depth = 0;
  const end = Math.min(tokens.length, start + 500);
  for (let j = start; j < end; j += 1) {
    const token = tokens[j];
    if (token?.kind !== 'teken') continue;
    if (token.text === '=') {
      // `=>` in a function type is allowed; a lone `=` means that `<` was a comparison.
      if (!char(tokens[j + 1], '>')) return null;
      j += 1;
      continue;
    }
    depth += angleDelta(token.text);
    if (depth === 0) return callAfterType(tokens, j);
  }
  return null;
}

/** @param {string} text */
function angleDelta(text) {
  if (text === '<') return 1;
  return text === '>' ? -1 : 0;
}

/** The index after the closing `>` if a `(` or template follows there, otherwise null. @param {Token[]} tokens @param {number} j */
function callAfterType(tokens, j) {
  const after = tokens[j + 1];
  return char(after, '(') || (after?.kind === 'literal' && after.text === '`') ? j + 1 : null;
}

/**
 * The last index of the call chain from `start` (`a.b<T>(…)(…)`, tagged template); if it starts with `(`, first that group
 * (`ok && (test(…))`). @param {Token[]} tokens @param {number} start @param {Map<number, number>} paren
 */
function chainEnd(tokens, start, paren) {
  let j = char(tokens[start], '(') ? (paren.get(start) ?? tokens.length) + 1 : start + 1;
  for (let further = chainStep(tokens, j, paren); further !== null; further = chainStep(tokens, j, paren)) j = further;
  return j - 1;
}

/** One step in the chain: the next index, or null if the chain ends at `j`. @param {Token[]} tokens @param {number} j @param {Map<number, number>} paren */
function chainStep(tokens, j, paren) {
  const token = tokens[j];
  const next = tokens[j + 1];
  if (char(token, '.') && next?.kind === 'naam') return j + 2;
  if (char(token, '.')) return char(next, '(') ? j + 1 : null;
  if (char(token, '(')) return (paren.get(j) ?? tokens.length) + 1;
  if (char(token, '<')) return typeArgs(tokens, j);
  return token?.kind === 'literal' && token.text === '`' ? j + 1 : null;
}

const OPEN = new Set(['(', '[', '{']);
const CLOSE = new Set([')', ']', '}']);

/** Is the `?` at `index` a ternary (no `??`, no optional parameter `a?:`, `a?)`, `a?,`)? @param {Token[]} tokens @param {number} index */
function ternaryQuestion(tokens, index) {
  const next = tokens[index + 1];
  if (char(tokens[index - 1], '?') || char(next, '?')) return false;
  return !(char(next, ':') || char(next, ')') || char(next, ',') || char(next, '='));
}

/** The indexes of every `:` that belongs to a ternary, not to an object key, case, label or type (AC-1b). @param {Token[]} tokens */
function ternaryColons(tokens) {
  /** @type {Set<number>} */
  const out = new Set();
  /** @type {number[]} */
  const open = [];
  let depth = 0;
  tokens.forEach((token, index) => {
    if (token.kind !== 'teken') return;
    if (OPEN.has(token.text)) depth += 1;
    else if (CLOSE.has(token.text)) depth -= 1;
    else if (token.text === '?' && ternaryQuestion(tokens, index)) open.push(depth);
    else if (token.text === ':' && open.at(-1) === depth) {
      open.pop();
      out.add(index);
    }
  });
  return out;
}

/**
 * Does the chain follow short-circuiting (`&&`, `||`, `??`) or the `?`/`:` of a ternary (AC-1b)?
 * @param {Token[]} tokens @param {number} index @param {Set<number>} ternary the `:` indexes of ternaries
 */
function afterShortCircuit(tokens, index, ternary) {
  const previous = tokens[index - 1];
  const before = tokens[index - 2];
  if (char(previous, '&')) return char(before, '&');
  if (char(previous, '|')) return char(before, '|');
  return char(previous, '?') || ternary.has(index - 1);
}

/** Does a chain or a group `(…)` start here (no call: no name, `)` or `]` before it)? @param {Token[]} tokens @param {number} index */
function chainStart(tokens, index) {
  const token = tokens[index];
  const previous = tokens[index - 1];
  if (token?.kind === 'naam') return !char(previous, '.');
  return char(token, '(') && previous?.kind !== 'naam' && !char(previous, ')') && !char(previous, ']');
}

/** Does a body without braces of `if (…)` or `else` start at `index + 1`? @param {Token[]} tokens @param {number} index @param {Map<number, number>} open */
function looseBody(tokens, index, open) {
  const token = tokens[index];
  const next = tokens[index + 1];
  if (name(next, 'if') || (next?.kind !== 'naam' && !char(next, '('))) return false;
  if (name(token, 'else')) return true;
  return char(token, ')') && parensWord(tokens, index, open) === 'if';
}

/**
 * Per token: does a call that starts here run conditionally (AC-1)?
 * @param {Token[]} tokens @param {Map<number, number>} paren @returns {boolean[]}
 */
export function conditionalTokens(tokens, paren) {
  const open = openers(paren);
  const ternary = ternaryColons(tokens);
  /** @type {Block[]} */
  const blocks = [{ kind: 'functie', afterReturn: false }];
  /** @type {Array<[number, number]>} */
  const ranges = [];
  return tokens.map((_token, index) => {
    if (chainStart(tokens, index) && afterShortCircuit(tokens, index, ternary))
      ranges.push([index, chainEnd(tokens, index, paren)]);
    const result =
      blocks.some((block) => block.kind === 'voorwaarde' || block.afterReturn) ||
      ranges.some(([from, until]) => from <= index && index <= until);
    step({ tokens, index, open, paren }, blocks, ranges);
    return result;
  });
}

/**
 * Updates blocks and ranges after the token at `index`.
 * @param {{ tokens: Token[], index: number, open: Map<number, number>, paren: Map<number, number> }} spot
 * @param {Block[]} blocks @param {Array<[number, number]>} ranges
 */
function step({ tokens, index, open, paren }, blocks, ranges) {
  const token = tokens[index];
  if (char(token, '{')) blocks.push({ kind: blockKind(tokens, index, open), afterReturn: false });
  else if (char(token, '}') && blocks.length > 1) blocks.pop();
  else if ((name(token, 'return') || name(token, 'throw')) && !char(tokens[index - 1], '.')) {
    const fn = blocks.findLast((block) => block.kind === 'functie');
    if (fn !== undefined) fn.afterReturn = true;
  }
  if (!looseBody(tokens, index, open)) return;
  // `if (x) await test(…)`: the chain starts after `await`.
  const start = name(tokens[index + 1], 'await') ? index + 2 : index + 1;
  ranges.push([index + 1, chainEnd(tokens, start, paren)]);
}

/** Is the name in an import, export or destructuring list (`import { test } from …`)? @param {Token[]} tokens @param {number} index */
function inDeclarationList(tokens, index) {
  let j = index - 1;
  while (tokens[j]?.kind === 'naam' || char(tokens[j], ',') || char(tokens[j], ':')) j -= 1;
  const before = tokens[j - 1];
  return char(tokens[j], '{') && before?.kind === 'naam' && DECLARATION_LIST.has(before.text);
}

/** Does a `=>` follow at `index`, possibly after a return type (`(it): string =>`)? @param {Token[]} tokens @param {number} index */
function arrowAfter(tokens, index) {
  if (!char(tokens[index], ':')) return char(tokens[index], '=') && char(tokens[index + 1], '>');
  let depth = 0;
  for (let j = index + 1; j < Math.min(tokens.length, index + 200); j += 1) {
    const token = tokens[j];
    if (depth === 0 && char(token, '=')) return char(tokens[j + 1], '>');
    if (depth === 0 && END_TYPE.has(token?.text ?? '') && token?.kind === 'teken') return false;
    depth += typeDepth(token);
  }
  return false;
}

const END_TYPE = new Set([';', ',', ')']);

/** +1 for an opening bracket or `<`, -1 for a closing one or `>`. @param {Token | undefined} token */
function typeDepth(token) {
  if (token?.kind !== 'teken') return 0;
  if (OPEN.has(token.text) || token.text === '<') return 1;
  return CLOSE.has(token.text) || token.text === '>' ? -1 : 0;
}

/** Is the name in the parameter list of an arrow function (`(it) => it.id`)? @param {Token[]} tokens @param {number} index @param {Map<number, number>} paren */
function inArrowParameters(tokens, index, paren) {
  let depth = 0;
  for (let j = index - 1; j >= 0; j -= 1) {
    if (char(tokens[j], ')')) depth += 1;
    if (char(tokens[j], '(')) {
      if (depth === 0) {
        return arrowAfter(tokens, (paren.get(j) ?? tokens.length) + 1);
      }
      depth -= 1;
    }
  }
  return false;
}

/** Is there a `.` or a declaration word (`const`, `typeof`, `import` …) before the name? @param {Token | undefined} previous */
function declarationBefore(previous) {
  return char(previous, '.') || (previous?.kind === 'naam' && NO_VALUE_AFTER.has(previous.text));
}

/** Is the name called, followed by a property or type arguments, or named as a key/parameter? @param {Token[]} tokens @param {number} index */
function callOrKey(tokens, index) {
  const previous = tokens[index - 1];
  const next = tokens[index + 1];
  if (char(next, '.') || char(next, '(') || char(next, '<')) return true;
  if (next?.kind === 'literal' && next.text === '`') return true;
  if (char(next, '=')) return !char(tokens[index + 2], '=');
  const key = char(previous, '(') || char(previous, ',') || char(previous, '{');
  return key && (char(next, ':') || (char(next, '?') && char(tokens[index + 2], ':')));
}

/** Number of places where `test`, `it`, `describe` or `suite` stands as a value (AC-2). @param {Token[]} tokens @param {Map<number, number>} paren */
export function testAsValue(tokens, paren) {
  let count = 0;
  tokens.forEach((token, index) => {
    if (token.kind !== 'naam' || !TEST_NAMES.has(token.text) || declarationBefore(tokens[index - 1])) return;
    if (callOrKey(tokens, index)) return;
    if (inDeclarationList(tokens, index) || inArrowParameters(tokens, index, paren)) return;
    count += 1;
  });
  return count;
}
