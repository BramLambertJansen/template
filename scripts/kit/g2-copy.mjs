// G2 copy of the English conversion, phase 2 (spec english-conversion-expand, deel A, decision D3): a deterministic
// substitution of the parsed words of the shared word table (rails/hooks/lib/bilingual.mjs), not a machine translation
// of prose. A reader that compares a base with a head runs on a Dutch corpus and on its copy, and must give the same
// result (Randgevallen "Double run").
import { conceptOf, longestFirst } from '../../rails/hooks/lib/bilingual.mjs';

/** An opening or closing fence: up to three spaces, then three or more backticks or tildes (CommonMark). */
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** @param {string} word */
const escape = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Dutch → English for the concepts; the first concept that lists a Dutch word wins. An unknown concept throws.
 * @param {readonly string[]} concepts @returns {Map<string, string>}
 */
function dictionary(concepts) {
  /** @type {Map<string, string>} */
  const map = new Map();
  for (const name of concepts)
    for (const [dutch, english] of conceptOf(name).pairs) if (!map.has(dutch)) map.set(dutch, english);
  return map;
}

/**
 * Whether `line` closes the fence `open`: the same character, at least as long, nothing after it but spaces.
 * @param {string} line @param {string} open
 */
function closes(line, open) {
  const fence = FENCE.exec(line)?.[1];
  return fence !== undefined && fence[0] === open[0] && fence.length >= open.length && line.trim() === fence;
}

/**
 * `text` with every whole-word Dutch word of the given concepts outside fenced code replaced by its English word, longest
 * first; a word inside a longer word is left. Idempotent. An unknown concept throws.
 * @param {string} text @param {readonly string[]} concepts @returns {string}
 */
export function g2Copy(text, concepts) {
  const map = dictionary(concepts);
  if (map.size === 0) return text;
  const words = longestFirst(map.keys()).map(escape).join('|');
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${words})(?![\\p{L}\\p{N}_])`, 'gu');
  /** @type {string | undefined} */
  let open;
  return text
    .split('\n')
    .map((line) => {
      if (open !== undefined) {
        if (closes(line, open)) open = undefined;
        return line;
      }
      open = FENCE.exec(line)?.[1];
      return open === undefined ? line.replace(pattern, (word) => map.get(word) ?? word) : line;
    })
    .join('\n');
}
