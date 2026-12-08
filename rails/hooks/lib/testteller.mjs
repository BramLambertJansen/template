// Test counter (lesson #424): counts test cases and skips in a JS/TS test file with a small lexer without a dependency,
// so that the role gate (via `functional-ui.mjs`; only checked code from main, R-ROLE-09) can run it. Comments, strings,
// template literals, regex literals and JSX text yield no tokens (expressions in `${…}` and JSX `{…}` do, in a list of
// their own); then a pass over call chains counts (`test.each(t)(…)`, `ctx.skip()`). One case per call site.

import { testAlsWaarde, typeArgumenten, voorwaardelijkeTokens } from './testvoorwaarde.mjs';

/** @typedef {{ soort: 'naam' | 'teken' | 'literal', tekst: string }} Token */

const NAAM_START = /[\p{ID_Start}$_]/u;
const NAAM_DEEL = /[\p{ID_Continue}$‌‍]/u;
const SLUIT_EXPRESSIE = new Set([')', ']', '}']);
/** After these words an expression starts: `/` is then a regex and `<` in .tsx an element. */
const EXPRESSIE_WOORDEN = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await',
]);

/** After the `)` of these words an expression starts (`if (ok) /re/.test(s)`). */
const CONTROLE_WOORDEN = new Set(['if', 'while', 'for', 'with']);

class Lexer {
  /** @param {string} bron @param {boolean} jsx */
  constructor(bron, jsx) {
    this.bron = bron;
    this.jsx = jsx;
    this.i = 0;
    /** @type {Token[]} */
    this.tokens = [];
    /** Tokens from every `${…}` and JSX `{…}`: they count, but do not continue a chain from outside. @type {Token[][]} */
    this.binnen = [];
    /** Per open `(`: does it follow if/while/for/with? @type {boolean[]} */
    this.haakjes = [];
    this.naControle = false;
  }

  /** Does an expression start here, so that `/` is a regex and `<` in .tsx an element? */
  expressieStart() {
    const vorige = this.vorige();
    if (vorige === undefined) return true;
    if (vorige.soort === 'naam') return EXPRESSIE_WOORDEN.has(vorige.tekst);
    if (vorige.soort !== 'teken' || !SLUIT_EXPRESSIE.has(vorige.tekst)) return vorige.soort === 'teken';
    if (vorige.tekst === ')') return this.naControle;
    // After `}` (block or object) the line decides: a regex starts a new line, a division rarely does.
    return vorige.tekst === '}' && /\n[ \t]*$/.test(this.bron.slice(Math.max(0, this.i - 200), this.i));
  }

  /** @param {string} c */
  teken(c) {
    const vorige = this.vorige();
    if (c === '(') this.haakjes.push(vorige?.soort === 'naam' && CONTROLE_WOORDEN.has(vorige.tekst));
    if (c === ')') this.naControle = this.haakjes.pop() ?? false;
    this.push('teken', c);
    this.i += 1;
  }

  /** @param {Token['soort']} soort @param {string} tekst */
  push(soort, tekst) {
    this.tokens.push({ soort, tekst });
  }

  vorige() {
    return this.tokens.at(-1);
  }

  /** Lexes to the end, or to the `}` that closes a `${` or JSX expression (which is skipped). @param {boolean} binnen */
  expressie(binnen) {
    let diepte = 0;
    while (this.i < this.bron.length) {
      const c = this.bron[this.i] ?? '';
      if (binnen && c === '}' && diepte === 0) {
        this.i += 1;
        return;
      }
      if (c === '{') diepte += 1;
      if (c === '}') diepte -= 1;
      this.stap(c);
    }
  }

