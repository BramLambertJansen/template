// Tests for A5 (rename compare) of docs/template/specs/english-conversion-tools.md, deel C, AC-11.
// API pinned in test/scripts/invariance-kit.ts (header): `renameCompare` of scripts/kit/invariance-checks.mjs.
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { fixture, loadChecks, text, type Pair, type RenameEntry } from './invariance-kit.ts';

interface Fixture {
  entries: RenameEntry[];
  green: Pair[];
  red: Pair[];
}
const cases = unsafeCast<Fixture>(fixture('rename.json'), 'fixture file shape is fixed');

describe('english-conversion-tools/AC-11: A5 rename compare', () => {
  test.each(cases.green)('english-conversion-tools/AC-11: $name is green', async ({ old, new: next, file }) => {
    const checks = await loadChecks();
    const opts = { file: file ?? 'src/a.ts', entries: cases.entries };
    expect(checks.renameCompare(text(old), text(next), opts)).toEqual([]);
  });

  test.each(cases.red)('english-conversion-tools/AC-11: $name is red', async ({ old, new: next, file }) => {
    const checks = await loadChecks();
    const opts = { file: file ?? 'src/a.ts', entries: cases.entries };
    const differences = checks.renameCompare(text(old), text(next), opts);
    expect(differences.length, 'must be reported').toBeGreaterThan(0);
    for (const line of differences) expect(line).toMatch(/^rename: /);
  });

  test('english-conversion-tools/AC-11: an empty map makes every identifier change red', async () => {
    const checks = await loadChecks();
    const pair = cases.green[0];
    const differences = checks.renameCompare(text(pair?.old ?? []), text(pair?.new ?? []), {
      file: 'src/a.ts',
      entries: [],
    });
    expect(differences.length).toBeGreaterThan(0);
  });
});
