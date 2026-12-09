// Strict channel `bilingual-table` of the English conversion, phase 2 (spec english-conversion-expand, deel A; ADR 0116).
// Every pair of the shared word table rails/hooks/lib/bilingual.mjs has a row in docs/glossary.md (P4); within a
// concept no word appears twice, no pair has the same Dutch and English, a `form` is known and a `status` concept names
// its document kind (deel C), a variant names the English word of a pair (deel E), a boolean the Dutch flag of a
// cli-flag pair (deel G); a concept with a `kind` has a `both` entry
// of that kind in .kit/rename-map.json per pair, and every `both` entry of a tied kind is in a concept (C1). Only in the
// template: elsewhere the channel returns nothing.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DOCUMENTS, FORMS, WORDS } from '../../rails/hooks/lib/bilingual.mjs';
import { bare, GLOSSARY, glossaryRows, wholeWord } from './glossary.mjs';
import { readRenameMap } from './rename-map.mjs';
import { inTemplate } from './template-release.mjs';

/** The rename-map kinds a concept may name (spec english-conversion-expand, Datawijzigingen). */
export const TIED_KINDS = Object.freeze(['config-key', 'config-value', 'cli-flag', 'subcommand', 'cli-value', 'label']);

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {import('../../rails/hooks/lib/bilingual.mjs').Concept} Concept */
/** @typedef {Readonly<Record<string, Concept>>} Words */

/** @param {string} key @param {string} message @returns {Violation} */
const violation = (key, message) => ({ key: `bilingual-table:${key}`, message: `bilingual table: ${message}` });

/**
 * The items of a glossary cell: split on ` / ` and `, ` outside code spans, each without backticks (AC-32).
 * @param {string} cell @returns {string[]}
 */
export function cellItems(cell) {
  /** @type {string[]} */
  const items = [];
  let current = '';
  let inCode = false;
  for (let index = 0; index < cell.length; index += 1) {
    const char = cell[index] ?? '';
    if (char === '`') inCode = !inCode;
    const separator = cell.startsWith(' / ', index) ? 3 : cell.startsWith(', ', index) ? 2 : 0;
    if (!inCode && separator > 0) {
      items.push(current);
      current = '';
      index += separator - 1;
    } else current += char;
  }
  return [...items, current].map(bare);
}

/**
 * A glossary row ties a pair: when both cells split into the same number of items, the Dutch word must be in item i of
 * the Dutch cell and the English word in item i of the English cell; otherwise each word anywhere in its cell (AC-32).
 * @param {{ dutch: string, english: string }} row @param {string} dutch @param {string} english
 */
function ties(row, dutch, english) {
  const [left, right] = [cellItems(row.dutch), cellItems(row.english)];
  if (left.length > 1 && left.length === right.length)
    return left.some((item, i) => wholeWord(dutch).test(item) && wholeWord(english).test(right[i] ?? ''));
  return wholeWord(dutch).test(bare(row.dutch)) && wholeWord(english).test(bare(row.english));
}

/**
 * A pair has a glossary row whose Dutch cell holds the Dutch word and whose English cell the English word.
 * @param {string} root @param {Words} words @returns {Violation[]}
 */
function glossaryViolations(root, words) {
  const file = path.join(root, GLOSSARY);
  const rows = existsSync(file) ? glossaryRows(readFileSync(file, 'utf8')) : [];
  /** @param {string} dutch @param {string} english */
  const tied = (dutch, english) => rows.some((row) => ties(row, dutch, english));
  return Object.entries(words).flatMap(([name, { pairs }]) =>
    pairs
      .filter(([dutch, english]) => !tied(dutch, english))
      .map(([dutch, english]) =>
        violation(`glossary:${name}:${dutch}`, `${name} pair "${dutch}" / "${english}" has no row in ${GLOSSARY}`),
      ),
  );
}

/**
 * A word twice in one concept, Dutch and English sides together; a pair with the same Dutch and English counts once
 * and is reported as such.
 * @param {Words} words @returns {Violation[]}
 */
function shapeViolations(words) {
  return Object.entries(words).flatMap(([name, { pairs }]) => {
    /** @type {Map<string, number>} */
    const count = new Map();
    for (const word of pairs.flatMap((pair) => [...new Set(pair)])) count.set(word, (count.get(word) ?? 0) + 1);
    const twice = [...count]
      .filter(([, times]) => times > 1)
      .map(([word]) => violation(`twice:${name}:${word}`, `${name} has "${word}" twice`));
    const same = pairs
      .filter(([dutch, english]) => dutch === english)
      .map(([word]) => violation(`same:${name}:${word}`, `${name} pair "${word}" has the same Dutch and English`));
    return [...twice, ...same];
  });
}

