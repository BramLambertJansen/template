// Tests for A2 (test inventory) of docs/template/specs/english-conversion-tools.md, deel C, AC-9.
// API pinned in test/scripts/invariance-kit.ts (header): `testInventory`, `testInventoryCounts` of
// scripts/kit/invariance-checks.mjs.
import { describe, expect, test } from 'vitest';
import { telTests } from '../../rails/hooks/lib/testteller.mjs';
import { fixture, loadChecks, text, type Pair } from './invariance-kit.ts';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

interface Fixture {
  red: Pair[];
  green: Pair[];
  countSamples: string[][];
}
const cases = unsafeCast<Fixture>(fixture('test-inventory.json'), 'fixture file shape is fixed');
const FILE = 'test/x.test.ts';

describe('english-conversion-tools/AC-9: A2 test inventory', () => {
  test.each(cases.red)(
    'english-conversion-tools/AC-9: $name is red and names the metric',
    async ({ old, new: next, metric }) => {
      const checks = await loadChecks();
      const differences = checks.testInventory(text(old), text(next), { file: FILE });
      expect(differences.length, 'a changed inventory must be reported').toBeGreaterThan(0);
      expect(
        differences.some((line) => line.startsWith(`${metric ?? ''}: `)),
        `expected a difference starting with "${metric ?? ''}: " in ${JSON.stringify(differences)}`,
      ).toBe(true);
    },
  );

  test.each(cases.green)('english-conversion-tools/AC-9: $name is green', async ({ old, new: next }) => {
    const checks = await loadChecks();
    expect(checks.testInventory(text(old), text(next), { file: FILE })).toEqual([]);
  });

  test('english-conversion-tools/AC-9: a difference reads `<metric>: <old> -> <new>`', async () => {
    const checks = await loadChecks();
    const removed = cases.red.find((pair) => pair.name === 'an expect is removed');
    expect(removed).toBeDefined();
    const differences = checks.testInventory(text(removed?.old ?? []), text(removed?.new ?? []), { file: FILE });
    expect(differences).toContain('expects: 2 -> 1');
  });

  test('english-conversion-tools/AC-9: expect inside a comment or string is not counted', async () => {
    const checks = await loadChecks();
    const sample = cases.green.find((pair) => pair.name === 'expect inside comments and strings is not counted');
    const counts = checks.testInventoryCounts(text(sample?.old ?? []), { file: FILE });
    expect(counts).toEqual({ tests: 1, skips: 0, describes: 0, expects: 1 });
  });

  test('english-conversion-tools/AC-9: A2 counts agree with testteller on every A2 fixture', async () => {
    const checks = await loadChecks();
    const samples = [
      ...cases.red.flatMap((pair) => [pair.old, pair.new]),
      ...cases.green.flatMap((pair) => [pair.old, pair.new]),
      ...cases.countSamples,
    ];
    expect(samples.length).toBeGreaterThan(20);
    for (const lines of samples) {
      const source = text(lines);
      const counts = checks.testInventoryCounts(source, { file: FILE });
      const teller = telTests(source, FILE);
      expect({ tests: counts.tests, skips: counts.skips }, `testteller disagrees on:\n${source}`).toEqual({
        tests: teller.cases,
        skips: teller.skips,
      });
    }
  });
});
