// Shared Dutch/English word table of the English conversion, phase 2 (spec english-conversion-expand, deel A; ADR 0116).
// Import-free and builtins only, so the role gate can load it. A reader maps an English word to its Dutch counterpart
// before any comparison (decision D2): the Dutch word is the canonical form until phase 9 flips it here. Every pair has
// a row in docs/glossary.md, and a concept with a `kind` has a `both` entry per pair in .kit/rename-map.json; the strict
// channel `bilingual-table` (scripts/kit/bilingual-table.mjs) checks both.

/** @typedef {readonly [dutch: string, english: string]} Pair */
/** @typedef {{ readonly pairs: readonly Pair[], readonly kind?: string }} Concept */

/** @param {readonly Pair[]} pairs @param {string} [kind] @returns {Concept} */
const concept = (pairs, kind) => Object.freeze(kind === undefined ? { pairs: Object.freeze(pairs) } : { pairs: Object.freeze(pairs), kind });

/**
 * The concepts. `gebouwd`/`built` is not a pair: `built` is never an owner status (decision D7).
 * @type {Readonly<Record<string, Concept>>}
 */
export const WORDS = Object.freeze({
  specStatus: concept([
    ['voorstel', 'proposed'],
    ['goedgekeurd', 'approved'],
    ['vervallen', 'withdrawn'],
  ]),
  adrStatus: concept([
    ['voorgesteld', 'proposed'],
    ['geaccepteerd', 'accepted'],
    ['vervangen door', 'superseded by'],
    ['vervallen', 'withdrawn'],
  ]),
});

/**
 * The concept of that name; an unknown name throws.
 * @param {string} name @returns {Concept}
 */
export function conceptOf(name) {
  const found = Object.entries(WORDS).find(([key]) => key === name);
  if (found === undefined) throw new Error(`bilingual: unknown concept "${name}"`);
  return found[1];
}

/**
 * The Dutch word for a Dutch or English word of the concept, compared exactly (case included); `undefined` for any other
 * word. An unknown concept throws: it is a programming error, not input.
 * @param {string} name @param {string} word @returns {string | undefined}
 */
export function canonical(name, word) {
  return conceptOf(name).pairs.find(([dutch, english]) => word === dutch || word === english)?.[0];
}

/** `word` with every regex metacharacter escaped. @param {string} word */
export const escape = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The words longest first, ties in code-point order, so a longer word wins over a shorter one it starts with.
 * @param {Iterable<string>} words @returns {string[]}
 */
export function longestFirst(words) {
  return [...new Set(words)].sort((a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * A non-capturing regex group source that matches every Dutch and English word of the concept, each escaped, longest
 * first, without anchors (the caller anchors it). An unknown concept throws.
 * @param {string} name @returns {string}
 */
export function alternation(name) {
  return `(?:${longestFirst(conceptOf(name).pairs.flat()).map(escape).join('|')})`;
}
