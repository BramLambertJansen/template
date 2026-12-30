// Tests for A2 (test inventory) of docs/template/specs/english-conversion-tools.md, deel C, AC-9.
// API pinned in test/scripts/invariance-kit.ts (header): `testInventory`, `testInventoryCounts` of
// scripts/kit/invariance-checks.mjs.
import { describe, expect, test } from 'vitest';
import { telTests } from '../../rails/hooks/lib/test-counter.mjs';
import { fixture, loadChecks, loadGrowthChecks, text, type Pair } from './invariance-kit.ts';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

interface Fixture {
  red: Pair[];
  green: Pair[];
  countSamples: string[][];
}
const cases = unsafeCast<Fixture>(fixture('test-inventory.json'), 'fixture file shape is fixed');
const FILE = 'test/x.test.ts';

interface GrowthCase {
  name: string;
  old: string[];
  new: string[];
  loss: string[];
  growth: string[];
}
const BASE = ["describe('s', () => {", "  it('a', () => {", '    expect(1).toBe(1);', '  });', '});'];
const growthCases: GrowthCase[] = [
  {
    name: 'an it is added',
    old: BASE,
    new: [...BASE, "it('b', () => {});"],
    loss: [],
    growth: ['tests: 1 -> 2'],
  },
  {
    name: 'a describe is added',
    old: BASE,
    new: [...BASE, "describe('t', () => {});"],
    loss: [],
    growth: ['describes: 1 -> 2'],
  },
  {
    name: 'an expect is added',
    old: BASE,
    new: [
      "describe('s', () => {",
      "  it('a', () => {",
      '    expect(1).toBe(1);',
      '    expect(2).toBe(2);',
      '  });',
      '});',
    ],
    loss: [],
    growth: ['expects: 1 -> 2'],
  },
  {
    name: 'an it.skip becomes it',
    old: ["it.skip('a', () => {});"],
    new: ["it('a', () => {});"],
    loss: [],
    growth: ['tests: 0 -> 1', 'skips: 1 -> 0'],
  },
  {
    name: 'a skipped test is deleted',
    old: ["it.skip('a', () => {});", "it('b', () => {});"],
    new: ["it('b', () => {});"],
    loss: ['skips: 1 -> 0'],
    growth: [],
  },
  {
    name: 'a pair that adds an it and removes an expect',
    old: ["it('a', () => {", '  expect(1).toBe(1);', '  expect(2).toBe(2);', '});'],
    new: ["it('a', () => {", '  expect(1).toBe(1);', '});', "it('b', () => {});"],
    loss: ['expects: 2 -> 1'],
    growth: ['tests: 1 -> 2'],
  },
];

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
      ...growthCases.flatMap((pair) => [pair.old, pair.new]),
    ];
    expect(samples.length).toBeGreaterThan(20);
    for (const lines of samples) {
      const source = text(lines);
      const counts = checks.testInventoryCounts(source, { file: FILE });
      const counter = telTests(source, FILE);
      expect({ tests: counts.tests, skips: counts.skips }, `testteller disagrees on:\n${source}`).toEqual({
        tests: counter.cases,
        skips: counter.skips,
      });
    }
  });
});

describe('english-conversion-tools/AC-33: A2 reports only a loss, growth is a note', () => {
  test.each(growthCases)(
    'english-conversion-tools/AC-33: $name: testInventory reports only the loss',
    async ({ old, new: next, loss }) => {
      const checks = await loadChecks();
      expect(checks.testInventory(text(old), text(next), { file: FILE }).sort()).toEqual([...loss].sort());
    },
  );

  test.each(growthCases)(
    'english-conversion-tools/AC-33: $name: testInventoryGrowth reports only the growth',
    async ({ old, new: next, growth }) => {
      const checks = await loadGrowthChecks();
      expect(checks.testInventoryGrowth(text(old), text(next), { file: FILE }).sort()).toEqual([...growth].sort());
    },
  );

  test('english-conversion-tools/AC-33: a loss is no growth and identical files have neither', async () => {
    const checks = await loadGrowthChecks();
    const removed = cases.red.find((pair) => pair.name === 'an expect is removed');
    expect(removed).toBeDefined();
    expect(checks.testInventoryGrowth(text(removed?.old ?? []), text(removed?.new ?? []), { file: FILE })).toEqual([]);
    expect(checks.testInventoryGrowth(text(BASE), text(BASE), { file: FILE })).toEqual([]);
    expect(checks.testInventory(text(BASE), text(BASE), { file: FILE })).toEqual([]);
  });
});
