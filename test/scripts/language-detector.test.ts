// Tests for deel B of docs/template/specs/english-conversion-tools.md: the language detector (AC-3, AC-4, AC-5, AC-19,
// AC-20). The API is pinned in the header of check-language-kit.ts. Dutch test data lives only in the fixtures under
// test/scripts/fixtures/english-conversion/ (spec "Rules for every part").
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import {
  HAND_LIST,
  KEYWORDS_FILE,
  LANGUAGE,
  ROOT,
  cleanup,
  corpusLines,
  keywordRoot,
  languageJson,
  loadCheckLanguage,
  loadDetector,
  readJson,
  tempDir,
  type KeywordEntry,
  type KeywordFile,
} from './check-language-kit.ts';

afterEach(cleanup);

interface Pair {
  variant: string;
  dutch: string;
  english: string;
}
interface Masking {
  notDutch: { masked: string; unit: string }[];
  dutchAround: { around: string; unit: string }[];
}
interface KeywordCases {
  keywordA: string;
  unitA: string;
  keywordB: string;
  unitB: string;
}
interface LabelledSample {
  commit: string;
  units: { id: string; source: string; kind: string; text: string; dutch: boolean }[];
}

const handList = unsafeCast<KeywordFile>(readJson(HAND_LIST), 'fixture shape is fixed');
const entry = (literal: string): KeywordEntry => ({ literal, file: 'scripts/kit/example.mjs', class: 'document' });

/** The parsed keywords as the detector reads them from a root that holds the frozen hand list. */
async function handListKeywords(): Promise<string[]> {
  const detector = await loadDetector();
  return detector.readParserKeywords(keywordRoot(handList.entries));
}

const corpusFiles = (dir: string): string[] =>
  readdirSync(path.join(LANGUAGE, dir))
    .filter((name) => name.endsWith('.txt'))
    .toSorted();

describe('english-conversion-tools/AC-3: corpus', () => {
  test('english-conversion-tools/AC-3: the corpus has dutch, english and mixed parts with files in each', () => {
    expect(corpusFiles('dutch').length).toBeGreaterThanOrEqual(3);
    expect(corpusFiles('english').length).toBeGreaterThanOrEqual(3);
    expect(corpusFiles('mixed').length).toBeGreaterThanOrEqual(2);
  });

  test('english-conversion-tools/AC-3: every unit in dutch/ is Dutch', async () => {
    const detector = await loadDetector();
    const keywords = await handListKeywords();
    const missed = corpusFiles('dutch').flatMap((file) =>
      corpusLines('dutch', file)
        .filter((unit) => !detector.isDutch(unit, keywords))
        .map((unit) => `${file}: ${unit}`),
    );
    expect(missed, 'Dutch units the detector called not Dutch').toEqual([]);
  });

  test('english-conversion-tools/AC-3: no unit in english/ is Dutch', async () => {
    const detector = await loadDetector();
    const keywords = await handListKeywords();
    const flagged = corpusFiles('english').flatMap((file) =>
      corpusLines('english', file)
        .filter((unit) => detector.isDutch(unit, keywords))
        .map((unit) => `${file}: ${unit}`),
    );
    expect(flagged, 'English units the detector called Dutch').toEqual([]);
  });

  test('english-conversion-tools/AC-3: each Dutch line in mixed/ is found once with its own line number', async () => {
    const detector = await loadDetector();
    const keywords = await handListKeywords();
    const expected = unsafeCast<Record<string, number[]>>(languageJson('mixed/expected.json'), 'fixture shape');
    expect(Object.keys(expected).length).toBeGreaterThanOrEqual(2);
    for (const [file, lines] of Object.entries(expected)) {
      const text = readFileSync(path.join(LANGUAGE, 'mixed', file), 'utf8');
      expect(detector.dutchLines(text, keywords), `Dutch line numbers of mixed/${file}`).toEqual(lines);
    }
  });
});

