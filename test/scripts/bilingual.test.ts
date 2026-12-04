// Tests for deel A of docs/template/specs/english-conversion-expand.md: the shared word table (AC-1) and its strict
// channel `bilingual-table` (AC-2).
//
// API pinned here:
//   canonical(concept, word)        the Dutch word for a Dutch or English word of the concept, compared exactly; else undefined.
//   alternation(concept)            regex group source of every word of the concept, escaped, longest first, no anchors.
//   Both throw on an unknown concept.
//   bilingualTableViolations(root, words) Violation[] = { key, message }, key non-empty and unique per violation.
//   A pair is tied to a glossary row when its Dutch word and its English word each occur as a whole word in the Dutch and
//   the English cell of one row; a concept with a `kind` has a rename-map entry per pair (old = Dutch, new = English,
//   state both).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { alternation, canonical, WORDS } from '../../rails/hooks/lib/bilingual.mjs';
import { bilingualTableViolations } from '../../scripts/kit/bilingual-table.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { GATES_APP, GATES_TEMPLATE } from '../rails/schaduw-kit.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');

type Concept = (typeof WORDS)[string];
type Words = Record<string, Concept>;
interface MapEntry {
  kind: string;
  old: string;
  new: string;
  state: string;
}

// Dutch test data lives in fixtures, never inline (spec english-conversion-expand, test data rule).
const FIXTURES = path.join(import.meta.dirname, 'fixtures/english-conversion/expand');
const json = (name: string): unknown => JSON.parse(readFileSync(path.join(FIXTURES, name), 'utf8'));

type Pair = [string, string];
type Row = [string, string];
type Entry = [string, string, string];
interface Pairs {
  specStatus: Pair[];
  adrStatus: Pair[];
  sharedEnglish: { word: string; specStatus: string; adrStatus: string };
  otherConceptWords: { specStatus: string[]; adrStatus: string[] };
  caseVariants: { specStatus: string[]; adrStatus: string[] };
  multiWord: [string, string];
  partialWords: string[];
  otherConceptSentences: { specStatus: string[]; adrStatus: string[] };
}
const PAIRS = unsafeCast<Pairs>(json('pairs.json'), 'parsed JSON fixture');
const SPEC_PAIRS = PAIRS.specStatus;
const ADR_PAIRS = PAIRS.adrStatus;

const wholeWord = (name: string): RegExp =>
  new RegExp(`(?<![\\p{L}\\p{N}_])${alternation(name)}(?![\\p{L}\\p{N}_])`, 'u');

describe('english-conversion-expand/AC-1: canonical and alternation', () => {
  test.each([
    ['specStatus', SPEC_PAIRS],
    ['adrStatus', ADR_PAIRS],
  ])('english-conversion-expand/AC-1: canonical on every word of %s returns the Dutch word', (name, pairs) => {
    for (const [dutch, english] of pairs) {
      expect(canonical(name, dutch), `${name} Dutch ${dutch}`).toBe(dutch);
      expect(canonical(name, english), `${name} English ${english}`).toBe(dutch);
    }
  });

  test('english-conversion-expand/AC-1: a word shared by two concepts maps per concept', () => {
    const { word, specStatus, adrStatus } = PAIRS.sharedEnglish;
    expect(canonical('specStatus', word)).toBe(specStatus);
    expect(canonical('adrStatus', word)).toBe(adrStatus);
  });

  test('english-conversion-expand/AC-1: the words of another concept give undefined', () => {
    for (const word of PAIRS.otherConceptWords.specStatus) expect(canonical('specStatus', word), word).toBeUndefined();
    for (const word of PAIRS.otherConceptWords.adrStatus) expect(canonical('adrStatus', word), word).toBeUndefined();
  });

  test('english-conversion-expand/AC-1: an unlisted case variant gives undefined', () => {
    for (const word of PAIRS.caseVariants.specStatus) expect(canonical('specStatus', word), word).toBeUndefined();
    for (const word of PAIRS.caseVariants.adrStatus) expect(canonical('adrStatus', word), word).toBeUndefined();
  });

  test('english-conversion-expand/AC-1: an empty string gives undefined', () => {
    expect(canonical('specStatus', '')).toBeUndefined();
    expect(canonical('adrStatus', '')).toBeUndefined();
  });

  test.each([
    ['specStatus', SPEC_PAIRS],
    ['adrStatus', ADR_PAIRS],
  ])('english-conversion-expand/AC-1: alternation(%s) matches each word as a whole', (name, pairs) => {
    const source = alternation(name);
    const exact = new RegExp(`^${source}$`, 'u');
    for (const word of pairs.flat()) {
      expect(exact.test(word), `${name}: ${word}`).toBe(true);
      expect(wholeWord(name).exec(`is ${word}.`)?.[0], `${name}: ${word} in a sentence`).toBe(word);
    }
  });

  test.each(['specStatus', 'adrStatus'])(
    'english-conversion-expand/AC-1: alternation(%s) is a non-capturing group with the words longest first',
    (name) => {
      const source = alternation(name);
      expect(source.startsWith('(?:')).toBe(true);
      expect(source.endsWith(')')).toBe(true);
      const parts = source.slice(3, -1).split('|');
      const words = WORDS[name]?.pairs.flat() ?? [];
      expect([...parts].sort()).toEqual([...new Set(words)].sort());
      for (let i = 1; i < parts.length; i++) {
        expect(
          parts[i - 1]?.length,
          `${name}: part ${String(i)} is not longer than the one before`,
        ).toBeGreaterThanOrEqual(parts[i]?.length ?? 0);
      }
    },
  );

  test('english-conversion-expand/AC-1: alternation adds no case variant', () => {
    for (const word of PAIRS.caseVariants.specStatus) expect(wholeWord('specStatus').exec(word), word).toBeNull();
    for (const word of PAIRS.caseVariants.adrStatus) expect(wholeWord('adrStatus').exec(word), word).toBeNull();
    const [variant] = PAIRS.caseVariants.specStatus;
    expect(new RegExp(alternation('specStatus'), 'u').test(variant ?? '')).toBe(false);
  });

  test('english-conversion-expand/AC-1: alternation matches a multi-word word as a whole', () => {
    const [dutch, english] = PAIRS.multiWord;
    expect(wholeWord('adrStatus').exec(dutch)?.[0]).toBe(ADR_PAIRS[2]?.[0]);
    expect(wholeWord('adrStatus').exec(english)?.[0]).toBe(ADR_PAIRS[2]?.[1]);
  });

  test.each(PAIRS.partialWords)(
    'english-conversion-expand/AC-1: alternation(specStatus) does not match %s as a whole word',
    (word) => {
      expect(wholeWord('specStatus').exec(word)).toBeNull();
    },
  );

  test('english-conversion-expand/AC-1: alternation does not match the words of another concept', () => {
    for (const word of PAIRS.otherConceptSentences.specStatus)
      expect(wholeWord('specStatus').exec(word), word).toBeNull();
    for (const word of PAIRS.otherConceptSentences.adrStatus)
      expect(wholeWord('adrStatus').exec(word), word).toBeNull();
  });

  test('english-conversion-expand/AC-1: an unknown concept throws for both functions', () => {
    expect(() => canonical('nope', SPEC_PAIRS[0]?.[0] ?? '')).toThrow();
    expect(() => alternation('nope')).toThrow();
  });
});