  /** @param {string} c */
  stap(c) {
    const volgend = this.bron[this.i + 1] ?? '';
    if (/\s/.test(c)) this.i += 1;
    else if (c === '/' && volgend === '/') this.tot('\n', 2);
    else if (c === '/' && volgend === '*') this.tot('*/', 2);
    else if (c === "'" || c === '"') this.string(c);
    else if (c === '`') this.template();
    else if (c === '/' && this.expressieStart()) this.regex();
    else if (c === '<' && this.jsx && this.expressieStart() && this.element()) this.push('literal', '<>');
    else if (c === '?' && volgend === '.' && !/[0-9]/.test(this.bron[this.i + 2] ?? '')) {
      // `a?.b` and `a?.()` as `.`: an optional chain stays a chain (`ctx?.skip()`).
      this.push('teken', '.');
      this.i += 2;
    }
    else if (NAAM_START.test(c)) this.naam();
    else if (/[0-9]/.test(c)) this.getal();
    else this.teken(c);
  }

  /** Skips up to and including `einde` (comment). @param {string} einde @param {number} start */
  tot(einde, start) {
    const eind = this.bron.indexOf(einde, this.i + start);
    this.i = eind === -1 ? this.bron.length : eind + einde.length;
  }

  /** @param {string} quote */
  string(quote) {
    this.i += 1;
    while (this.i < this.bron.length) {
      const c = this.bron[this.i];
      this.i += c === '\\' ? 2 : 1;
      if (c === quote || c === '\n') break;
    }
    this.push('literal', quote);
  }

  template() {
    this.i += 1;
    while (this.i < this.bron.length) {
      const c = this.bron[this.i];
      if (c === '\\') this.i += 2;
      else if (c === '`') break;
      else if (c === '$' && this.bron[this.i + 1] === '{') this.binnenExpressie(2);
      else this.i += 1;
    }
    this.i += 1;
    this.push('literal', '`');
  }

  /** Lexes a `${…}` or `{…}` into a list of its own, so that the tokens in it do not continue a chain from outside. @param {number} open */
  binnenExpressie(open) {
    const buiten = { tokens: this.tokens, haakjes: this.haakjes };
    this.tokens = [];
    this.haakjes = [];
    this.binnen.push(this.tokens);
    this.i += open;
    this.expressie(true);
    this.tokens = buiten.tokens;
    this.haakjes = buiten.haakjes;
  }

  regex() {
    let klasse = false;
    this.i += 1;
    while (this.i < this.bron.length) {
      const c = this.bron[this.i];
      if (c === '\n') break;
      this.i += c === '\\' ? 2 : 1;
      if (c === '[') klasse = true;
      else if (c === ']') klasse = false;
      else if (c === '/' && !klasse) break;
    }
    while (NAAM_DEEL.test(this.bron[this.i] ?? '')) this.i += 1;
    this.push('literal', '/');
  }

  naam() {
    const start = this.i;
    while (NAAM_DEEL.test(this.bron[this.i] ?? '')) this.i += 1;
    this.push('naam', this.bron.slice(start, this.i));
  }

  getal() {
    while (/[\w.]/.test(this.bron[this.i] ?? '')) this.i += 1;
    this.push('literal', '0');
  }

  /** A JSX element or fragment from `<`; false (and nothing consumed) if it is no element (`<T,>() =>`). */
  element() {
    const rest = this.bron.slice(this.i, this.i + 200);
    const naam = /^<\s*(?:>|([\p{ID_Start}$_][\p{ID_Continue}$.:-]*))/u.exec(rest);
    // A generic arrow function (`<Value,>(v) =>`, `<T extends U>`) is no element; check after the whole name.
    if (naam === null) return false;
    if (naam[1] !== undefined && /^\s*(?:,|extends\b)/.test(rest.slice(naam[0].length))) return false;
    this.i += naam[0].length;
    if (naam[1] === undefined || !this.attributen()) this.kinderen();
    return true;
  }

