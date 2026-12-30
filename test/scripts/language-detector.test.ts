// Tests for docs/template/specs/english-conversion-contract.md: the language detector (AC-19, AC-20). The API is pinned in the header of check-language-kit.ts. Dutch test data lives only in the fixtures under
// test/scripts/fixtures/language/.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import {
  LANGUAGE,
  ROOT,
  cleanup,
  corpusLines,
  languageJson,
  loadCheckLanguage,
  loadDetector,
  readJson,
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
interface LabelledSample {
  commit: string;
  units: { id: string; source: string; kind: string; text: string; dutch: boolean }[];
}

const corpusFiles = (dir: string): string[] =>
  readdirSync(path.join(LANGUAGE, dir))
    .filter((name) => name.endsWith('.txt'))
    .toSorted();

describe('english-conversion-contract/AC-19: corpus', () => {
  test('english-conversion-contract/AC-19: the corpus has dutch, english and mixed parts with files in each', () => {
    expect(corpusFiles('dutch').length).toBeGreaterThanOrEqual(3);
    expect(corpusFiles('english').length).toBeGreaterThanOrEqual(3);
    expect(corpusFiles('mixed').length).toBeGreaterThanOrEqual(2);
  });

  test('english-conversion-contract/AC-19: every unit in dutch/ is Dutch', async () => {
    const detector = await loadDetector();
    const missed = corpusFiles('dutch').flatMap((file) =>
      corpusLines('dutch', file)
        .filter((unit) => !detector.isDutch(unit))
        .map((unit) => `${file}: ${unit}`),
    );
    expect(missed, 'Dutch units the detector called not Dutch').toEqual([]);
  });

  test('english-conversion-contract/AC-19: no unit in english/ is Dutch', async () => {
    const detector = await loadDetector();
    const flagged = corpusFiles('english').flatMap((file) =>
      corpusLines('english', file)
        .filter((unit) => detector.isDutch(unit))
        .map((unit) => `${file}: ${unit}`),
    );
    expect(flagged, 'English units the detector called Dutch').toEqual([]);
  });

  test('english-conversion-contract/AC-19: each Dutch line in mixed/ is found once with its own line number', async () => {
    const detector = await loadDetector();
    const expected = unsafeCast<Record<string, number[]>>(languageJson('mixed/expected.json'), 'fixture shape');
    expect(Object.keys(expected).length).toBeGreaterThanOrEqual(2);
    for (const [file, lines] of Object.entries(expected)) {
      const text = readFileSync(path.join(LANGUAGE, 'mixed', file), 'utf8');
      expect(detector.dutchLines(text), `Dutch line numbers of mixed/${file}`).toEqual(lines);
    }
  });
});

describe('english-conversion-contract/AC-19: language variant pairs (lesson #402)', () => {
  const pairs = unsafeCast<Pair[]>(languageJson('pairs.json'), 'fixture shape');

  test('english-conversion-contract/AC-19: the pair fixture covers a compound, a conjugation, capitals and both diacritic forms', () => {
    const variants = new Set(pairs.map((pair) => pair.variant));
    for (const variant of ['compound', 'conjugation', 'capitals', 'diacritics', 'without-diacritics'])
      expect(variants.has(variant), `pairs.json has no ${variant} pair`).toBe(true);
  });

  test('english-conversion-contract/AC-19: the Dutch variant is found and the English variant passes, for every pair', async () => {
    const detector = await loadDetector();
    const dutchMissed = pairs.filter((pair) => !detector.isDutch(pair.dutch)).map((pair) => pair.dutch);
    const englishFlagged = pairs.filter((pair) => detector.isDutch(pair.english)).map((pair) => pair.english);
    expect(dutchMissed, 'Dutch variants not found').toEqual([]);
    expect(englishFlagged, 'English variants flagged').toEqual([]);
  });
});