const tmp: string[] = [];
afterEach(() => {
  for (const dir of tmp.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Setup {
  glossary: string;
  entries: MapEntry[];
  gates?: string;
}

function repo(setup: Setup): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'bilingual-'));
  tmp.push(dir);
  mkdirSync(path.join(dir, '.claude'), { recursive: true });
  mkdirSync(path.join(dir, '.kit'), { recursive: true });
  mkdirSync(path.join(dir, 'docs'), { recursive: true });
  writeFileSync(path.join(dir, '.claude/gates.json'), setup.gates ?? GATES_TEMPLATE);
  writeFileSync(path.join(dir, 'docs/glossary.md'), setup.glossary);
  writeFileSync(path.join(dir, '.kit/rename-map.json'), JSON.stringify({ version: 1, entries: setup.entries }));
  return dir;
}

const GLOSSARY_HEAD = readFileSync(path.join(FIXTURES, 'glossary-head.md'), 'utf8');
const glossary = (...rows: Row[]): string =>
  GLOSSARY_HEAD + rows.map(([dutch, english]) => `| ${dutch} | ${english} |\n`).join('');

const entry = ([kind, old, next]: Entry, state = 'both'): MapEntry => ({ kind, old, new: next, state });

interface Cases {
  tied: { words: Words; wordsWithoutKind: Words; rows: Row[]; plainRows: Row[]; entries: Entry[] };
  unrelatedRows: Row[];
  longerWordRows: Row[];
  redRows: [string, Row[]][];
  wrongEntries: [string, Entry, string][];
  strayEntry: Entry;
  notRedEntries: [string, Entry, string][];
  messages: { noRow: string; noEntry: string; wordTwice: string; stray: string; eachDefect: string[] };
  wordTwice: Defect;
  englishTwice: Defect;
  englishIsDutch: Defect;
  same: Defect;
  eachDefect: Defect & { entries: Entry[] };
}
interface Defect {
  words: Words;
  rows: Row[];
  entries?: Entry[];
}
const CASES = unsafeCast<Cases>(json('table-cases.json'), 'parsed JSON fixture');

const tied = CASES.tied.words;
const tiedGlossary = glossary(...CASES.tied.rows);
const tiedEntries = CASES.tied.entries.map((e) => entry(e));
const { noRow: NO_ROW, noEntry: NO_ENTRY } = CASES.messages;

const messages = (root: string, words: Words): string[] => bilingualTableViolations(root, words).map((v) => v.message);
const defectRepo = (defect: Defect): string =>
  repo({ glossary: glossary(...defect.rows), entries: (defect.entries ?? []).map((e) => entry(e)) });

