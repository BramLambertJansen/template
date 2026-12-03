// Language detector of `check:language` (spec english-conversion-tools, deel B; ADR 0116, criterion D1). It judges one
// text unit (a paragraph, comment, string, test name or file name) as Dutch or not. It first masks what is not prose:
// code spans, URLs, R-ids, AC and ADR ids, paths, identifiers (camelCase, snake_case, dotted names) and a parsed keyword
// at the start of the unit. The keywords come only from .kit/parser-keywords.json (readParserKeywords); this file holds
// no keyword list of its own (AC-19). The rest is scored word by word: function words that exist in only one of the two
// languages count fully, spelling patterns of unknown words count partly.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { CODESPAN } from './markdown.mjs';

export const PARSER_KEYWORDS = '.kit/parser-keywords.json';

/** Dutch words that are not English words (or are very rare in English text here). */
const DUTCH = new Set(
  (
    'de het een en van niet wordt worden werd werden zijn voor met op aan als dat die dit deze bij naar uit ook maar nog ' +
    'wel geen moet moeten mag mogen kan kunnen kunt heeft hebben hebt er om te tot door wat wie waar hoe zo dan al je jij ' +
    'wij ze zij hij ik uw ons onze hun zich zelf waarom wanneer omdat zodat terwijl tenzij nadat voordat sinds alleen ' +
    'elke ieder iedere alle meer minder eerst daarna nu hier daar toch weer nooit altijd soms ja nee zonder tussen onder ' +
    'boven tegen binnen buiten na vanaf welke welk zoals waarbij waarin waarop waarmee waarvan hierbij hierin hiervoor ' +
    'daarbij daarin daarom daarvoor daarmee dus bijvoorbeeld gaat gaan ga komt komen kom staat staan blijft blijven laat ' +
    'laten geeft geven zie zien gebruik gebruikt gebruiken maak maakt maken krijgt krijgen houdt zou zouden wil willen ' +
    'mee toe terug iets niets niemand iemand alles elk andere ander anders eigen nieuwe nieuw oude oud goed fout klaar ' +
    'leeg vast los zelfde dezelfde hetzelfde zelfs wordt zelf welke heel erg veel weinig twee drie vier vijf zes eerste ' +
    'tweede laatste volgende vorige keer regel regels bestand bestanden mappen lijst tekst melding meldingen fout ' +
    'fouten wijziging wijzigingen eigenaar controle controleert telt tellen staat zet zetten schrijft schrijven lees ' +
    'leest lezen draait draaien hoort horen betekent ofwel noch evenals pas juist echter verder daarnaast namelijk ' +
    'misschien waarschijnlijk zeker meestal vaak nergens overal ergens stap stappen gevallen geval rood groen'
  ).split(' '),
);

/** English words that are not Dutch words. */
const ENGLISH = new Set(
  (
    'the a an and to are was were be been being it its this that these those with for from by on at as not no only ' +
    'if then when which who what where how why but or so can cannot must should will would shall has have do does did ' +
    'done there their they them we you your our into than also each every any some more most after before until because ' +
    'while without between under here now again never always first same other others used uses use run runs file files ' +
    'returns return check checks keeps keep gets get set sets reads read writes write add adds added remove removes ' +
    'removed needs need make makes made takes take gives give found find names name lines line counts count changes ' +
    'change changed fails fail passes pass allows allow stays stay none just still already else both either such about ' +
    'through which whose whom one two three four five yet per own new old next last being does whether'
  ).split(' '),
);

const DUTCH_SPELLING = [
  /ij/,
  /aa/,
  /uu/,
  /oe(?!s$)/,
  /^sch/,
  /(?:heid|heden|lijk|lijke|lijkheid|tje|tjes|baar|bare|ische?|ering|eringen)$/,
  /^ge[a-z]{3,}(?:d|t|en)$/,
  /^(?:ver|be|ont|her)[a-z]{3,}(?:en|t|d)$/,
  /[éëïöüè]/,
];
const ENGLISH_SPELLING = [/th/, /^wh/, /(?:tion|tions|ly|ould|ness|ment|ments|ing|ings|ed)$/, /y/, /w$/, /c[eiy]/];

