// Tests for deel A of docs/template/specs/english-conversion-expand.md: the G2 copy (AC-3).
//   g2Copy(text, concepts)   text with every whole-word Dutch word of the concepts outside fenced code replaced by its
//                            English word, longest first; idempotent; an unknown concept throws.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { longestFirst, WORDS } from '../../rails/hooks/lib/bilingual.mjs';
import { g2Copy as g2CopyWithForms } from '../../scripts/kit/g2-copy.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

// GEWIJZIGD (english-conversion-expand/AC-32): specStatus and adrStatus carry form 'status' from deel C on (D15), so the
// AC-3 cases run on formless copies of them; AC-3 describes a concept without form. An unknown name passes through and throws.
const g2Copy = (text: string, names: readonly string[]): string =>
  g2CopyWithForms(
    text,
    unsafeCast<string[]>(
      names.map((name) => {
        const concept = Object.entries(WORDS).find(([key]) => key === name)?.[1];
        return concept === undefined ? name : { pairs: concept.pairs };
      }),
      'g2Copy takes concept objects from deel C on',
    ),
  );

// Dutch test data lives in fixtures, never inline (spec english-conversion-expand, test data rule).
const FIXTURES = path.join(import.meta.dirname, 'fixtures/english-conversion/expand');
const text = (name: string): string => readFileSync(path.join(FIXTURES, 'g2-copy', name), 'utf8');
const json = (name: string): unknown => JSON.parse(readFileSync(path.join(FIXTURES, name), 'utf8'));

interface Cases {
  unlistedConcept: { input: string; adrStatus: string };
  severalConcepts: { input: string; expected: string };
  caseVariant: string;
  multiWord: [string, string][];
  insideLongerWord: { untouched: string; mixed: [string, string] };
  single: string;
}
interface LongestFirst {
  input: string[];
  expected: string[];
  prefix: string;
  longer: string;
}
const cases = unsafeCast<Cases>(json('g2-copy/cases.json'), 'parsed JSON fixture');

describe('english-conversion-expand/AC-3: g2Copy', () => {
  test('english-conversion-expand/AC-3: every whole-word Dutch word of the concept is replaced', () => {
    expect(g2Copy(text('whole-word.md'), ['specStatus'])).toBe(text('whole-word.expected.md'));
  });

  test('english-conversion-expand/AC-3: the words of concepts that are not listed are left alone', () => {
    const { input, adrStatus } = cases.unlistedConcept;
    expect(g2Copy(input, ['specStatus'])).toBe(input);
    expect(g2Copy(input, ['adrStatus'])).toBe(adrStatus);
  });

  test('english-conversion-expand/AC-3: several concepts are all applied', () => {
    const { input, expected } = cases.severalConcepts;
    expect(g2Copy(input, ['specStatus', 'adrStatus'])).toBe(expected);
  });

  test('english-conversion-expand/AC-3: fenced code is left untouched', () => {
    expect(g2Copy(text('fenced.md'), ['specStatus'])).toBe(text('fenced.expected.md'));
  });

  test.each([
    ['a tilde fence', 'fence-tilde'],
    ['a longer backtick fence', 'fence-long'],
    ['an indented fence', 'fence-indented'],
  ])('english-conversion-expand/AC-3: %s is left untouched', (_name, base) => {
    expect(g2Copy(text(`${base}.md`), ['specStatus'])).toBe(text(`${base}.expected.md`));
  });

  test('english-conversion-expand/AC-3: an unclosed fence leaves the rest of the text untouched', () => {
    expect(g2Copy(text('unclosed.md'), ['specStatus'])).toBe(text('unclosed.expected.md'));
  });

  test('english-conversion-expand/AC-3: an unlisted case variant is left alone', () => {
    expect(g2Copy(cases.caseVariant, ['specStatus'])).toBe(cases.caseVariant);
  });

  test('english-conversion-expand/AC-3: text between two fenced blocks is replaced again', () => {
    expect(g2Copy(text('between-fences.md'), ['specStatus'])).toBe(text('between-fences.expected.md'));
  });

  test('english-conversion-expand/AC-3: longestFirst sorts longest first, then by code point, without duplicates', () => {
    const { input, expected, prefix, longer } = unsafeCast<LongestFirst>(
      json('longest-first.json'),
      'parsed JSON fixture',
    );
    expect(longestFirst(input)).toEqual(expected);
    // A shorter word that is a prefix of a longer one comes after it, so an alternation tries the longer word first.
    expect(expected.indexOf(longer)).toBeLessThan(expected.indexOf(prefix));
  });

  // g2Copy builds its pattern with longestFirst (pinned above); the committed table has no overlapping Dutch words,
  // so g2Copy alone cannot show the order.
  test('english-conversion-expand/AC-3: a multi-word Dutch word is replaced as a whole', () => {
    for (const [input, expected] of cases.multiWord) expect(g2Copy(input, ['adrStatus'])).toBe(expected);
  });

  test('english-conversion-expand/AC-3: a word inside a longer word is left', () => {
    const { untouched, mixed } = cases.insideLongerWord;
    expect(g2Copy(untouched, ['specStatus'])).toBe(untouched);
    expect(g2Copy(mixed[0], ['specStatus'])).toBe(mixed[1]);
  });

  test('english-conversion-expand/AC-3: the result of a second run equals the first', () => {
    const input = text('idempotent.md');
    const concepts = ['specStatus', 'adrStatus'];
    const first = g2Copy(input, concepts);
    expect(first).not.toBe(input);
    expect(g2Copy(first, concepts)).toBe(first);
  });

  test('english-conversion-expand/AC-3: an empty text and an empty concept list change nothing', () => {
    expect(g2Copy('', ['specStatus'])).toBe('');
    expect(g2Copy(cases.single, [])).toBe(cases.single);
  });

  test('english-conversion-expand/AC-3: an unknown concept throws', () => {
    expect(() => g2Copy(cases.single, ['nope'])).toThrow();
    expect(() => g2Copy(cases.single, ['specStatus', 'nope'])).toThrow();
  });
});
