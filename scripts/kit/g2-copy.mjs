// G2 copy of the English conversion, phase 2 (spec english-conversion-expand, deel A, decision D3): a deterministic
// substitution of the parsed words of the shared word table (rails/hooks/lib/bilingual.mjs), not a machine translation
// of prose. A reader that compares a base with a head runs on a Dutch corpus and on its copy, and must give the same
// result (Randgevallen "Double run"). Each concept is substituted only in the position of its `form` (deel C, D15).
import { conceptOf, escape, longestFirst } from '../../rails/hooks/lib/bilingual.mjs';

/** @typedef {import('../../rails/hooks/lib/bilingual.mjs').Concept} Concept */
/** @typedef {Map<string, string>} Dictionary Dutch → English */

/** An opening or closing fence: up to three spaces, then three or more backticks or tildes (CommonMark). */
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
/** A backticked path: a code span without whitespace. */
const PATH = '`[^`\\s]+`';
const NOT_WORD_BEFORE = '(?<![\\p{L}\\p{N}_])';
const NOT_WORD_AFTER = '(?![\\p{L}\\p{N}_])';

/**
 * Dutch → English per form; the first concept that lists a Dutch word wins. A concept is a name of the table or a concept
 * object (a test passes its own); an unknown name throws.
 * @param {readonly (string | Concept)[]} concepts @returns {Map<string, Dictionary>}
 */
function dictionaries(concepts) {
  /** @type {Map<string, Dictionary>} */
  const forms = new Map();
  const seen = new Set();
  for (const ref of concepts) {
    const { pairs, form = 'word' } = typeof ref === 'string' ? conceptOf(ref) : ref;
    const map = forms.get(form) ?? new Map();
    forms.set(form, map);
    for (const [dutch, english] of pairs) {
      if (seen.has(dutch)) continue;
      seen.add(dutch);
      map.set(dutch, english);
    }
  }
  return forms;
}

/** The regex source of the Dutch words, longest first. @param {Dictionary} map */
const words = (map) => longestFirst(map.keys()).map(escape).join('|');

/**
 * Whether `line` closes the fence `open`: the same character, at least as long, nothing after it but spaces.
 * @param {string} line @param {string} open
 */
function closes(line, open) {
  const fence = FENCE.exec(line)?.[1];
  return fence !== undefined && fence[0] === open[0] && fence.length >= open.length && line.trim() === fence;
}

/** For each line whether it is fenced code (fence lines included). @param {readonly string[]} lines */
function fencedLines(lines) {
  /** @type {string | undefined} */
  let open;
  return lines.map((line) => {
    if (open !== undefined) {
      if (closes(line, open)) open = undefined;
      return true;
    }
    open = FENCE.exec(line)?.[1];
    return open !== undefined;
  });
}

/**
 * The index of the status line that `documentInfo` (rails/hooks/lib/document-state.mjs) reads: `status:` in the front
 * matter of a spec, or `Status:` in the first six lines of an ADR that opens with `# NNNN — `; -1 if none.
 * @param {readonly string[]} lines
 */
function statusLine(lines) {
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1);
    return end === -1 ? -1 : lines.slice(0, end).findIndex((line) => line.startsWith('status:'));
  }
  if (!/^# \d{4} — /.test(lines[0] ?? '')) return -1;
  return lines.slice(0, 6).findIndex((line) => line.startsWith('Status:'));
}

/** @param {Dictionary} map @param {string} word */
const english = (map, word) => map.get(word) ?? word;

/** @param {string} line @param {Dictionary} map */
function statusForm(line, map) {
  const pattern = new RegExp(`^([Ss]tatus:[ \\t]*)(${words(map)})${NOT_WORD_AFTER}`, 'u');
  return line.replace(pattern, (_all, prefix, word) => `${String(prefix)}${english(map, String(word))}`);
}

/**
 * A heading line: ATX (`#` to `######` and a space), bold (`**…**`) or bare, each with an optional trailing colon.
 * @param {string} line @param {Dictionary} map
 */