describe('english-conversion-expand/AC-2: strict channel bilingual-table', () => {
  test('english-conversion-expand/AC-2: a table with every tie in place is green', () => {
    const root = repo({ glossary: tiedGlossary, entries: tiedEntries });
    expect(bilingualTableViolations(root, tied)).toEqual([]);
  });

  test('english-conversion-expand/AC-2: a pair without a glossary row is red', () => {
    const root = repo({ glossary: glossary(...CASES.unrelatedRows), entries: tiedEntries });
    expect(messages(root, tied)).toEqual([NO_ROW]);
  });

  test('english-conversion-expand/AC-2: a pair whose words are only part of longer glossary words is red', () => {
    const root = repo({ glossary: glossary(...CASES.longerWordRows), entries: tiedEntries });
    expect(messages(root, tied)).toContain(NO_ROW);
  });

  test.each(CASES.redRows)('english-conversion-expand/AC-2: %s is red', (_name, rows) => {
    const root = repo({ glossary: glossary(...rows), entries: tiedEntries });
    expect(messages(root, tied)).toContain(NO_ROW);
  });

  test('english-conversion-expand/AC-2: plain Dutch and English cells tie a pair', () => {
    const root = repo({ glossary: glossary(...CASES.tied.plainRows), entries: tiedEntries });
    expect(bilingualTableViolations(root, tied)).toEqual([]);
  });

  test('english-conversion-expand/AC-2: a word twice in one concept is red', () => {
    const { wordTwice } = CASES;
    expect(messages(defectRepo(wordTwice), wordTwice.words)).toContain(CASES.messages.wordTwice);
  });

  test('english-conversion-expand/AC-2: the same English word in two pairs of one concept is red', () => {
    const { englishTwice } = CASES;
    expect(messages(defectRepo(englishTwice), englishTwice.words)).toContain('bilingual table: cfg has "x" twice');
  });

  test('english-conversion-expand/AC-2: an English word that equals a Dutch word of the concept is red', () => {
    const { englishIsDutch } = CASES;
    expect(messages(defectRepo(englishIsDutch), englishIsDutch.words)).toContain(
      'bilingual table: cfg has "beta" twice',
    );
  });

  test('english-conversion-expand/AC-2: a pair with the same Dutch and English is red', () => {
    const { same } = CASES;
    expect(messages(defectRepo(same), same.words)).toContain(
      'bilingual table: cfg pair "status" has the same Dutch and English',
    );
  });

  test('english-conversion-expand/AC-2: a pair of a concept with a kind and no rename map entry is red', () => {
    const root = repo({ glossary: tiedGlossary, entries: [] });
    expect(messages(root, tied)).toEqual([NO_ENTRY]);
  });

  test.each(CASES.wrongEntries)(
    'english-conversion-expand/AC-2: a rename map entry with %s does not tie the pair',
    (_name, wrong, state) => {
      const root = repo({ glossary: tiedGlossary, entries: [entry(wrong, state)] });
      expect(messages(root, tied)).toContain(NO_ENTRY);
    },
  );

  test('english-conversion-expand/AC-2: a concept without a kind needs no rename map entry', () => {
    const root = repo({ glossary: tiedGlossary, entries: [] });
    expect(bilingualTableViolations(root, CASES.tied.wordsWithoutKind)).toEqual([]);
  });

  test('english-conversion-expand/AC-2: a both entry of a tied kind that is in no concept is red', () => {
    const root = repo({ glossary: tiedGlossary, entries: [...tiedEntries, entry(CASES.strayEntry)] });
    expect(messages(root, tied)).toEqual([CASES.messages.stray]);
  });

  test.each(CASES.notRedEntries)('english-conversion-expand/AC-2: %s is not red', (_name, other, state) => {
    const root = repo({ glossary: tiedGlossary, entries: [...tiedEntries, entry(other, state)] });
    expect(bilingualTableViolations(root, tied)).toEqual([]);
  });

  test('english-conversion-expand/AC-2: each defect has its own message and key', () => {
    const { eachDefect } = CASES;
    const found = bilingualTableViolations(defectRepo(eachDefect), eachDefect.words);
    const texts = found.map((v) => v.message);
    expect(texts).toEqual(expect.arrayContaining(CASES.messages.eachDefect));
    const keys = found.map((v) => v.key);
    expect(keys.every((key) => key !== '')).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(texts).size).toBe(texts.length);
  });

  test('english-conversion-expand/AC-2: the committed table is green in the committed repository', () => {
    expect(bilingualTableViolations(ROOT)).toEqual([]);
  });

  test('english-conversion-expand/AC-2: outside the template the channel returns nothing', () => {
    const root = repo({ glossary: glossary(...CASES.unrelatedRows), entries: [], gates: GATES_APP });
    expect(bilingualTableViolations(root, tied)).toEqual([]);
  });

  test('english-conversion-expand/AC-2: in a bare directory the channel returns nothing', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'bilingual-bare-'));
    tmp.push(dir);
    expect(bilingualTableViolations(dir, tied)).toEqual([]);
  });
});
