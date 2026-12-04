// The words of docs/roadmap.md in Dutch and English (spec english-conversion-expand, deel E): headings, the fields
// `terug als:` and `aanleiding:`, `meting` in a trigger, `stand <date>`, `doorlopend` and the phase references. Every word
// comes from the shared table rails/hooks/lib/bilingual.mjs; this module only builds the patterns, so check-roadmap,
// roadmap-herijking and feiten-tekst read the same forms. A Dutch word keeps its current reading; an English word that
// is a common word gets a tighter anchor (decision D9).
import { alternation, canonical, conceptOf, escape } from '../../rails/hooks/lib/bilingual.mjs';

const NOT_WORD_BEFORE = '(?<![\\p{L}\\p{N}_])';
const NOT_WORD_AFTER = '(?![\\p{L}\\p{N}_])';
/**
 * The start of a line or of a list item, a checkbox (`[ ]`, `[x]`) included, with an optional `**` (the `field` form of
 * decision D15).
 */
const FIELD_START = '^[ \\t]*(?:(?:[-*]|\\d+\\.)[ \\t]+(?:\\[[ xX]\\][ \\t]+)?)?(?:\\*\\*)?';
const DATE = '20\\d\\d-\\d\\d-\\d\\d';

/** The Dutch and the English word of the pair whose Dutch word is `dutch`. @param {string} concept @param {string} dutch */
function namesOf(concept, dutch) {
  const found = conceptOf(concept).pairs.find(([nl]) => nl === dutch);
  if (found === undefined) throw new Error(`roadmap-words: "${dutch}" is no Dutch word of ${concept}`);
  return found;
}

/** The roadmap section a `## ` heading text names, as its Dutch heading; any other text unchanged. @param {string} text */
export function roadmapSection(text) {
  return canonical('roadmapHeading', text) ?? text;
}

/** Whether `line` is the `## ` heading `dutch` in either language, trailing whitespace allowed. @param {string} line @param {string} dutch */
export function isSectionHeading(line, dutch) {
  return new RegExp(`^## (?:${namesOf('roadmapHeading', dutch).map(escape).join('|')})\\s*$`).test(line);
}

/**
 * The text after a roadmap field (`terug als:`, `aanleiding:`) in an item, or undefined: the Dutch label anywhere in the
 * item, case ignored, as before; the English label only at the start of a line or list item (`trigger:` mid-sentence is
 * prose, D9). The value runs to the end of the item, whitespace collapsed.
 * @param {string} dutch the Dutch label @param {readonly string[]} lines the item's lines, the first after `- [ ] `
 */
export function fieldValue(dutch, lines) {
  const [nl, en] = namesOf('roadmapField', dutch);
  const flat = (/** @type {readonly string[]} */ parts) => parts.join(' ').replace(/\s+/g, ' ').trim();
  const anywhere = new RegExp(`${escape(nl)}(.*)$`, 'i').exec(flat(lines))?.[1];
  if (anywhere !== undefined) return anywhere;
  const start = new RegExp(`${FIELD_START}${escape(en)}(.*)$`, 'i');
  const index = lines.findIndex((line) => start.test(line));
  return index === -1 ? undefined : flat([start.exec(lines[index] ?? '')?.[1] ?? '', ...lines.slice(index + 1)]);
}

/** `meting`, `metrics` or the variant `metric` as a whole word, case ignored (a trigger that names a metric). */
export const METRIC = new RegExp(`${NOT_WORD_BEFORE}${alternation('triggerMetric')}${NOT_WORD_AFTER}`, 'iu');

const [STAND_NL, STAND_EN] = namesOf('datedState', 'stand');
const DUTCH_STATE = new RegExp(`\\b${escape(STAND_NL)} ${DATE}`, 'i');
// `as of` is common English: it is dated state prose only at the start of a line or list item, or right after a label
// such as `State:` (D9); `valid as of <date>` in a sentence is prose.
const ENGLISH_STATE = new RegExp(`${FIELD_START}(?:[\\p{L} ]+:(?:\\*\\*)?[ \\t]*)?${escape(STAND_EN)} ${DATE}`, 'iu');

/** Whether the line is dated state prose: `stand <date>` anywhere, or `as of <date>` as above. @param {string} line */
export function isDatedState(line) {
  return DUTCH_STATE.test(line) || ENGLISH_STATE.test(line);
}

