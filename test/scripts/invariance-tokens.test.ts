// Tests for A4 (token compare) of docs/template/specs/english-conversion-tools.md, deel C, AC-10.
// API pinned in test/scripts/invariance-kit.ts (header): `tokenCompare` of scripts/kit/invariance-checks.mjs.
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { fixture, loadChecks, text, type Pair } from './invariance-kit.ts';

interface Fixture {
  red: Pair[];
  green: Pair[];
}
const cases = unsafeCast<Fixture>(fixture('tokens.json'), 'fixture file shape is fixed');

describe('english-conversion-tools/AC-10: A4 token compare', () => {
  test.each(cases.red)('english-conversion-tools/AC-10: $name is red', async ({ old, new: next, file }) => {
    const checks = await loadChecks();
    const differences = checks.tokenCompare(text(old), text(next), { file: file ?? 'src/a.ts' });
    expect(differences.length, 'a changed token or directive must be reported').toBeGreaterThan(0);
  });

  test.each(cases.green)('english-conversion-tools/AC-10: $name is green', async ({ old, new: next, file }) => {
    const checks = await loadChecks();
    expect(checks.tokenCompare(text(old), text(next), { file: file ?? 'src/a.ts' })).toEqual([]);
  });

  test('english-conversion-tools/AC-10: a token change is reported as `tokens: ...`, a directive change as `directive: ...`', async () => {
    const checks = await loadChecks();
    const token = cases.red.find((pair) => pair.name === 'a translated comment plus a changed number literal');
    const directive = cases.red.find((pair) => pair.name === 'a removed eslint-disable directive');
    const tokenLines = checks.tokenCompare(text(token?.old ?? []), text(token?.new ?? []), { file: 'src/a.ts' });
    const directiveLines = checks.tokenCompare(text(directive?.old ?? []), text(directive?.new ?? []), {
      file: 'src/a.ts',
    });
    expect(tokenLines.every((line) => line.startsWith('tokens: '))).toBe(true);
    expect(directiveLines.some((line) => line.startsWith('directive: '))).toBe(true);
  });
});

describe('english-conversion-tools/AC-29: A4 under test-names', () => {
  const names = (old: string, next: string, file = 'test/a.test.ts') =>
    loadChecks().then((checks) => checks.tokenCompare(`${old}\n`, `${next}\n`, { file, testNames: true }));

  test('english-conversion-tools/AC-29: a changed `${...}` expression in a template test name is red', async () => {
    const differences = await names('it(`x ${a}`, () => {});', 'it(`y ${b}`, () => {});');
    expect(differences.length, 'a changed expression in the name is a token change').toBeGreaterThan(0);
  });

  test('english-conversion-tools/AC-29: a translated template test name with the same `${...}` expression is green', async () => {
    expect(await names('it(`x ${a}`, () => {});', 'it(`y ${a}`, () => {});')).toEqual([]);
  });

  test('english-conversion-tools/AC-29: a translated `suite` name is green', async () => {
    expect(await names("suite('naam', () => {});", "suite('name', () => {});")).toEqual([]);
  });
});
