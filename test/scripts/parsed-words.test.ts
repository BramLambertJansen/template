// english-conversion-contract/AC-27: `canonical` of the word list `rails/hooks/lib/parsed-words.mjs`.
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

interface ParsedWords {
  canonical: (concept: string, word: string) => string | undefined;
}

const words = async (): Promise<ParsedWords> => {
  const file = path.join(import.meta.dirname, '../../rails/hooks/lib/parsed-words.mjs');
  return unsafeCast<ParsedWords>(await import(file), 'module of the build');
};

describe('english-conversion-contract/AC-27: canonical', () => {
  test.each([
    ['specStatus', 'proposed'],
    ['specStatus', 'approved'],
    ['specStatus', 'withdrawn'],
    ['adrStatus', 'accepted'],
    ['adrStatus', 'superseded by'],
    ['lessonKind', 'Missed error'],
  ])('english-conversion-contract/AC-27: a word of %s gives itself: %s', async (concept, word) => {
    const { canonical } = await words();
    expect(canonical(concept, word)).toBe(word);
  });

  test('english-conversion-contract/AC-27: a variant gives the main word', async () => {
    const { canonical } = await words();
    expect(canonical('triggerMetric', 'metric')).toBe('metrics');
  });

  test.each([
    ['a word of another concept', 'specStatus', 'accepted'],
    ['another case', 'specStatus', 'Approved'],
    ['an empty text', 'specStatus', ''],
    ['the old Dutch word', 'specStatus', 'goedgekeurd'],
    ['the old Dutch word of a variant concept', 'triggerMetric', 'meting'],
  ])('english-conversion-contract/AC-27: %s gives nothing', async (_case, concept, word) => {
    const { canonical } = await words();
    expect(canonical(concept, word), `word "${word}" of ${concept}`).toBeUndefined();
  });

  test('english-conversion-contract/AC-27: an unknown concept throws and names it', async () => {
    const { canonical } = await words();
    expect(() => canonical('noSuchConcept', 'approved')).toThrow(/noSuchConcept/);
  });
});