function headingForm(line, map) {
  const shapes = [/^(#{1,6} )(.*?)(:?)()$/, /^(\*\*)(.*?)(:?\*\*:?)()$/, /^()(.*?)(:?)()$/];
  for (const shape of shapes) {
    const match = shape.exec(line);
    if (match === null) continue;
    const [, before = '', text = '', after = ''] = match;
    const word = map.get(text);
    if (word !== undefined) return `${before}${word}${after}`;
    if (before !== '') return line;
  }
  return line;
}

/** At the start of a line or list item (after an optional `**`), or as a front-matter key. @param {string} line @param {Dictionary} map */
function fieldForm(line, map) {
  const pattern = new RegExp(`^([ \\t]*(?:(?:[-*]|\\d+\\.)[ \\t]+)?(?:\\*\\*)?)(${words(map)})${NOT_WORD_AFTER}`, 'u');
  return line.replace(pattern, (_all, prefix, word) => `${String(prefix)}${english(map, String(word))}`);
}

/** @param {string} line @param {Dictionary} map */
function wordForm(line, map) {
  const pattern = new RegExp(`${NOT_WORD_BEFORE}(?:${words(map)})${NOT_WORD_AFTER}`, 'gu');
  return line.replace(pattern, (word) => english(map, word));
}

/**
 * Before a backticked path, with whitespace and at most one line break between.
 * @param {string} line @param {string | undefined} next the next line, unless it is fenced @param {Dictionary} map
 */
function beforePathForm(line, next, map) {
  const nextIsPath = next !== undefined && new RegExp(`^[ \\t]*${PATH}`).test(next);
  const pattern = new RegExp(`${NOT_WORD_BEFORE}(?:${words(map)})(?=[ \\t]*(${PATH}|$))`, 'gu');
  return line.replace(pattern, (word, path) => (path !== '' || nextIsPath ? english(map, word) : word));
}

/**
 * After a backticked path and whitespace with at most one line break.
 * @param {string} line @param {string | undefined} previous the previous line, unless it is fenced @param {Dictionary} map
 */
function afterPathForm(line, previous, map) {
  const sameLine = new RegExp(`(?<=${PATH}[ \\t]+)(?:${words(map)})${NOT_WORD_AFTER}`, 'gu');
  const replaced = line.replace(sameLine, (word) => english(map, word));
  if (previous === undefined || !new RegExp(`${PATH}[ \\t]*$`).test(previous)) return replaced;
  const lineStart = new RegExp(`^([ \\t]*)(${words(map)})${NOT_WORD_AFTER}`, 'u');
  return replaced.replace(lineStart, (_all, space, word) => `${String(space)}${english(map, String(word))}`);
}

/**
 * `text` with every Dutch word of the given concepts replaced by its English word in the position of the concept's form,
 * outside fenced code, longest first; a word inside a longer word is left. Idempotent. An unknown concept throws.
 * @param {string} text @param {readonly (string | Concept)[]} concepts @returns {string}
 */
export function g2Copy(text, concepts) {
  const forms = dictionaries(concepts);
  if ([...forms.values()].every((map) => map.size === 0)) return text;
  const lines = text.split('\n');
  const fenced = fencedLines(lines);
  const status = statusLine(lines);
  /** @param {number} index */
  const open = (index) => (fenced[index] === false ? lines[index] : undefined);
  return lines
    .map((line, index) => {
      if (fenced[index] === true) return line;
      let out = line;
      for (const [form, map] of forms) {
        if (map.size === 0) continue;
        if (form === 'status') out = index === status ? statusForm(out, map) : out;
        else if (form === 'heading') out = headingForm(out, map);
        else if (form === 'field') out = fieldForm(out, map);
        else if (form === 'beforePath') out = beforePathForm(out, open(index + 1), map);
        else if (form === 'afterPath') out = afterPathForm(out, open(index - 1), map);
        else out = wordForm(out, map);
      }
      return out;
    })
    .join('\n');
}
