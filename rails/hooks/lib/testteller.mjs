// Test counter (lesson #424): counts test cases and skips in a JS/TS test file with a small lexer without a dependency,
// so that the role gate (via `functional-ui.mjs`; only checked code from main, R-ROLE-09) can run it. Comments, strings,
// template literals, regex literals and JSX text yield no tokens (expressions in `${…}` and JSX `{…}` do, in a list of
// their own); then a pass over call chains counts (`test.each(t)(…)`, `ctx.skip()`). One case per call site.

import { testAsValue, typeArgs, conditionalTokens } from './testvoorwaarde.mjs';

/** @typedef {{ kind: 'naam' | 'teken' | 'literal', text: string }} Token */

const NAME_START = /[\p{ID_Start}$_]/u;
const NAME_PART = /[\p{ID_Continue}$‌‍]/u;
const CLOSE_EXPRESSION = new Set([')', ']', '}']);
/** After these words an expression starts: `/` is then a regex and `<` in .tsx an element. */
const EXPRESSION_WORDS = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await',
]);

/** After the `)` of these words an expression starts (`if (ok) /re/.test(s)`). */
const CHECK_WORDS = new Set(['if', 'while', 'for', 'with']);

class Lexer {
  /** @param {string} source @param {boolean} jsx */
  constructor(source, jsx) {
    this.source = source;
    this.jsx = jsx;
    this.i = 0;
    /** @type {Token[]} */
    this.tokens = [];
    /** Tokens from every `${…}` and JSX `{…}`: they count, but do not continue a chain from outside. @type {Token[][]} */
    this.inside = [];
    /** Per open `(`: does it follow if/while/for/with? @type {boolean[]} */
    this.parens = [];
    this.afterCheck = false;
  }

  /** Does an expression start here, so that `/` is a regex and `<` in .tsx an element? */
  expressionStart() {
    const previous = this.previous();
    if (previous === undefined) return true;
    if (previous.kind === 'naam') return EXPRESSION_WORDS.has(previous.text);
    if (previous.kind !== 'teken' || !CLOSE_EXPRESSION.has(previous.text)) return previous.kind === 'teken';
    if (previous.text === ')') return this.afterCheck;
    // After `}` (block or object) the line decides: a regex starts a new line, a division rarely does.
    return previous.text === '}' && /\n[ \t]*$/.test(this.source.slice(Math.max(0, this.i - 200), this.i));
  }

  /** @param {string} c */
  char(c) {
    const previous = this.previous();
    if (c === '(') this.parens.push(previous?.kind === 'naam' && CHECK_WORDS.has(previous.text));
    if (c === ')') this.afterCheck = this.parens.pop() ?? false;
    this.push('teken', c);
    this.i += 1;
  }

  /** @param {Token['kind']} kind @param {string} text */
  push(kind, text) {
    this.tokens.push({ kind, text });
  }

  previous() {
    return this.tokens.at(-1);
  }

  /** Lexes to the end, or to the `}` that closes a `${` or JSX expression (which is skipped). @param {boolean} inside */
  expression(inside) {
    let depth = 0;
    while (this.i < this.source.length) {
      const c = this.source[this.i] ?? '';
      if (inside && c === '}' && depth === 0) {
        this.i += 1;
        return;
      }
      if (c === '{') depth += 1;
      if (c === '}') depth -= 1;
      this.step(c);
    }
  }

  /** @param {string} c */
  step(c) {
    const next = this.source[this.i + 1] ?? '';
    if (/\s/.test(c)) this.i += 1;
    else if (c === '/' && next === '/') this.until('\n', 2);
    else if (c === '/' && next === '*') this.until('*/', 2);
    else if (c === "'" || c === '"') this.string(c);
    else if (c === '`') this.template();
    else if (c === '/' && this.expressionStart()) this.regex();
    else if (c === '<' && this.jsx && this.expressionStart() && this.element()) this.push('literal', '<>');
    else if (c === '?' && next === '.' && !/[0-9]/.test(this.source[this.i + 2] ?? '')) {
      // `a?.b` and `a?.()` as `.`: an optional chain stays a chain (`ctx?.skip()`).
      this.push('teken', '.');
      this.i += 2;
    }
    else if (NAME_START.test(c)) this.name();
    else if (/[0-9]/.test(c)) this.number();
    else this.char(c);
  }

  /** Skips up to and including `einde` (comment). @param {string} end @param {number} start */
  until(end, start) {
    const foundAt = this.source.indexOf(end, this.i + start);
    this.i = foundAt === -1 ? this.source.length : foundAt + end.length;
  }

  /** @param {string} quote */
  string(quote) {
    this.i += 1;
    while (this.i < this.source.length) {
      const c = this.source[this.i];
      this.i += c === '\\' ? 2 : 1;
      if (c === quote || c === '\n') break;
    }
    this.push('literal', quote);
  }