/**
 * A concept's `form` is one of FORMS (deel C, D15); a `status` concept names a document kind of DOCUMENTS, and only a
 * `status` concept names one (a copy substitutes a status word only in the status line of its own kind).
 * @param {Words} words @returns {Violation[]}
 */
function formViolations(words) {
  return Object.entries(words).flatMap(([name, { form, document }]) => {
    if (form !== undefined && !FORMS.includes(form))
      return [violation(`form:${name}`, `${name} has unknown form "${String(form)}"`)];
    if (form === 'status') {
      if (document === undefined)
        return [violation(`document:${name}`, `${name} has form "status" but has no document`)];
      if (!DOCUMENTS.includes(document))
        return [violation(`document:${name}`, `${name} has form "status" but unknown document "${document}"`)];
    }
    if (form !== 'status' && document !== undefined)
      return [violation(`document:${name}`, `${name} has document "${document}" but form is not "status"`)];
    return [];
  });
}

/**
 * A variant names the English word of a pair of its own concept (deel E, AC-41); it needs no glossary row.
 * @param {Words} words @returns {Violation[]}
 */
function variantViolations(words) {
  return Object.entries(words).flatMap(([name, { pairs, variants = [] }]) =>
    variants
      .filter(([, english]) => !pairs.some(([, word]) => word === english))
      .map(([variant, english]) =>
        violation(`variant:${name}:${variant}`, `${name} variant "${variant}" has no pair with English "${english}"`),
      ),
  );
}

/**
 * A boolean names the Dutch word of a pair of its own concept, and only a `cli-flag` concept names one (deel G, D23).
 * @param {Words} words @returns {Violation[]}
 */
function booleanViolations(words) {
  return Object.entries(words).flatMap(([name, { pairs, kind, booleans = [] }]) =>
    booleans
      .filter((flag) => kind !== 'cli-flag' || !pairs.some(([dutch]) => dutch === flag))
      .map((flag) =>
        violation(`boolean:${name}:${flag}`, `${name} boolean "${flag}" is not a Dutch flag of a cli-flag pair`),
      ),
  );
}

/**
 * Each pair of a concept with a `kind` has a `both` entry of that kind (old Dutch, new English); each `both` entry of a
 * tied kind is a pair of a concept with that kind.
 * @param {string} root @param {Words} words @returns {Violation[]}
 */
function renameMapViolations(root, words) {
  const map = readRenameMap(root);
  const both = 'error' in map ? [] : map.entries.filter((e) => e.state === 'both' && TIED_KINDS.includes(e.kind));
  /** @param {string | undefined} kind @param {string} dutch @param {string} english */
  const entry = (kind, dutch, english) => both.some((e) => e.kind === kind && e.old === dutch && e.new === english);
  const missing = Object.entries(words).flatMap(([name, { pairs, kind }]) =>
    kind === undefined
      ? []
      : pairs
          .filter(([dutch, english]) => !entry(kind, dutch, english))
          .map(([dutch, english]) =>
            violation(
              `rename-map:${name}:${dutch}`,
              `${name} pair "${dutch}" / "${english}" has no rename map entry of kind ${kind} in state both`,
            ),
          ),
  );
  const concepts = Object.values(words);
  const orphans = both
    .filter(
      (e) =>
        !concepts.some(({ pairs, kind }) => kind === e.kind && pairs.some(([d, en]) => d === e.old && en === e.new)),
    )
    .map((e) =>
      violation(`orphan:${e.kind}:${e.old}`, `rename map entry ${e.kind} ${e.old} in state both is in no concept`),
    );
  return [...missing, ...orphans];
}

/**
 * The violations of the table against the glossary and the rename map under `root`. `words` defaults to the committed
 * table, so a test can pass a wrong one.
 * @param {string} root @param {Words} [words]
 * @returns {Violation[]}
 */
export function bilingualTableViolations(root, words = WORDS) {
  if (!inTemplate(root)) return [];
  return [
    ...glossaryViolations(root, words),
    ...shapeViolations(words),
    ...formViolations(words),
    ...variantViolations(words),
    ...booleanViolations(words),
    ...renameMapViolations(root, words),
  ];
}

if (import.meta.main) {
  console.error('✗ bilingual-table: run through pnpm ratchet (strict channel).');
  process.exitCode = 1;
}