  /** Up to `>` (true if children follow; not for `/>`). Strings in attributes without escapes, `{…}` as an expression. */
  attributen() {
    while (this.i < this.bron.length) {
      const c = this.bron[this.i];
      if (c === '/' && this.bron[this.i + 1] === '>') {
        this.i += 2;
        return true;
      }
      if (c === '>') {
        this.i += 1;
        return false;
      }
      if (c === '"' || c === "'") this.tot(c, 1);
      else if (c === '{') this.binnenExpressie(1);
      else this.i += 1;
    }
    return true;
  }

  /** JSX text, nested elements and `{…}` up to the closing tag. */
  kinderen() {
    while (this.i < this.bron.length) {
      const c = this.bron[this.i];
      if (c === '<' && this.bron[this.i + 1] === '/') {
        this.tot('>', 2);
        return true;
      }
      if (c === '<') {
        if (!this.element()) this.i += 1;
      } else if (c === '{') this.binnenExpressie(1);
      else this.i += 1;
    }
    return true;
  }
}

/** Per `(` the index of the matching `)`; without a partner the end. @param {Token[]} tokens */
function haakjesParen(tokens) {
  /** @type {Map<number, number>} */
  const paren = new Map();
  /** @type {number[]} */
  const open = [];
  tokens.forEach((token, index) => {
    if (token.soort !== 'teken') return;
    if (token.tekst === '(') open.push(index);
    if (token.tekst === ')') paren.set(open.pop() ?? -1, index);
  });
  for (const index of open) paren.set(index, tokens.length);
  return paren;
}


/** @typedef {{ soort: 'eigenschap', naam: string } | { soort: 'aanroep' }} Schakel */

/** The call chain from a name: `.naam`, `(…)` and a tagged template. @param {Token[]} tokens @param {number} start @param {Map<number, number>} paren */
function keten(tokens, start, paren) {
  /** @type {Schakel[]} */
  const schakels = [];
  let j = start + 1;
  for (;;) {
    const token = tokens[j];
    const volgende = tokens[j + 1];
    if (token?.tekst === '.' && token.soort === 'teken' && volgende?.tekst === '(' && volgende.soort === 'teken') {
      j += 1;
    } else if (token?.tekst === '.' && token.soort === 'teken' && volgende?.soort === 'naam') {
      schakels.push({ soort: 'eigenschap', naam: volgende.tekst });
      j += 2;
    } else if (token?.soort === 'teken' && token.tekst === '(') {
      schakels.push({ soort: 'aanroep' });
      j = (paren.get(j) ?? tokens.length) + 1;
    } else if (token?.soort === 'teken' && token.tekst === '<' && typeArgumenten(tokens, j) !== null) {
      j = typeArgumenten(tokens, j) ?? j;
    } else if (token?.soort === 'literal' && token.tekst === '`') {
      schakels.push({ soort: 'aanroep' });
      j += 1;
    } else return schakels;
  }
}

const TEST_NAMEN = new Set(['test', 'it']);
const SUITE_NAMEN = new Set(['test', 'it', 'describe', 'suite']);
/** Leaves a case a case: `test.concurrent(…)`, `test.each(t)(…)`. */
const GEVAL_MODIFIERS = new Set(['concurrent', 'sequential', 'each', 'for']);
const FABRIEKEN = new Set(['each', 'for']);
/** Switches a test (or other tests) off; `skip`/`todo`/`fixme` on any object (`ctx.skip()`), the rest on test and suite. */
const SKIP_OVERAL = new Set(['skip', 'todo', 'fixme']);
const SKIP_SUITE = new Set(['only', 'fails', 'skipIf', 'runIf']);
const SKIP_FUNCTIES = new Set(['xit', 'xtest', 'xdescribe', 'skip']);

/** Number of registered cases in one chain. @param {string} wortel @param {Schakel[]} schakels */
function gevallen(wortel, schakels) {
  if (!TEST_NAMEN.has(wortel)) return 0;
  let aantal = 0;
  let fabriek = false;
  for (const schakel of schakels) {
    if (schakel.soort === 'eigenschap') {
      if (!GEVAL_MODIFIERS.has(schakel.naam)) return aantal;
      fabriek = FABRIEKEN.has(schakel.naam);
    } else if (fabriek) fabriek = false;
    else aantal += 1;
  }
  return aantal;
}