describe('english-conversion-tools/AC-4: language variant pairs (lesson #402)', () => {
  const pairs = unsafeCast<Pair[]>(languageJson('pairs.json'), 'fixture shape');

  test('english-conversion-tools/AC-4: the pair fixture covers a compound, a conjugation, capitals and both diacritic forms', () => {
    const variants = new Set(pairs.map((pair) => pair.variant));
    for (const variant of ['compound', 'conjugation', 'capitals', 'diacritics', 'without-diacritics'])
      expect(variants.has(variant), `pairs.json has no ${variant} pair`).toBe(true);
  });

  test('english-conversion-tools/AC-4: the Dutch variant is found and the English variant passes, for every pair', async () => {
    const detector = await loadDetector();
    const keywords = await handListKeywords();
    const dutchMissed = pairs.filter((pair) => !detector.isDutch(pair.dutch, keywords)).map((pair) => pair.dutch);
    const englishFlagged = pairs.filter((pair) => detector.isDutch(pair.english, keywords)).map((pair) => pair.english);
    expect(dutchMissed, 'Dutch variants not found').toEqual([]);
    expect(englishFlagged, 'English variants flagged').toEqual([]);
  });
});

describe('english-conversion-tools/AC-5: masking', () => {
  const masking = unsafeCast<Masking>(languageJson('masking.json'), 'fixture shape');

  test('english-conversion-tools/AC-5: Dutch only inside a code span, path, identifier, R-id, URL or anchored keyword is not Dutch', async () => {
    const detector = await loadDetector();
    const keywords = await handListKeywords();
    const masked = new Set(masking.notDutch.map((item) => item.masked));
    for (const kind of ['code span', 'path', 'identifier', 'R-id', 'URL', 'keyword'])
      expect(masked.has(kind), `masking.json has no ${kind} case`).toBe(true);
    const flagged = masking.notDutch
      .filter((item) => detector.isDutch(item.unit, keywords))
      .map((item) => `${item.masked}: ${item.unit}`);
    expect(flagged, 'English units flagged as Dutch').toEqual([]);
  });

  test('english-conversion-tools/AC-5: a Dutch sentence around the same masked item is Dutch', async () => {
    const detector = await loadDetector();
    const keywords = await handListKeywords();
    const missed = masking.dutchAround
      .filter((item) => !detector.isDutch(item.unit, keywords))
      .map((item) => `${item.around}: ${item.unit}`);
    expect(missed, 'Dutch sentences the detector missed').toEqual([]);
  });
});

