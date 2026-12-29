// english-conversion-names/AC-12: the rename map holds the file names. The fixture is rule 1 of the spec, written out per
// file (169 pairs), frozen. Every other file whose name check:language finds Dutch is in the map or in D3.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { isDutchName } from '../../scripts/kit/check-language-names.mjs';
import { readRenameMap } from '../../scripts/kit/rename-map.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const RULE_1: [string, string][] = unsafeCast<[string, string][]>(
  JSON.parse(readFileSync(path.join(ROOT, 'test/scripts/fixtures/english-conversion/names/rule-1.json'), 'utf8')),
  'the shape of the file',
);

const map = readRenameMap(ROOT);
const ENTRIES = 'error' in map ? [] : map.entries.filter((entry) => entry.kind === 'file');

const tracked = (): string[] => {
  const result = spawnSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.split('\u0000').filter(Boolean);
};

/** D3 of the spec: what keeps its name. */
const KEPT_PREFIXES = [
  'docs/template/specs/',
  'docs/template/adr/',
  'docs/plans/',
  'docs/template-changelog.d/',
  'db/migrations/',
];
const KEPT_FILES = new Set([
  'docs/normen-vervallen.md',
  'docs/operations/privacyregister.md',
  'test/rails/privacyregister.test.ts',
  'src/web/routes/_app/bestanden.tsx',
  'src/web/routes/_app/email-bevestigen.tsx',
  'src/web/routes/uitnodiging.tsx',
]);
/** The tools, tests and fixtures of the conversion itself. */
const CONVERSION = /english|expand-/;
const kept = (file: string): boolean =>
  KEPT_PREFIXES.some((prefix) => file.startsWith(prefix)) || KEPT_FILES.has(file) || CONVERSION.test(file);

/** Each part of the path up to its first dot (a leading dot does not count). */
const dutchPath = (file: string): boolean =>
  file.split('/').some((part) => isDutchName(part.replace(/^\./, '').split('.')[0] ?? ''));

describe('english-conversion-names/AC-12: the map holds the file names', () => {
  test('english-conversion-names/AC-12: the fixture holds 169 pairs with distinct old and new names', () => {
    expect(RULE_1).toHaveLength(169);
    expect(new Set(RULE_1.map(([old]) => old)).size).toBe(169);
    expect(new Set(RULE_1.map(([, next]) => next)).size).toBe(169);
  });

  test('english-conversion-names/AC-12: every pair of rule 1 is a `file` entry of the map', () => {
    const mapped = new Set(ENTRIES.map((e) => `${e.old} > ${e.new}`));
    expect(RULE_1.map(([old, next]) => `${old} > ${next}`).filter((pair) => !mapped.has(pair))).toEqual([]);
  });

  test('english-conversion-names/AC-12: every file with a Dutch name is in the map or in D3', () => {
    const mapped = new Set(ENTRIES.map((e) => e.old));
    const left = tracked().filter((file) => dutchPath(file) && !kept(file) && !mapped.has(file));
    expect(left.slice(0, 20), `${String(left.length)} files`).toEqual([]);
  });

  // A `file` entry that names no file moves nothing: before PR 2 the old name is there, after it the new one.
  test('english-conversion-names/AC-12: every `file` entry names an existing file, each old and new name once', () => {
    expect(ENTRIES.length).toBeGreaterThanOrEqual(RULE_1.length);
    const there = (file: string): boolean => existsSync(path.join(ROOT, file));
    expect(ENTRIES.filter((e) => !there(e.old) && !there(e.new)).map((e) => e.old)).toEqual([]);
    expect(new Set(ENTRIES.map((e) => e.old)).size).toBe(ENTRIES.length);
    expect(new Set(ENTRIES.map((e) => e.new)).size).toBe(ENTRIES.length);
  });
});