/** `doorlopend` or `ongoing` as a whole word: an item without a phase. */
export const NO_PHASE = new RegExp(`${NOT_WORD_BEFORE}${alternation('noPhase')}${NOT_WORD_AFTER}`, 'u');

/**
 * Per language the phase reference patterns: `from` (`uit fase <n>` with an optional part, a provenance, not a phase),
 * `phase` (`fase <n>` with an optional `, stuk <n>`) and `part` (a bare `stuk <n>`, Dutch only: a bare `part <n>` is no
 * keyword). Both words of one reference come from the same language.
 */
export const PHASE_REFS = [0, 1].map((language) => {
  const [from, phase, part] = ['uit fase', 'fase', 'stuk'].map((nl) =>
    escape(namesOf('roadmapRef', nl)[language] ?? nl),
  );
  return {
    from: new RegExp(`\\b${from ?? ''} \\d\\b(?:,? ${part ?? ''} \\d+[a-z]?\\b)?`, 'g'),
    phase: new RegExp(`\\b${phase ?? ''} (\\d)\\b(?:,? ${part ?? ''} (\\d+[a-z]?))?`),
    part: language === 0 ? new RegExp(`\\b${part ?? ''} (\\d+[a-z]?)\\b`) : null,
  };
});

/**
 * A roadmap text with every English keyword of deel E written as its Dutch word (D2), so two lines that differ only by a
 * translated keyword compare equal: the phase references (`from phase <n>`, `phase <n>, part <n>`), `ongoing`,
 * `as of <date>`, `metrics`/`metric` and the field labels. Dutch text stays as it is.
 * @param {string} text @returns {string}
 */
export function canonicalRoadmapLine(text) {
  const [, partEn] = namesOf('roadmapRef', 'stuk');
  /** @param {string} dutch the Dutch head (`uit fase`, `fase`) of an English phase reference */
  const phaseRef = (dutch) => (/** @type {string} */ match) =>
    match.replace(/^\D+(?=\d)/, `${dutch} `).replace(new RegExp(`(,? )${escape(partEn)} `), '$1stuk ');
  const english = PHASE_REFS[1];
  let out = english === undefined ? text : text.replace(english.from, phaseRef('uit fase'));
  if (english !== undefined) out = out.replace(new RegExp(english.phase.source, 'g'), phaseRef('fase'));
  for (const [word, dutch] of englishWords(['noPhase', 'triggerMetric', 'roadmapField']))
    out = out.replace(new RegExp(`${NOT_WORD_BEFORE}${escape(word)}${NOT_WORD_AFTER}`, 'giu'), dutch);
  return out.replace(new RegExp(`${NOT_WORD_BEFORE}${escape(STAND_EN)} (${DATE})`, 'giu'), `${STAND_NL} $1`);
}

/**
 * Per concept each English word and variant with its Dutch word, longest English word first.
 * @param {readonly string[]} names @returns {[string, string][]}
 */
function englishWords(names) {
  /** @type {[string, string][]} */
  const words = [];
  for (const name of names) {
    const { pairs, variants = [] } = conceptOf(name);
    for (const [nl, en] of pairs) words.push([en, nl]);
    for (const [variant, en] of variants) words.push([variant, canonical(name, en) ?? en]);
  }
  return words.sort(([a], [b]) => b.length - a.length);
}

/** A roadmap id in a spec: `roadmap stuk <n>`, `roadmap part <n>` or `ST-<n>`. */
export const ROADMAP_ID = new RegExp(
  `\\broadmap (?:${namesOf('roadmapRef', 'stuk').map(escape).join('|')}) \\d+[a-z]*|\\bST-\\d+`,
  'i',
);

/**
 * The AC-39 errors of a roadmap: a `## ` heading in both languages at once, one per pair, none winning.
 * @param {string} file @param {readonly string[]} lines @returns {{ key: string, message: string }[]}
 */
export function bothHeadings(file, lines) {
  return conceptOf('roadmapHeading')
    .pairs.filter(([nl, en]) => lines.some((line) => isOnly(line, nl)) && lines.some((line) => isOnly(line, en)))
    .map(([nl, en]) => ({
      key: `roadmap:kop-dubbel:${nl}`,
      message: `${file}: heading "## ${nl}" and "## ${en}" both present`,
    }));
}

/** @param {string} line @param {string} word */
function isOnly(line, word) {
  return new RegExp(`^## ${escape(word)}\\s*$`).test(line);
}
