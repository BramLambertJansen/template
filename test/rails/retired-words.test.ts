// english-conversion-contract/AC-4: every word pair that the word table held before phase 9, each in the place where
// its reader reads it. The English word gives the result written by hand; the Dutch word gives what `xyzzy` gives in that
// place. The command-line words are AC-7 (test/scripts/retired-flags.test.ts); the list is test/support/retired-words.ts.
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { targetProblem } from '../../scripts/kit/norms.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { CLI_WORDS, VARIANTS, WORD_PAIRS, type Pair } from '../support/retired-words.ts';
import { DOCUMENT_PROBES, type Probe } from './retired-words-documents.ts';
import { dutchEvidenceLine, INPUT_PROBES } from './retired-words-inputs.ts';

const PROBES: ReadonlyMap<string, Probe> = new Map([...DOCUMENT_PROBES, ...INPUT_PROBES]);
const keyOf = ([concept, , english]: Pair): string => `${concept}/${english}`;

/** Concepts that no reader has any more: their words have no place, so the new list may not hold the Dutch one. */
const NO_READER = new Set([
  'roadmapHeading',
  'roadmapField',
  'triggerMetric',
  'roadmapRef',
  'noPhase',
  'datedState',
  'firstOwnPr',
  'readmeHeading',
  'shadowKey',
  'shadowThresholdKey',
  'shadowKind',
]);
/** Read in Dutch on base rows of the list of dropped norms only (D8): AC-17 proves the Dutch side. */
const HISTORY = new Set(['dropped/dropped:']);

const PROBED = WORD_PAIRS.filter((pair) => !NO_READER.has(pair[0]) && !HISTORY.has(keyOf(pair)));
const GONE = WORD_PAIRS.filter(([concept]) => NO_READER.has(concept));

const unknownFor = (dutch: string): string => {
  if (dutch.endsWith(':')) return 'xyzzy:';
  return dutch.startsWith('(') ? '(xyzzy)' : 'xyzzy';
};
/** A result without the word it was given, so two words with the same treatment compare equal. */
const without = (result: unknown, word: string): string => JSON.stringify(result ?? null).replaceAll(word, '§');

/** Per concept of the new list every word its readers accept. */
async function newList(): Promise<Map<string, string[]>> {
  const found: unknown = await import(path.join(import.meta.dirname, '../../rails/hooks/lib/parsed-words.mjs'));
  const module = unsafeCast<{ WORDS: object; readWords: (concept: string) => string[] }>(
    found,
    'parsed-words.mjs exports WORDS and readWords',
  );
  return new Map(Object.keys(module.WORDS).map((concept) => [concept, module.readWords(concept)]));
}

describe('english-conversion-contract/AC-4: the frozen list is complete', () => {
  test('english-conversion-contract/AC-4: every pair with a reader has a case, and no case is without a pair', () => {
    expect(WORD_PAIRS.length).toBe(144);
    expect(new Set(WORD_PAIRS.map(([concept, dutch]) => `${concept}/${dutch}`)).size).toBe(WORD_PAIRS.length);
    expect(PROBED.map(keyOf).filter((key) => !PROBES.has(key))).toStrictEqual([]);
    expect([...PROBES.keys()].filter((key) => !PROBED.map(keyOf).includes(key))).toStrictEqual([]);
  });

  test('english-conversion-contract/AC-4: parsed-words.mjs holds no word that has no case here', async () => {
    const list = await newList();
    const known = new Set([
      ...WORD_PAIRS.map(([, , english]) => english),
      ...VARIANTS.map(([, word]) => word),
      ...CLI_WORDS.map(({ english }) => english),
    ]);
    expect(list.size).toBeGreaterThan(0);
    const unknown = [...list].flatMap(([concept, words]) =>
      words.filter((word) => !known.has(word)).map((word) => `${concept}: word "${word}" has no case`),
    );
    expect(unknown).toStrictEqual([]);
  });
});

describe('english-conversion-contract/AC-4: the English word gives its result, the Dutch word that of xyzzy', () => {
  test.each(PROBED.map((pair) => [keyOf(pair), pair[1], pair] as const))(
    'english-conversion-contract/AC-4: %s is read in English',
    async (key, _dutch, [, , english]) => {
      const probe = PROBES.get(key);
      expect(probe, `no case for ${key}`).toBeDefined();
      expect(await probe?.read(english), `the English word "${english}"`).toStrictEqual(probe?.expected);
    },
  );

  test.each(PROBED.map((pair) => [keyOf(pair), pair[1], pair] as const))(
    'english-conversion-contract/AC-4: %s: the Dutch word "%s" is as unknown as xyzzy',
    async (key, dutch, [, , english]) => {
      const probe = PROBES.get(key);
      const unknown = unknownFor(dutch);
      const nonsense = without(await probe?.read(unknown), unknown);
      // The probe must see a known word, or two unknown answers would pass as equal.
      const known = without(await probe?.read(english), english);
      if (english !== 'free') expect(known, `the probe cannot tell "${english}" from "${unknown}"`).not.toBe(nonsense);
      expect(without(await probe?.read(dutch), dutch), `the Dutch word "${dutch}" against "${unknown}"`).toBe(nonsense);
    },
  );
});

describe('english-conversion-contract/AC-4: a whole Dutch report line', () => {
  test('english-conversion-contract/AC-4: the line "Runnerbewijs: … groen op <sha>" is no runner evidence', () => {
    expect(dutchEvidenceLine(), 'the Dutch line "Runnerbewijs: … groen op"').toBe(false);
  });
});

describe('english-conversion-contract/AC-4: dropped, read in English for a new row', () => {
  test('english-conversion-contract/AC-4: dropped/dropped: is a target with a reason', () => {
    const stand = { defined: new Set<string>(), chain: new Map<string, string>() };
    expect(targetProblem('dropped: one two three', stand)).toBeNull();
    expect(targetProblem('xyzzy: one two three', stand)).not.toBeNull();
  });
});

describe('english-conversion-contract/AC-4: a word without a reader is not in the new list', () => {
  test('english-conversion-contract/AC-4: the pairs without a reader are the frozen ones', () => {
    expect(GONE.length).toBe(27);
    expect(new Set(GONE.map(([concept]) => concept))).toStrictEqual(NO_READER);
  });

  test.each(GONE)('english-conversion-contract/AC-4: %s does not read the Dutch word "%s"', async (_concept, dutch) => {
    const list = await newList();
    const holders = [...list].filter(([, words]) => words.includes(dutch)).map(([concept]) => concept);
    // `name` and `kind` are English words that another concept may hold; a Dutch word of this list may not be there.
    expect(holders, `the Dutch word "${dutch}" is still read`).toStrictEqual([]);
  });
});