describe('english-conversion-contract/AC-19: masking', () => {
  const masking = unsafeCast<Masking>(languageJson('masking.json'), 'fixture shape');

  test('english-conversion-contract/AC-19: Dutch only inside a code span, path, identifier, R-id or URL is not Dutch', async () => {
    const detector = await loadDetector();
    const masked = new Set(masking.notDutch.map((item) => item.masked));
    for (const kind of ['code span', 'path', 'identifier', 'R-id', 'URL'])
      expect(masked.has(kind), `masking.json has no ${kind} case`).toBe(true);
    const flagged = masking.notDutch
      .filter((item) => detector.isDutch(item.unit))
      .map((item) => `${item.masked}: ${item.unit}`);
    expect(flagged, 'English units flagged as Dutch').toEqual([]);
  });

  test('english-conversion-contract/AC-19: a Dutch sentence around the same masked item is Dutch', async () => {
    const detector = await loadDetector();
    const missed = masking.dutchAround
      .filter((item) => !detector.isDutch(item.unit))
      .map((item) => `${item.around}: ${item.unit}`);
    expect(missed, 'Dutch sentences the detector missed').toEqual([]);
  });
});

describe('english-conversion-contract/AC-19: the detector source and its word lists', () => {
  test('english-conversion-contract/AC-19: the detector source holds no unit judged Dutch and .kit/language-words.json holds the lists', async () => {
    const detector = await loadDetector();
    const checker = await loadCheckLanguage();
    const file = 'scripts/kit/language-detector.mjs';
    const dutch = checker
      .extractUnits(file, readFileSync(path.join(ROOT, file), 'utf8'))
      .filter((unit) => detector.isDutch(unit.text));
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
});

describe('english-conversion-contract/AC-19: the names that stay Dutch', () => {
  // A new entry lets a Dutch name through in its file, so the list is written out here (spec, rule 3).
  test('english-conversion-contract/AC-19: keptNames holds exactly five names, each for its own file', () => {
    const list: unknown = JSON.parse(readFileSync(path.join(ROOT, '.kit/language-words.json'), 'utf8'));
    expect(Reflect.get(Object(list), 'keptNames')).toStrictEqual({
      'src/core/web/account/types.ts': ['ingesteld', 'gewijzigd', 'sessie'],
      'src/core/api/dev/seed-accounts.ts': ['SEED_DEMO_WACHTWOORD'],
      'src/web/features/layout/shell-example.ts': ['schil'],
    });
  });
});

describe('english-conversion-contract/AC-20: labelled sample', () => {
  test('english-conversion-contract/AC-20: the sample has 200 real units with both labels', () => {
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

  test('english-conversion-contract/AC-20: precision is at least 0.98 and recall at least 0.95', async () => {
    const detector = await loadDetector();
    const sample = unsafeCast<LabelledSample>(languageJson('labelled-sample.json'), 'fixture shape');
    let truePositive = 0;
    let falsePositive = 0;
    let falseNegative = 0;
    const wrong: string[] = [];
    for (const unit of sample.units) {
      const found = detector.isDutch(unit.text);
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

describe('english-conversion-contract/AC-19: isEnglish mirrors isDutch', () => {
  const pairs = unsafeCast<Pair[]>(languageJson('pairs.json'), 'fixture shape');

  test('the English variant of every pair is English and the Dutch variant is not', async () => {
    const { isEnglish } = await import('../../scripts/kit/language-detector.mjs');
    expect(pairs.filter((pair) => !isEnglish(pair.english)).map((pair) => pair.english)).toEqual([]);
    expect(pairs.filter((pair) => isEnglish(pair.dutch)).map((pair) => pair.dutch)).toEqual([]);
  });

  test('an English sentence is English; a bare code span, a one-word unit and a unit with neither language are not', async () => {
    const { isEnglish } = await import('../../scripts/kit/language-detector.mjs');
    expect(isEnglish('The gate now checks every change in the folder.')).toBe(true);
    expect(isEnglish('`docs/`')).toBe(false);
    expect(isEnglish('Changelog')).toBe(false);
    expect(isEnglish('- aangepast')).toBe(false);
  });
});
