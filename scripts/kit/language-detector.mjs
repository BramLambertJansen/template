// Language detector of `check:language` (spec english-conversion-tools, deel B; ADR 0116, criterion D1). It judges one
// text unit (a paragraph, comment, string, test name or file name) as Dutch or not. It first masks what is not prose:
// code spans, URLs, R-ids, AC and ADR ids, paths, identifiers (camelCase, snake_case, dotted names) and a parsed keyword
// at the start of the unit. The keywords come only from .kit/parser-keywords.json (readParserKeywords); this file holds
// no keyword list of its own (AC-19). The rest is scored word by word: function words that exist in only one of the two
// languages count fully, spelling patterns of unknown words count partly.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { AC_NR } from '../../rails/hooks/lib/ac-id.mjs';
import { CODESPAN } from './markdown.mjs';

export const PARSER_KEYWORDS = '.kit/parser-keywords.json';

export const LANGUAGE_WORDS = '.kit/language-words.json';

/**
 * The function-word lists from .kit/language-words.json, next to this kit (on the closed exception list of
 * `check:language`, so the detector source holds no Dutch). Read once; a missing or malformed file throws, never an
 * empty list that would silently judge nothing as Dutch.
 * @returns {{ dutch: Set<string>, english: Set<string> }}
 */
function loadWords() {
  const file = path.join(import.meta.dirname, '../..', LANGUAGE_WORDS);
  /** @type {unknown} */
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const list = (/** @type {string} */ key) => {
    const value = typeof data === 'object' && data !== null ? Reflect.get(data, key) : undefined;
    if (!Array.isArray(value) || value.length === 0 || !value.every((word) => typeof word === 'string'))
      throw new Error(`${LANGUAGE_WORDS}: "${key}" is not a non-empty list of words`);
    return new Set(value.map(String));
  };
  return { dutch: list('dutch'), english: list('english') };
}

/** Function words found only in Dutch, and only in English. */
const { dutch: DUTCH, english: ENGLISH } = loadWords();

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

// An AC id with its prefix (`AC_NR`, gebouwd-zonder-nummer/AC-30); `\b` keeps `n/AC-5bc` from reading as `n/AC-5b`.
const AC_ID = new RegExp(`\\b[a-z0-9-]+\\/${AC_NR}\\b`, 'g');

/** Masks everything that is not prose. @param {string} text */
function mask(text) {
  return text
    .replace(CODESPAN, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\bR-[A-Z]+-\d+\b/g, ' ')
    .replace(AC_ID, ' ')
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
 * Whether one text unit is English: the mirror of isDutch. A unit can be neither (too short, only code or names).
 * @param {string} text
 * @param {readonly string[]} keywords the parsed keywords (readParserKeywords)
 * @returns {boolean}
 */
export function isEnglish(text, keywords) {
  const { dutch, english } = score(mask(stripKeyword(text, keywords)));
  return english >= 1 && english > dutch;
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