const MARKER = /^\s*(?:(?:[-*+]|\d+[.)]|>)\s+)*/;
const HEADING = /^#{1,6}\s+/;

/** @param {string} text @param {RegExp} pattern @returns {number} */
const hits = (text, pattern) => (pattern.test(text) ? 1 : 0);

/**
 * The literals of every entry of `<root>/.kit/parser-keywords.json`; read at every call, `[]` without a readable file.
 * @param {string} root
 * @returns {string[]}
 */
export function readParserKeywords(root) {
  const file = path.join(root, PARSER_KEYWORDS);
  if (!existsSync(file)) return [];
  try {
    /** @type {unknown} */
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (typeof data !== 'object' || data === null || !('entries' in data) || !Array.isArray(data.entries)) return [];
    return data.entries.flatMap((/** @type {unknown} */ entry) =>
      typeof entry === 'object' && entry !== null && 'literal' in entry && typeof entry.literal === 'string'
        ? [entry.literal]
        : [],
    );
  } catch {
    return [];
  }
}

/** Removes a parsed keyword at the start of the unit, after list, quote and heading markers. @param {string} text @param {readonly string[]} keywords */
function stripKeyword(text, keywords) {
  const afterMarker = text.replace(MARKER, '');
  const sorted = [...keywords].sort((a, b) => b.length - a.length);
  for (const candidate of [afterMarker, afterMarker.replace(HEADING, '')]) {
    const keyword = sorted.find((word) => word !== '' && candidate.startsWith(word));
    if (keyword !== undefined) return candidate.slice(keyword.length);
  }
  return text;
}

/** Masks everything that is not prose. @param {string} text */
function mask(text) {
  return text
    .replace(CODESPAN, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\bR-[A-Z]+-\d+\b/g, ' ')
    .replace(/\b[a-z0-9-]+\/AC-\d+\b/g, ' ')
    .replace(/\S*\/\S*/g, ' ')
    .replace(/\b\w+(?:\.\w+)+\b/g, ' ')
    .replace(/\b\w*_\w*\b/g, ' ')
    .replace(/\b[a-z]+[A-Z]\w*\b/g, ' ')
    .replace(/\b[A-Z][a-z]+[A-Z]\w*\b/g, ' ');
}

/** @param {string} text @returns {{ dutch: number, english: number }} */
function score(text) {
  let dutch = 0;
  let english = 0;
  for (const word of text.toLowerCase().match(/[\p{L}]+(?:'[\p{L}]+)?/gu) ?? []) {
    if (DUTCH.has(word)) dutch += ENGLISH.has(word) ? 0 : 1;
    else if (ENGLISH.has(word)) english += 1;
    else if (word.length >= 4) {
      dutch +=
        0.5 *
        Math.min(
          1,
          DUTCH_SPELLING.reduce((sum, pattern) => sum + hits(word, pattern), 0),
        );
      english +=
        0.5 *
        Math.min(
          1,
          ENGLISH_SPELLING.reduce((sum, pattern) => sum + hits(word, pattern), 0),
        );
    }
  }
  return { dutch, english };
}

/**
 * Whether one text unit is Dutch.
 * @param {string} text
 * @param {readonly string[]} keywords the parsed keywords (readParserKeywords)
 * @returns {boolean}
 */
export function isDutch(text, keywords) {
  const { dutch, english } = score(mask(stripKeyword(text, keywords)));
  return dutch >= 1 && dutch > english;
}

/**
 * The 1-based numbers of the Dutch lines of a text, each line one unit.
 * @param {string} text
 * @param {readonly string[]} keywords
 * @returns {number[]}
 */
export function dutchLines(text, keywords) {
  return text.split('\n').flatMap((line, index) => (line.trim() !== '' && isDutch(line, keywords) ? [index + 1] : []));
}
