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

describe('english-conversion-tools/AC-11: A5 shorthand properties and destructuring', () => {
  const entries: RenameEntry[] = [
    { kind: 'identifier', old: 'aantal', new: 'count', scope: 'src/a.ts', state: 'planned' },
  ];
  const compare = (old: string, next: string) =>
    loadChecks().then((checks) => checks.renameCompare(`${old}\n`, `${next}\n`, { file: 'src/a.ts', entries }));

  test('english-conversion-tools/AC-11: a shorthand property renamed to `{ count }` is red (the property name changes)', async () => {
    const differences = await compare(
      'const aantal = 1; const o = { aantal };',
      'const count = 1; const o = { count };',
    );
    expect(differences.length, 'a shorthand rename changes the property name').toBeGreaterThan(0);
  });

  test('english-conversion-tools/AC-11: a destructured property renamed to `{ count }` is red (the property name changes)', async () => {
    const differences = await compare('const { aantal } = o;', 'const { count } = o;');
    expect(differences.length, 'a destructuring rename reads another property').toBeGreaterThan(0);
  });

  test('english-conversion-tools/AC-11: `{ aantal: aantal }` to `{ aantal: count }` is green', async () => {
    expect(
      await compare('const aantal = 1; const o = { aantal: aantal };', 'const count = 1; const o = { aantal: count };'),
    ).toEqual([]);
  });

  test('english-conversion-tools/AC-11: an unchanged `{ aantal: a }` pattern is green (the property name is untouched)', async () => {
    expect(await compare('const { aantal: a } = o;', 'const { aantal: a } = o;')).toEqual([]);
  });

  test('english-conversion-tools/AC-11: a shorthand left unchanged while its binding is renamed is red', async () => {
    const differences = await compare(
      'const aantal = 1; const o = { aantal };',
      'const count = 1; const o = { aantal };',
    );
    expect(differences.length, 'the shorthand now refers to a name that is gone').toBeGreaterThan(0);
    expect(differences.join('\n')).toContain('shorthand');
  });

  test('english-conversion-tools/AC-11: a destructuring shorthand left unchanged while its use is renamed is red', async () => {
    const differences = await compare('const { aantal } = o; use(aantal);', 'const { aantal } = o; use(count);');
    expect(differences.length, 'the destructured name is unchanged but its use was renamed').toBeGreaterThan(0);
  });

  test('english-conversion-tools/AC-11: a rest element renamed together with its use is green (a rest has no property key)', async () => {
    expect(await compare('const { ...aantal } = o; use(aantal);', 'const { ...count } = o; use(count);')).toEqual([]);
  });

  test('english-conversion-tools/AC-11: a rest element left unchanged while its use is renamed is red', async () => {
    const differences = await compare('const { ...aantal } = o; use(aantal);', 'const { ...aantal } = o; use(count);');
    expect(differences.length, 'the rest binding is unchanged but its use was renamed').toBeGreaterThan(0);
  });
});
