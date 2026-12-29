// G2 copy of the English conversion, phase 2 (spec english-conversion-expand, deel A, decision D3): a deterministic
// substitution of the parsed words of the shared word table (rails/hooks/lib/bilingual.mjs), not a machine translation
// of prose. A reader that compares a base with a head runs on a Dutch corpus and on its copy, and must give the same
// result (Randgevallen "Double run"). Each concept is substituted only in the position of its `form` (deel C, D15).
import { conceptOf, escape, longestFirst } from '../../rails/hooks/lib/bilingual.mjs';
import { CODESPAN } from './markdown.mjs';

/** @typedef {import('../../rails/hooks/lib/bilingual.mjs').Concept} Concept */
/** @typedef {Map<string, string>} Dictionary Dutch → English */

/** An opening or closing fence: up to three spaces, then three or more backticks or tildes (CommonMark). */
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
/** A backticked path: a code span without whitespace. */
const PATH = '`[^`\\s]+`';
const NOT_WORD_BEFORE = '(?<![\\p{L}\\p{N}_])';
const NOT_WORD_AFTER = '(?![\\p{L}\\p{N}_])';

/**
 * The dictionary key of a concept: its form, and for a `status` concept also its document kind (`status:spec`,
 * `status:adr`), so a spec word is never substituted in an ADR status line or the reverse. A `status` concept without a
 * document applies to both kinds.
 * @param {Concept} concept @returns {string[]}
 */
function keys({ form = 'word', document }) {
  if (form !== 'status') return [form];
  return document === undefined ? ['status:spec', 'status:adr'] : [`status:${document}`];
}

/**
 * Dutch → English per key (see `keys`); within a key the first concept that lists a Dutch word wins. A concept is a name
 * of the table or a concept object (a test passes its own); an unknown name throws.
 * @param {readonly (string | Concept)[]} concepts @returns {Map<string, Dictionary>}
 */
