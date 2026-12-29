// english-conversion-names/AC-6: a renamed file keeps its write level and its decision (the owner path). The pairs are
// the `file` entries of the rename map; the rule 1 fixture proves that the map is not empty.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { globMatch, pathLevel } from '../../rails/hooks/lib/path-table.mjs';
import { readRenameMap } from '../../scripts/kit/rename-map.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');
const gates: Record<string, unknown> = unsafeCast<Record<string, unknown>>(
  JSON.parse(read('.claude/gates.json')),
  'the shape of the file',
);
const RULE_1: [string, string][] = unsafeCast<[string, string][]>(
  JSON.parse(read('test/scripts/fixtures/english-conversion/names/rule-1.json')),
  'the shape of the file',
);

const map = readRenameMap(ROOT);
const FILES: [string, string][] =
  'error' in map ? [] : map.entries.filter((e) => e.kind === 'file').map((e) => [e.old, e.new]);

/** The lists of gates.json next to `paden` that give or take rights on a path. */
const LISTS = ['testpaden', 'zelfladend', 'gegenereerd', 'migraties'] as const;

function matches(file: string, list: unknown): boolean {
  if (!Array.isArray(list)) throw new Error('gates.json: a path list is missing');
  const globs = list.filter((glob): glob is string => typeof glob === 'string');
  const hit = (glob: string): boolean => globMatch(glob, file);
  return globs.some((g) => !g.startsWith('!') && hit(g)) && !globs.some((g) => g.startsWith('!') && hit(g.slice(1)));
}

function rights(file: string) {
  const { schrijven, besluit } = pathLevel(file, gates);
  return { schrijven, besluit, lists: LISTS.filter((name) => matches(file, gates[name])) };
}

describe('english-conversion-names/AC-6: a new path has the rights of the old one', () => {
  test('english-conversion-names/AC-6: the map has a `file` entry for every pair of rule 1', () => {
    const mapped = new Set(FILES.map(([old, next]) => `${old} > ${next}`));
    expect(RULE_1.filter(([old, next]) => !mapped.has(`${old} > ${next}`))).toEqual([]);
  });

  test('english-conversion-names/AC-6: write level, decision and path lists are the same', () => {
    expect(FILES.length).toBeGreaterThanOrEqual(RULE_1.length);
    const different = FILES.flatMap(([old, next]) => {
      const before = JSON.stringify(rights(old));
      const after = JSON.stringify(rights(next));
      return before === after ? [] : [`${old} ${before} -> ${next} ${after}`];
    });
    expect(different).toEqual([]);
  });
});