/** 1 if the chain from the root calls a skip (`xit(`, `test.skipIf(c)(`). @param {string} wortel @param {Schakel[]} schakels */
function skips(wortel, schakels) {
  if (SKIP_FUNCTIES.has(wortel) && schakels[0]?.soort === 'aanroep') return 1;
  if (!SUITE_NAMEN.has(wortel)) return 0;
  const aanroep = schakels.findLastIndex((schakel) => schakel.soort === 'aanroep');
  const uit = schakels
    .slice(0, aanroep === -1 ? 0 : aanroep)
    .some((s) => s.soort === 'eigenschap' && SKIP_SUITE.has(s.naam));
  // A `.skip`/`.todo`/`.fixme` in the same chain is already counted by eigenschapSkip: one skip per chain (`test.fails.skip(`).
  const alGeteld = schakels.some((s) => s.soort === 'eigenschap' && SKIP_OVERAL.has(s.naam));
  return uit && !alGeteld ? 1 : 0;
}

/**
 * `.skip`/`.todo`/`.fixme` with a call further on in the chain, on any receiver: also `(await p).skip()` and
 * `getCtx().skip()`, where the chain does not start at a name. @param {Token[]} tokens @param {number} index @param {Map<number, number>} paren
 */
function eigenschapSkip(tokens, index, paren) {
  const token = tokens[index];
  const vorige = tokens[index - 1];
  if (token === undefined || !SKIP_OVERAL.has(token.tekst) || vorige?.tekst !== '.' || vorige.soort !== 'teken') return 0;
  // Only the first in `test.skip.todo(`: one skip per chain.
  const ervoor = tokens[index - 2];
  if (ervoor?.soort === 'naam' && SKIP_OVERAL.has(ervoor.tekst) && tokens[index - 3]?.tekst === '.') return 0;
  return keten(tokens, index, paren).some((schakel) => schakel.soort === 'aanroep') ? 1 : 0;
}

/**
 * `voorwaardelijk`: cases registered conditionally plus places with `test` as a value (spec voorwaardelijke-tests,
 * `testvoorwaarde.mjs`). Every `${…}` and JSX list counts separately, without context from outside.
 * @param {string} bron @param {string} pad repo path; `.jsx`/`.tsx` switches JSX on
 * @returns {{ cases: number, skips: number, voorwaardelijk: number }}
 */
export function telTests(bron, pad) {
  const lexer = new Lexer(bron, /\.[jt]sx$/.test(pad));
  lexer.expressie(false);
  const totaal = { cases: 0, skips: 0, voorwaardelijk: 0 };
  for (const tokens of [lexer.tokens, ...lexer.binnen]) {
    const deel = telLijst(tokens);
    totaal.cases += deel.cases;
    totaal.skips += deel.skips;
    totaal.voorwaardelijk += deel.voorwaardelijk;
  }
  return totaal;
}

/** @param {Token[]} tokens */
function telLijst(tokens) {
  const paren = haakjesParen(tokens);
  const voorwaardelijk = voorwaardelijkeTokens(tokens, paren);
  const totaal = { cases: 0, skips: 0, voorwaardelijk: testAlsWaarde(tokens, paren) };
  tokens.forEach((token, index) => {
    if (token.soort !== 'naam') return;
    const vorige = tokens[index - 1];
    totaal.skips += eigenschapSkip(tokens, index, paren);
    if (vorige?.soort === 'teken' && vorige.tekst === '.') return;
    const schakels = keten(tokens, index, paren);
    const aantal = gevallen(token.tekst, schakels);
    totaal.cases += aantal;
    if (voorwaardelijk[index] === true) totaal.voorwaardelijk += aantal;
    totaal.skips += skips(token.tekst, schakels);
  });
  return totaal;
}