function dictionaries(concepts) {
  /** @type {Map<string, Dictionary>} */
  const forms = new Map();
  const entries = concepts
    .map((ref) => (typeof ref === 'string' ? conceptOf(ref) : ref))
    .flatMap((concept) =>
      keys(concept).flatMap((key) => concept.pairs.map((pair) => /** @type {const} */ ([key, pair]))),
    );
  for (const [key, [dutch, english]] of entries) {
    const map = forms.get(key) ?? new Map();
    forms.set(key, map);
    if (!map.has(dutch)) map.set(dutch, english);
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
 * The status line with its document kind: the first `status:` line in the front matter of a spec, or the first `Status:`
 * line in the first six lines of an ADR that opens with `# NNNN — `. Wherever `documentInfo`
 * (rails/hooks/lib/document-state.mjs) reads a status, it is this line; the first line is also the one `SPEC_STATUS` and
 * `ADR_STATUS` in rails/hooks/lib/ac-coverage.mjs read. Undefined if none.
 * @param {readonly string[]} lines @returns {{ index: number, document: string } | undefined}
 */
function statusLine(lines) {
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1);
    const index = end === -1 ? -1 : lines.slice(0, end).findIndex((line) => line.startsWith('status:'));
    return index === -1 ? undefined : { index, document: 'spec' };
  }
  if (!/^# \d{4} — /.test(lines[0] ?? '')) return undefined;
  const index = lines.slice(0, 6).findIndex((line) => line.startsWith('Status:'));
  return index === -1 ? undefined : { index, document: 'adr' };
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
 * Only inside a roadmap reference: `fase <n>`, `fase <n>, stuk <n>` and `uit fase <n>` (with an optional `, stuk <n>`),
 * and `roadmap stuk <n>`; a bare `stuk <n>` stays Dutch, as it has no English form (deel E, AC-15).
 * @param {string} line @param {Dictionary} map
 */
function roadmapRefForm(line, map) {
  /** @param {string} word */
  const to = (word) => english(map, word);
  const source = `(uit fase|fase)( \\d+)(?:(,? )stuk( \\d+[a-z]?))?`;
  const one = new RegExp(`^${source}$`);
  /** @param {string} ref */
  const copied = (ref) => {
    const [, phase = '', n = '', comma = '', part] = one.exec(ref) ?? [];
    return `${to(phase)}${n}${part === undefined ? '' : `${comma}${to('stuk')}${part}`}`;
  };
  return line
    .replace(new RegExp(`${NOT_WORD_BEFORE}${source}${NOT_WORD_AFTER}`, 'gu'), copied)
    .replace(/\broadmap stuk( \d+[a-z]*)/g, (_all, n) => `roadmap ${to('stuk')}${String(n)}`);
}

/** A sentence boundary as without-prompt.mjs reads it: `;`, a full stop, `!` or `?` before whitespace, or a blank line. */
const SENTENCE_END = /;|[.!?](?=\s)|\n[ \t]*\n/g;

/** The regex source of a Dutch word or phrase, any run of whitespace between its words. @param {string} word */
const spaced = (word) => word.split(' ').map(escape).join('\\s+');

/**
 * The English word in the case of the found Dutch word (all capitals, a capital first, or as listed), with the last run
 * of whitespace of the found phrase in the last gap, so a claim wrapped over two lines stays wrapped.
 * @param {Dictionary} map @param {string} found
 */
function claimWord(map, found) {
  const dutch = [...map.keys()].find((key) => new RegExp(`^${spaced(key)}$`, 'iu').test(found)) ?? found;
  const parts = english(map, dutch).split(' ');
  const gap = found.match(/\s+/g)?.at(-1) ?? ' ';
  const word = parts.length > 1 ? `${parts.slice(0, -1).join(' ')}${gap}${parts.at(-1) ?? ''}` : (parts[0] ?? found);
  if (found === found.toUpperCase() && found !== found.toLowerCase()) return word.toUpperCase();
  return /^\p{Lu}/u.test(found) ? `${word.charAt(0).toUpperCase()}${word.slice(1)}` : word;
}

/**
 * The text ranges of the claim sentences: sentences that hold the claim phrase (the first Dutch word of the map) outside
 * code spans. `masked` is the text with fenced lines and code spans blanked to spaces, so offsets stay the same.
 * @param {string} masked @param {Dictionary} map @returns {{ start: number, end: number }[]}
 */
function claimSentences(masked, map) {
  const phrase = [...map.keys()][0] ?? '';
  // The boundaries of without-prompt.mjs: a hyphen also joins words (`zonder-prompt` is no claim).
  const claim = new RegExp(`(?<![\\p{L}\\p{N}_-])${spaced(phrase)}(?![\\p{L}\\p{N}_-])`, 'iu');
  const ends = [...masked.matchAll(SENTENCE_END)].map((match) => match.index + match[0].length);
  return [0, ...ends]
    .map((start, index) => ({ start, end: ends[index] ?? masked.length }))
    .filter(({ start, end }) => claim.test(masked.slice(start, end)));
}

/**
 * The `claim` form (deel J): the words of the map in the claim sentences of the text, outside fenced code and code spans,
 * in any case, a phrase also across one line break.
 * @param {readonly string[]} lines @param {readonly boolean[]} fenced @param {Dictionary} map @returns {string[]}
 */
function claimForm(lines, fenced, map) {
  const text = lines.join('\n');
  const blank = (/** @type {string} */ part) => part.replaceAll(/[^\n]/g, ' ');
  const masked = lines
    .map((line, index) => (fenced[index] === true ? blank(line) : line))
    .join('\n')
    .replaceAll(CODESPAN, blank);
  const pattern = new RegExp(
    `${NOT_WORD_BEFORE}(?:${longestFirst(map.keys()).map(spaced).join('|')})${NOT_WORD_AFTER}`,
    'giu',
  );
  let out = '';
  let at = 0;
  for (const { start, end } of claimSentences(masked, map)) {
    for (const match of masked.slice(start, end).matchAll(pattern)) {
      const from = start + match.index;
      const found = text.slice(from, from + match[0].length);
      // Only where the masked text is the text itself: never across a code span or fenced code.
      if (found !== match[0]) continue;
      out += text.slice(at, from) + claimWord(map, found);
      at = from + found.length;
    }
  }
  return (out + text.slice(at)).split('\n');
}

/**
 * `text` with every Dutch word of the given concepts replaced by its English word in the position of the concept's form,
 * outside fenced code, longest first; a word inside a longer word is left. Idempotent. An unknown concept throws.
 * @param {string} text @param {readonly (string | Concept)[]} concepts @returns {string}
 */
export function g2Copy(text, concepts) {
  const forms = dictionaries(concepts);
  if ([...forms.values()].every((map) => map.size === 0)) return text;
  // CRLF text as `documentInfo` reads it (it normalises CRLF), written back with its own line endings.
  const eol = text.includes('\r\n') && !/(?<!\r)\n/.test(text) ? '\r\n' : '\n';
  const lines = text.split(eol);
  const fenced = fencedLines(lines);
  const status = statusLine(lines);
  /** @param {number} index */
  const open = (index) => (fenced[index] === false ? lines[index] : undefined);
  const copied = lines.map((line, index) => {
    if (fenced[index] === true) return line;
    let out = line;
    for (const [form, map] of forms) {
      if (map.size === 0 || form === 'claim') continue;
      if (form.startsWith('status:'))
        out = form === `status:${status?.document}` && index === status?.index ? statusForm(out, map) : out;
      else if (form === 'heading') out = headingForm(out, map);
      else if (form === 'field') out = fieldForm(out, map);
      else if (form === 'beforePath') out = beforePathForm(out, open(index + 1), map);
      else if (form === 'afterPath') out = afterPathForm(out, open(index - 1), map);
      else if (form === 'roadmapRef') out = roadmapRefForm(out, map);
      else out = wordForm(out, map);
    }
    return out;
  });
  const claim = forms.get('claim');
  return (claim === undefined || claim.size === 0 ? copied : claimForm(copied, fenced, claim)).join(eol);
}
