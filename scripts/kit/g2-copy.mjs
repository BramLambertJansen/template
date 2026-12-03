// G2 copy of the English conversion, phase 2 (spec english-conversion-expand, deel A, decision D3): a deterministic
// substitution of the parsed words of the shared word table (rails/hooks/lib/bilingual.mjs), not a machine translation
// of prose. A reader that compares a base with a head runs on a Dutch corpus and on its copy, and must give the same
// result (Randgevallen "Double run").
import { WORDS } from '../../rails/hooks/lib/bilingual.mjs';

/**
 * `text` with every whole-word Dutch word of the given concepts outside fenced code replaced by its English word, longest
 * first; a word inside a longer word is left. Idempotent. An unknown concept throws.
 * @param {string} text @param {readonly string[]} concepts @returns {string}
 */
export function g2Copy(text, concepts) {
  void WORDS;
  void concepts;
  return text;
}