describe('english-conversion-tools/AC-19: parsed keywords come from .kit/parser-keywords.json', () => {
  const cases = unsafeCast<KeywordCases>(languageJson('keyword-cases.json'), 'fixture shape');

  test('english-conversion-tools/AC-19: readParserKeywords returns the literals of the file it reads', async () => {
    const detector = await loadDetector();
    const root = keywordRoot([entry(cases.keywordA), entry(cases.keywordB)]);
    expect(detector.readParserKeywords(root).toSorted()).toEqual([cases.keywordA, cases.keywordB].toSorted());
  });

  test.each([
    ['a missing file', undefined],
    ['text that is not JSON', '{ not json'],
    ['a JSON array', '[]'],
    ['an object without entries', '{ "version": 1 }'],
    ['entries that is not an array', '{ "version": 1, "entries": "x" }'],
  ])('english-conversion-tools/AC-19: readParserKeywords returns [] for %s', async (_name, content) => {
    const detector = await loadDetector();
    const root = tempDir('keywords-bad-');
    if (content !== undefined) {
      mkdirSync(path.join(root, path.dirname(KEYWORDS_FILE)), { recursive: true });
      writeFileSync(path.join(root, KEYWORDS_FILE), content);
    }
    expect(detector.readParserKeywords(root)).toEqual([]);
  });

  test('english-conversion-tools/AC-19: a keyword added to the fixture is masked and one removed is no longer masked', async () => {
    const detector = await loadDetector();
    const root = keywordRoot([entry(cases.keywordA)]);
    // Only keyword A is listed: its unit is masked, the unit of keyword B is judged as written.
    let keywords = detector.readParserKeywords(root);
    expect(detector.isDutch(cases.unitA, keywords), 'listed keyword A masks its unit').toBe(false);
    expect(detector.isDutch(cases.unitB, keywords), 'unlisted keyword B stays visible').toBe(true);
    // Rewrite the same file: keyword A removed, keyword B added.
    const file = path.join(root, KEYWORDS_FILE);
    const rewrite = (entries: KeywordEntry[]): string => `${JSON.stringify({ version: 1, entries })}\n`;
    writeFileSync(file, rewrite([entry(cases.keywordB)]));
    keywords = detector.readParserKeywords(root);
    expect(detector.isDutch(cases.unitA, keywords), 'removed keyword A is no longer masked').toBe(true);
    expect(detector.isDutch(cases.unitB, keywords), 'added keyword B is masked').toBe(false);
    writeFileSync(file, rewrite([entry(cases.keywordA), entry(cases.keywordB)]));
    keywords = detector.readParserKeywords(root);
    expect(detector.isDutch(cases.unitA, keywords)).toBe(false);
    expect(detector.isDutch(cases.unitB, keywords)).toBe(false);
  });

  test('english-conversion-tools/AC-19: the detector source holds none of the parsed keywords of the hand list', () => {
    const file = path.join(ROOT, 'scripts/kit/language-detector.mjs');
    expect(existsSync(file), 'scripts/kit/language-detector.mjs does not exist yet').toBe(true);
    const source = readFileSync(file, 'utf8');
    // Literals that cannot be an ordinary word of a vocabulary: they carry punctuation or are several words.
    const markers = [...new Set(handList.entries.map((item) => item.literal))].filter((literal) =>
      /[:#(<]|\s/.test(literal),
    );
    expect(markers.length).toBeGreaterThan(10);
    expect(
      markers.filter((literal) => source.includes(literal)),
      'keyword literals found in the detector source',
    ).toEqual([]);
  });

  test('english-conversion-tools/AC-19: the frozen hand list has one entry per literal and file with a known source class', () => {
    expect(handList.version).toBe(1);
    const classes = new Set(['document', 'github', 'report', 'config', 'cli']);
    expect(handList.entries.length).toBeGreaterThan(50);
    expect(handList.entries.filter((item) => !classes.has(item.class))).toEqual([]);
    const keys = handList.entries.map((item) => `${item.literal}\u0000${item.file}`);
    expect(new Set(keys).size, 'duplicate literal and file pair').toBe(keys.length);
    for (const literal of ['Toets:', 'Status:', 'Herzien:', 'n.v.t.', '## Leerpunt', '## Bevindingen'])
      expect(
        handList.entries.some((item) => item.literal === literal),
        `${literal} is missing from the hand list`,
      ).toBe(true);
  });

  test('english-conversion-tools/AC-19: the detector source holds no unit judged Dutch and .kit/language-words.json holds the lists', async () => {
    const detector = await loadDetector();
    const checker = await loadCheckLanguage();
    const file = 'scripts/kit/language-detector.mjs';
    const keywords = detector.readParserKeywords(ROOT);
    const dutch = checker
      .extractUnits(file, readFileSync(path.join(ROOT, file), 'utf8'))
      .filter((unit) => detector.isDutch(unit.text, keywords));
    expect(dutch.map((unit) => `${String(unit.line)}: ${unit.text}`)).toEqual([]);
    const words = unsafeCast<Record<string, unknown>>(
      readJson(path.join(ROOT, '.kit/language-words.json')),
      'file shape',
    );
    expect(words['version']).toBe(1);
    for (const list of ['dutch', 'english'])
      expect(
        Array.isArray(words[list]) && words[list].length > 0 && words[list].every((word) => typeof word === 'string'),
        `${list} must be a non-empty string array`,
      ).toBe(true);
  });

  // GEWIJZIGD (english-conversion-tools/AC-19): deel F regenerates the file from the parsers (owner decision 2026-12-03); nothing of the hand list may disappear except the five literals no parser holds as written. AC-tekst klopt: the AC already allows later parts to add and remove entries. Deel H of english-conversion-expand (AC-21) reads `Beginstand:` and `Criterium:` again through the shared word table, so they are listed again. Phase 6 part L (spec english-conversion-strings, K1) drops `## Bevindingen` because the stop message now names the English heading and the reader takes the Dutch heading from the word table.
  test('english-conversion-tools/AC-19: the committed .kit/parser-keywords.json covers the frozen hand list', () => {
    const committed = path.join(ROOT, KEYWORDS_FILE);
    expect(existsSync(committed), `${KEYWORDS_FILE} is not committed yet`).toBe(true);
    const actual = unsafeCast<KeywordFile>(readJson(committed), 'committed file');
    // CHANGED (spec leerpunt-bewijs-weg, owner decision 2026-12-22): the parser of the evidence section is removed with the
    // lesson-evidence job, so the literals only it held are dropped. AC text holds.
    const evidenceSection = [
      '## Leerpunt',
      'geen test:',
      'meting:',
      'baseline:',
      'geen baseline:',
      '### Scenario',
      'Beginstand:',
      'Criterium:',
    ];
    // CHANGED (old-app-route-removed, ADR 0133): only `app-init.mjs` read these two headings of the README.
    const appInit = ['# App-template', '## Nieuwe app starten'];
    const dropped = ['Was:', 'Prompt:', 'zonder <a>/3, met <b>/3', '## Bevindingen', ...evidenceSection, ...appInit];
    const actualLiterals = new Set(actual.entries.map((item) => item.literal));
    const handLiterals = [...new Set(handList.entries.map((item) => item.literal))];
    expect(actual.version).toBe(1);
    expect(handLiterals.filter((literal) => !actualLiterals.has(literal) && !dropped.includes(literal))).toEqual([]);
    expect(dropped.filter((literal) => actualLiterals.has(literal))).toEqual([]);
  });
});

describe('english-conversion-tools/AC-20: labelled sample', () => {
  test('english-conversion-tools/AC-20: the sample has 200 real units with both labels', () => {
    const sample = unsafeCast<LabelledSample>(languageJson('labelled-sample.json'), 'fixture shape');
    expect(sample.units).toHaveLength(200);
    expect(sample.units.filter((unit) => unit.dutch).length).toBeGreaterThanOrEqual(80);
    expect(sample.units.filter((unit) => !unit.dutch).length).toBeGreaterThanOrEqual(80);
    expect(new Set(sample.units.map((unit) => unit.id)).size).toBe(200);
    for (const root of ['src/', 'scripts/', 'docs/', '.github/'])
      expect(
        sample.units.some((unit) => unit.source.startsWith(root)),
        `no unit from ${root}`,
      ).toBe(true);
  });

  test('english-conversion-tools/AC-20: precision is at least 0.98 and recall at least 0.95', async () => {
    const detector = await loadDetector();
    const keywords = await handListKeywords();
    const sample = unsafeCast<LabelledSample>(languageJson('labelled-sample.json'), 'fixture shape');
    let truePositive = 0;
    let falsePositive = 0;
    let falseNegative = 0;
    const wrong: string[] = [];
    for (const unit of sample.units) {
      const found = detector.isDutch(unit.text, keywords);
      if (found && unit.dutch) truePositive += 1;
      else if (found) {
        falsePositive += 1;
        wrong.push(`false positive ${unit.id} ${unit.source}: ${unit.text}`);
      } else if (unit.dutch) {
        falseNegative += 1;
        wrong.push(`false negative ${unit.id} ${unit.source}: ${unit.text}`);
      }
    }
    const precision = truePositive / Math.max(1, truePositive + falsePositive);
    const recall = truePositive / Math.max(1, truePositive + falseNegative);
    console.log(`language detector: precision ${precision.toFixed(3)}, recall ${recall.toFixed(3)}`);
    expect(precision, `precision; mistakes:\n${wrong.join('\n')}`).toBeGreaterThanOrEqual(0.98);
    expect(recall, `recall; mistakes:\n${wrong.join('\n')}`).toBeGreaterThanOrEqual(0.95);
  });
});

describe('english-conversion-docs/AC-2: isEnglish mirrors isDutch', () => {
  const pairs = unsafeCast<Pair[]>(languageJson('pairs.json'), 'fixture shape');

  // english-conversion-docs/AC-2
  test('the English variant of every pair is English and the Dutch variant is not', async () => {
    const keywords = await handListKeywords();
    const { isEnglish } = await import('../../scripts/kit/language-detector.mjs');
    expect(pairs.filter((pair) => !isEnglish(pair.english, keywords)).map((pair) => pair.english)).toEqual([]);
    expect(pairs.filter((pair) => isEnglish(pair.dutch, keywords)).map((pair) => pair.dutch)).toEqual([]);
  });

  // english-conversion-docs/AC-2
  test('an English sentence is English; a bare code span, a one-word unit and a unit with neither language are not', async () => {
    const keywords = await handListKeywords();
    const { isEnglish } = await import('../../scripts/kit/language-detector.mjs');
    expect(isEnglish('The gate now checks every change in the folder.', keywords)).toBe(true);
    expect(isEnglish('`docs/`', keywords)).toBe(false);
    expect(isEnglish('Changelog', keywords)).toBe(false);
    expect(isEnglish('- aangepast', keywords)).toBe(false);
  });
});