  template() {
    this.i += 1;
    while (this.i < this.source.length) {
      const c = this.source[this.i];
      if (c === '\\') this.i += 2;
      else if (c === '`') break;
      else if (c === '$' && this.source[this.i + 1] === '{') this.insideExpression(2);
      else this.i += 1;
    }
    this.i += 1;
    this.push('literal', '`');
  }

  /** Lexes a `${…}` or `{…}` into a list of its own, so that the tokens in it do not continue a chain from outside. @param {number} open */
  insideExpression(open) {
    const outside = { tokens: this.tokens, parens: this.parens };
    this.tokens = [];
    this.parens = [];
    this.inside.push(this.tokens);
    this.i += open;
    this.expression(true);
    this.tokens = outside.tokens;
    this.parens = outside.parens;
  }

  regex() {
    let className = false;
    this.i += 1;
    while (this.i < this.source.length) {
      const c = this.source[this.i];
      if (c === '\n') break;
      this.i += c === '\\' ? 2 : 1;
      if (c === '[') className = true;
      else if (c === ']') className = false;
      else if (c === '/' && !className) break;
    }
    while (NAME_PART.test(this.source[this.i] ?? '')) this.i += 1;
    this.push('literal', '/');
  }

  name() {
    const start = this.i;
    while (NAME_PART.test(this.source[this.i] ?? '')) this.i += 1;
    this.push('naam', this.source.slice(start, this.i));
  }

  number() {
    while (/[\w.]/.test(this.source[this.i] ?? '')) this.i += 1;
    this.push('literal', '0');
  }

  /** A JSX element or fragment from `<`; false (and nothing consumed) if it is no element (`<T,>() =>`). */
  element() {
    const rest = this.source.slice(this.i, this.i + 200);
    const name = /^<\s*(?:>|([\p{ID_Start}$_][\p{ID_Continue}$.:-]*))/u.exec(rest);
    // A generic arrow function (`<Value,>(v) =>`, `<T extends U>`) is no element; check after the whole name.
    if (name === null) return false;
    if (name[1] !== undefined && /^\s*(?:,|extends\b)/.test(rest.slice(name[0].length))) return false;
    this.i += name[0].length;
    if (name[1] === undefined || !this.attributes()) this.children();
    return true;
  }

  /** Up to `>` (true if children follow; not for `/>`). Strings in attributes without escapes, `{…}` as an expression. */
  attributes() {
    while (this.i < this.source.length) {
      const c = this.source[this.i];
      if (c === '/' && this.source[this.i + 1] === '>') {
        this.i += 2;
        return true;
      }
      if (c === '>') {
        this.i += 1;
        return false;
      }
      if (c === '"' || c === "'") this.until(c, 1);
      else if (c === '{') this.insideExpression(1);
      else this.i += 1;
    }
    return true;
  }

  /** JSX text, nested elements and `{…}` up to the closing tag. */
  children() {
    while (this.i < this.source.length) {
      const c = this.source[this.i];
      if (c === '<' && this.source[this.i + 1] === '/') {
        this.until('>', 2);
        return true;
      }
      if (c === '<') {
        if (!this.element()) this.i += 1;
      } else if (c === '{') this.insideExpression(1);
      else this.i += 1;
    }
    return true;
  }
}

/** Per `(` the index of the matching `)`; without a partner the end. @param {Token[]} tokens */
function parensParen(tokens) {
  /** @type {Map<number, number>} */
  const paren = new Map();
  /** @type {number[]} */
  const open = [];
  tokens.forEach((token, index) => {
    if (token.kind !== 'teken') return;
    if (token.text === '(') open.push(index);
    if (token.text === ')') paren.set(open.pop() ?? -1, index);
  });
  for (const index of open) paren.set(index, tokens.length);
  return paren;
}


/** @typedef {{ kind: 'eigenschap', name: string } | { kind: 'aanroep' }} Switch */

/** The call chain from a name: `.naam`, `(…)` and a tagged template. @param {Token[]} tokens @param {number} start @param {Map<number, number>} paren */
function chain(tokens, start, paren) {
  /** @type {Switch[]} */
  const switches = [];
  let j = start + 1;
  for (;;) {
    const token = tokens[j];
    const next = tokens[j + 1];
    if (token?.text === '.' && token.kind === 'teken' && next?.text === '(' && next.kind === 'teken') {
      j += 1;
    } else if (token?.text === '.' && token.kind === 'teken' && next?.kind === 'naam') {
      switches.push({ kind: 'eigenschap', name: next.text });
      j += 2;
    } else if (token?.kind === 'teken' && token.text === '(') {
      switches.push({ kind: 'aanroep' });
      j = (paren.get(j) ?? tokens.length) + 1;
    } else if (token?.kind === 'teken' && token.text === '<' && typeArgs(tokens, j) !== null) {
      j = typeArgs(tokens, j) ?? j;
    } else if (token?.kind === 'literal' && token.text === '`') {
      switches.push({ kind: 'aanroep' });
      j += 1;
    } else return switches;
  }
}

