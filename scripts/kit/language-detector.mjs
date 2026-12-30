// Language detector of `check:language` (spec english-conversion-contract, AC-19 and AC-20). It judges one
// text unit (a paragraph, comment, string, test name or file name) as Dutch or not. It first masks what is not prose:
// code spans, URLs, R-ids, AC and ADR ids, spec names, command-line options, paths and identifiers (camelCase,
// snake_case, dotted names). The rest is
// scored word by word: function words that exist in only one of the two languages count fully, spelling patterns of
// unknown words count partly.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { AC_NR } from '../../rails/hooks/lib/ac-id.mjs';
import { CODESPAN } from './markdown.mjs';

const LANGUAGE_WORDS = '.kit/language-words.json';

/** @returns {Record<string, unknown>} */
function languageWords() {
  /** @type {unknown} */
  const data = JSON.parse(readFileSync(path.join(import.meta.dirname, '../..', LANGUAGE_WORDS), 'utf8'));
  return typeof data === 'object' && data !== null ? { ...data } : {};
}

/**
 * One list of .kit/language-words.json, next to this kit (on the closed exception list of `check:language`, so the
 * detector source holds no Dutch), in lower case. A missing or malformed file or list throws, never an empty list that
 * would silently judge nothing as Dutch.
 * @param {string} key
 * @returns {Set<string>}
 */
export function wordList(key) {
  const value = languageWords()[key];
  if (!Array.isArray(value) || value.length === 0 || !value.every((word) => typeof word === 'string'))
    throw new Error(`${LANGUAGE_WORDS}: "${key}" is not a non-empty list of words`);
  return new Set(value.map((word) => String(word).toLowerCase()));
}

/** The names of one file that keep their Dutch word, from the same list. @param {string} file @returns {string[]} */
export function keptNames(file) {
  /** @type {unknown} */
  const names = Reflect.get(Object(languageWords()['keptNames']), file);
  return Array.isArray(names) ? names.map(String) : [];
}

/** Function words found only in Dutch, and only in English. */
const DUTCH = wordList('dutch');
const ENGLISH = wordList('english');
/** Content words that Dutch texts of this repository used: a second opinion for `--units`, apart from the score. */
const RECALL = wordList('recall');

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

/** @param {string} text @param {RegExp} pattern @returns {number} */
const hits = (text, pattern) => (pattern.test(text) ? 1 : 0);

// An AC id with its prefix (`AC_NR`, gebouwd-zonder-nummer/AC-30); `\b` keeps `n/AC-5bc` from reading as `n/AC-5b`.
const AC_ID = new RegExp(`\\b[a-z0-9-]+\\/${AC_NR}\\b`, 'g');

/** Masks everything that is not prose. @param {string} text */
function mask(text) {
  return text
    .replace(CODESPAN, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\bR-[A-Z]+-\d+\b/g, ' ')
    .replace(AC_ID, ' ')
    .replace(/\bspec [a-z0-9]+(?:-[a-z0-9]+)+/g, ' ')
    .replace(/\bnamespace: \S+/g, ' ')
    .replace(/(?<=^|\s)--[a-z][a-z-]*(?=\s|$)/g, ' ')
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
 * @returns {boolean}
 */
export function isDutch(text) {
  const { dutch, english } = score(mask(text));
  return dutch >= 1 && dutch > english;
}

/**
 * Whether one text unit is English: the mirror of isDutch. A unit can be neither (too short, only code or names).
 * @param {string} text
 * @returns {boolean}
 */
export function isEnglish(text) {
  const { dutch, english } = score(mask(text));
  return english >= 1 && english > dutch;
}

/**
 * The 1-based numbers of the Dutch lines of a text, each line one unit.
 * @param {string} text
 * @returns {number[]}
 */
export function dutchLines(text) {
  return text.split('\n').flatMap((line, index) => (line.trim() !== '' && isDutch(line) ? [index + 1] : []));
}

/** Whether a text holds one of the words of the list `recall`, also inside a name. @param {string} text */
export function hasRecallWord(text) {
  const words = text.replaceAll(/\\[a-zA-Z]/g, ' ').replaceAll(/(\p{Ll})(\p{Lu})/gu, '$1 $2');
  return (words.match(/\p{L}{2,}/gu) ?? []).some((word) => RECALL.has(word.toLowerCase()));
}
