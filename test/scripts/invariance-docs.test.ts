// Tests for B1 (bucket compare) and B2 (structure compare) of docs/template/specs/english-conversion-tools.md, deel C,
// AC-12, AC-13 and AC-36. API pinned in test/scripts/invariance-kit.ts (header): `bucketCompare`, `structureCompare`.
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { fixture, loadChecks, text, type Pair } from './invariance-kit.ts';

interface Fixture {
  red: Pair[];
  green: Pair[];
}
const b1 = unsafeCast<Fixture>(fixture('docs-b1.json'), 'fixture file shape is fixed');
const b2 = unsafeCast<Fixture>(fixture('docs-b2.json'), 'fixture file shape is fixed');

describe('english-conversion-tools/AC-12: B1 bucket compare', () => {
  test.each(b1.red)(
    'english-conversion-tools/AC-12: $name is red with the bucket and its multiset difference',
    async ({ old, new: next, line }) => {
      const checks = await loadChecks();
      const differences = checks.bucketCompare(text(old), text(next));
      expect(differences, 'the difference of the bucket').toContain(line);
    },
  );

  test.each(b1.green)('english-conversion-tools/AC-12: $name is green', async ({ old, new: next }) => {
    const checks = await loadChecks();
    expect(checks.bucketCompare(text(old), text(next))).toEqual([]);
  });

  test('english-conversion-tools/AC-12: a changed number alone gives exactly one difference, in the numbers bucket', async () => {
    const checks = await loadChecks();
    const pair = b1.red.find((item) => item.name === 'a changed number');
    expect(checks.bucketCompare(text(pair?.old ?? []), text(pair?.new ?? []))).toEqual(['numbers: -90 +80']);
  });
});

describe('english-conversion-tools/AC-13: B2 structure compare', () => {
  test.each(b2.red)('english-conversion-tools/AC-13: $name is red', async ({ old, new: next }) => {
    const checks = await loadChecks();
    const differences = checks.structureCompare(text(old), text(next));
    expect(differences.length, 'a changed structure must be reported').toBeGreaterThan(0);
    for (const line of differences) expect(line).toMatch(/^structure: /);
  });

  test.each(b2.green)('english-conversion-tools/AC-13: $name is green', async ({ old, new: next }) => {
    const checks = await loadChecks();
    expect(checks.structureCompare(text(old), text(next))).toEqual([]);
  });
});

interface ParagraphCase extends Pair {
  contains?: string[];
  excludes?: string[];
}
const paragraphs = unsafeCast<{ green: ParagraphCase[]; red: ParagraphCase[] }>(
  fixture('docs-b1-paragraphs.json'),
  'fixture file shape is fixed',
);

describe('english-conversion-tools/AC-36: B1 ends an unmatched backtick run at its paragraph, fences come out first', () => {
  test.each(paragraphs.green)(
    'english-conversion-tools/AC-36: $name gives no difference',
    async ({ old, new: next }) => {
      const checks = await loadChecks();
      expect(checks.bucketCompare(text(old), text(next))).toEqual([]);
    },
  );

  test.each(paragraphs.red)(
    'english-conversion-tools/AC-36: $name is red in the code spans bucket and only there',
    async ({ old, new: next, contains, excludes }) => {
      const checks = await loadChecks();
      const differences = checks.bucketCompare(text(old), text(next));
      expect(differences, 'exactly one difference, in the code spans bucket').toHaveLength(1);
      const [difference = ''] = differences;
      expect(difference).toMatch(/^code spans: /);
      for (const word of contains ?? []) expect(difference, `holds ${word}`).toContain(word);
      for (const word of excludes ?? []) expect(difference, `holds no prose (${word})`).not.toContain(word);
    },
  );
});