const TEST_NAMES = new Set(['test', 'it']);
const SUITE_NAMES = new Set(['test', 'it', 'describe', 'suite']);
/** Leaves a case a case: `test.concurrent(…)`, `test.each(t)(…)`. */
const CASE_MODIFIERS = new Set(['concurrent', 'sequential', 'each', 'for']);
const FACTORIES = new Set(['each', 'for']);
/** Switches a test (or other tests) off; `skip`/`todo`/`fixme` on any object (`ctx.skip()`), the rest on test and suite. */
const SKIP_EVERYWHERE = new Set(['skip', 'todo', 'fixme']);
const SKIP_SUITE = new Set(['only', 'fails', 'skipIf', 'runIf']);
const SKIP_FUNCTIONS = new Set(['xit', 'xtest', 'xdescribe', 'skip']);

/** Number of registered cases in one chain. @param {string} root @param {Switch[]} switches */
function testCases(root, switches) {
  if (!TEST_NAMES.has(root)) return 0;
  let count = 0;
  let factory = false;
  for (const toggle of switches) {
    if (toggle.kind === 'eigenschap') {
      if (!CASE_MODIFIERS.has(toggle.name)) return count;
      factory = FACTORIES.has(toggle.name);
    } else if (factory) factory = false;
    else count += 1;
  }
  return count;
}

/** 1 if the chain from the root calls a skip (`xit(`, `test.skipIf(c)(`). @param {string} root @param {Switch[]} switches */
function skips(root, switches) {
  if (SKIP_FUNCTIONS.has(root) && switches[0]?.kind === 'aanroep') return 1;
  if (!SUITE_NAMES.has(root)) return 0;
  const call = switches.findLastIndex((toggle) => toggle.kind === 'aanroep');
  const out = switches
    .slice(0, call === -1 ? 0 : call)
    .some((s) => s.kind === 'eigenschap' && SKIP_SUITE.has(s.name));
  // A `.skip`/`.todo`/`.fixme` in the same chain is already counted by eigenschapSkip: one skip per chain (`test.fails.skip(`).
  const alreadyCounted = switches.some((s) => s.kind === 'eigenschap' && SKIP_EVERYWHERE.has(s.name));
  return out && !alreadyCounted ? 1 : 0;
}

/**
 * `.skip`/`.todo`/`.fixme` with a call further on in the chain, on any receiver: also `(await p).skip()` and
 * `getCtx().skip()`, where the chain does not start at a name. @param {Token[]} tokens @param {number} index @param {Map<number, number>} paren
 */
function propertySkip(tokens, index, paren) {
  const token = tokens[index];
  const previous = tokens[index - 1];
  if (token === undefined || !SKIP_EVERYWHERE.has(token.text) || previous?.text !== '.' || previous.kind !== 'teken') return 0;
  // Only the first in `test.skip.todo(`: one skip per chain.
  const before = tokens[index - 2];
  if (before?.kind === 'naam' && SKIP_EVERYWHERE.has(before.text) && tokens[index - 3]?.text === '.') return 0;
  return chain(tokens, index, paren).some((toggle) => toggle.kind === 'aanroep') ? 1 : 0;
}

/**
 * `voorwaardelijk`: cases registered conditionally plus places with `test` as a value (spec voorwaardelijke-tests,
 * `testvoorwaarde.mjs`). Every `${…}` and JSX list counts separately, without context from outside.
 * @param {string} source @param {string} path repo path; `.jsx`/`.tsx` switches JSX on
 * @returns {{ cases: number, skips: number, conditional: number }}
 */
export function telTests(source, path) {
  const lexer = new Lexer(source, /\.[jt]sx$/.test(path));
  lexer.expression(false);
  const total = { cases: 0, skips: 0, conditional: 0 };
  for (const tokens of [lexer.tokens, ...lexer.inside]) {
    const part = telList(tokens);
    total.cases += part.cases;
    total.skips += part.skips;
    total.conditional += part.conditional;
  }
  return total;
}

/** @param {Token[]} tokens */
function telList(tokens) {
  const paren = parensParen(tokens);
  const conditional = conditionalTokens(tokens, paren);
  const total = { cases: 0, skips: 0, conditional: testAsValue(tokens, paren) };
  tokens.forEach((token, index) => {
    if (token.kind !== 'naam') return;
    const previous = tokens[index - 1];
    total.skips += propertySkip(tokens, index, paren);
    if (previous?.kind === 'teken' && previous.text === '.') return;
    const switches = chain(tokens, index, paren);
    const count = testCases(token.text, switches);
    total.cases += count;
    if (conditional[index] === true) total.conditional += count;
    total.skips += skips(token.text, switches);
  });
  return total;
}
