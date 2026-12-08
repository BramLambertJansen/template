// Part test of part I of the comment translation (spec english-conversion-comments, english-conversion-comments/AC-14,
// D5, D9, D10): `scripts/kit` from `depcruise.mjs` to `migratie-volgorde.mjs`.
//
// The fixture `test/scripts/fixtures/english-conversion/comments/i.json` fixes the file list at the part's base (the
// files with at least one Dutch comment unit there), the AC ids each file named at the base, and the kept list. On the
// head (the working tree):
//   a. no listed file has a Dutch `comment` unit whose exact text is not a kept entry of that file,
//   b. every kept entry still occurs as a Dutch `comment` unit of its file (no stale entry), with a class of D9,
//   c. every AC id a listed file named at the base is still named in it (AC coverage reads any word, D10).
// The red cases take their Dutch sentence from an existing fixture, so no Dutch prose is quoted here (it would raise
// `pnpm check:language` for test/scripts).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { AC_ID } from '../../rails/hooks/lib/ac-dekking.mjs';
import { extractUnits } from '../../scripts/kit/check-language.mjs';
import { isDutch, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURES = path.join(ROOT, 'test/scripts/fixtures/english-conversion');
const FIXTURE = path.join(FIXTURES, 'comments/i.json');
const FIRST = 'scripts/kit/depcruise.mjs';
const LAST = 'scripts/kit/migratie-volgorde.mjs';
const CLASSES: readonly string[] = ['ui-text', 'quote', 'dutch-on-purpose', 'commented-code'];

interface Unit {
  kind: string;
  text: string;
  line: number;
}
interface Kept {
  file: string;
  text: string;
  class: string;
}
interface Fixture {
  base: string;
  files: string[];
  baseUnits?: Record<string, number>;
  acIds: Record<string, string[]>;
  kept: Kept[];
}

const units = unsafeCast<(file: string, text: string) => Unit[]>(extractUnits, 'JS module without types');
const dutch = unsafeCast<(text: string, keywords: readonly string[]) => boolean>(isDutch, 'JS module without types');
const keywordsOf = unsafeCast<(root: string) => string[]>(readParserKeywords, 'JS module without types');
const AC_PATTERN = unsafeCast<RegExp>(AC_ID, 'JS module without types');
const KEYWORDS: readonly string[] = keywordsOf(ROOT);

const read = (file: string): string => readFileSync(file, 'utf8');
const FIXTURE_DATA = unsafeCast<Fixture>(JSON.parse(read(FIXTURE)), 'shape checked by the first test');
const FILES = FIXTURE_DATA.files;

/** Byte order of two strings, as `LC_ALL=C` sorts. */
const byteCompare = (a: string, b: string): number => Buffer.compare(Buffer.from(a), Buffer.from(b));

/** The texts of the Dutch `comment` units of a file's text. */
const dutchComments = (file: string, text: string): string[] =>
  units(file, text)
    .filter((unit) => unit.kind === 'comment' && dutch(unit.text, KEYWORDS))
    .map((unit) => unit.text);

/** The AC ids a text names, in the form the AC coverage reads them (`rails/hooks/lib/ac-dekking.mjs`). */
const acIdsOf = (text: string): Set<string> => new Set([...text.matchAll(AC_PATTERN)].map((match) => match[0]));

/** The Dutch comment units of a file that no kept entry of that file covers. */
function untranslated(file: string, text: string, kept: readonly Kept[]): string[] {
  const allowed = new Set(kept.filter((entry) => entry.file === file).map((entry) => entry.text));
  return dutchComments(file, text).filter((comment) => !allowed.has(comment));
}

/** The kept entries of a file that are no Dutch comment unit of it any more. */
function staleEntries(file: string, text: string, kept: readonly Kept[]): string[] {
  const present = new Set(dutchComments(file, text));
  return kept.filter((entry) => entry.file === file && !present.has(entry.text)).map((entry) => entry.text);
}

/** The AC ids of `expected` that the text no longer names. */
const missingAcIds = (text: string, expected: readonly string[]): string[] => {
  const named = acIdsOf(text);
  return expected.filter((id) => !named.has(id));
};

/** The reasons the fixture does not have the shape of D5 and D9; empty when it has. */
function shapeProblems(fixture: Fixture): string[] {
  const problems: string[] = [];
  if (!/^[0-9a-f]{40}$/.test(fixture.base)) problems.push(`base is no full SHA: ${fixture.base}`);
  if (!Array.isArray(fixture.files) || fixture.files.length === 0) problems.push('files is no non-empty array');
  if (!Array.isArray(fixture.kept)) problems.push('kept is no array');
  if (typeof fixture.acIds !== 'object') problems.push('acIds is no object');
  for (const file of fixture.files) {
    if (!Array.isArray(fixture.acIds[file])) problems.push(`acIds has no list for ${file}`);
  }
  for (const entry of fixture.kept) {
    if (!fixture.files.includes(entry.file)) problems.push(`kept entry of an unlisted file: ${entry.file}`);
    if (!CLASSES.includes(entry.class)) problems.push(`kept entry with a class outside D9: ${entry.class}`);
    if (typeof entry.text !== 'string' || entry.text === '') problems.push(`kept entry without text: ${entry.file}`);
  }
  return problems;
}

/** A Dutch sentence taken from an existing fixture, so this test file holds none. */
function dutchSentence(): string {
  const parsed = unsafeCast<{ units: string[] }>(
    JSON.parse(read(path.join(FIXTURES, 'rulebook/deel-a/source.md.json'))),
    'fixture of phase 4 with { units: string[] }',
  );
  const first = parsed.units[0] ?? '';
  expect(dutch(first, KEYWORDS), 'the deel-a fixture lists a Dutch sentence').toBe(true);
  return first;
}

describe('english-conversion-comments/AC-14: part I against its fixture', () => {
  test('english-conversion-comments/AC-14: the fixture has the shape of D5 and D9', () => {
    expect(shapeProblems(FIXTURE_DATA)).toEqual([]);
  });

  test('english-conversion-comments/AC-14: the file list is sorted in byte order, in range, and every file exists', () => {
    expect([...FILES].sort(byteCompare)).toEqual(FILES);
    expect(new Set(FILES).size).toBe(FILES.length);
    for (const file of FILES) {
      expect(file).toMatch(/^scripts\/kit\/[^/]+\.mjs$/);
      expect(byteCompare(file, FIRST) >= 0 && byteCompare(file, LAST) <= 0, `${file} is in the range`).toBe(true);
      expect(existsSync(path.join(ROOT, file)), `${file} exists`).toBe(true);
    }
  });

  test.each(FILES)('english-conversion-comments/AC-14: %s has no Dutch comment outside the kept list', (file) => {
    expect(untranslated(file, read(path.join(ROOT, file)), FIXTURE_DATA.kept)).toEqual([]);
  });

  test.each(FILES)('english-conversion-comments/AC-14: %s has no stale kept entry', (file) => {
    expect(staleEntries(file, read(path.join(ROOT, file)), FIXTURE_DATA.kept)).toEqual([]);
  });

  test.each(FILES)('english-conversion-comments/AC-14: %s still names every AC id it named at the base', (file) => {
    expect(missingAcIds(read(path.join(ROOT, file)), FIXTURE_DATA.acIds[file] ?? [])).toEqual([]);
  });
});

describe('english-conversion-comments/AC-14: red cases', () => {
  const file = 'scripts/kit/example.mjs';

  test('english-conversion-comments/AC-14: a Dutch line comment is reported, an English one is not', () => {
    const sentence = dutchSentence();
    const source = `// ${sentence}\n// The owner approves the change.\nexport const x = 1;\n`;
    const found = untranslated(file, source, []);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain(sentence.slice(0, 20));
  });

  test('english-conversion-comments/AC-14: a kept entry of the same file covers its comment, of another file not', () => {
    const source = `/* ${dutchSentence()} */\nexport const x = 1;\n`;
    const [text = ''] = dutchComments(file, source);
    expect(untranslated(file, source, [{ file, text, class: 'quote' }])).toEqual([]);
    expect(untranslated(file, source, [{ file: 'scripts/kit/other.mjs', text, class: 'quote' }])).toEqual([text]);
  });

  test('english-conversion-comments/AC-14: a kept entry whose comment was translated is stale', () => {
    const before = `// ${dutchSentence()}\nexport const x = 1;\n`;
    const [text = ''] = dutchComments(file, before);
    const kept: Kept[] = [{ file, text, class: 'ui-text' }];
    expect(staleEntries(file, before, kept)).toEqual([]);
    expect(staleEntries(file, '// The owner approves the change.\nexport const x = 1;\n', kept)).toEqual([text]);
  });

  test('english-conversion-comments/AC-14: a dropped AC id is reported, a kept one is not', () => {
    const expected = ['english-conversion-comments/AC-14', 'AC-3'];
    expect(missingAcIds('// See english-conversion-comments/AC-14 and AC-3.\n', expected)).toEqual([]);
    expect(missingAcIds('// See english-conversion-comments/AC-14.\n', expected)).toEqual(['AC-3']);
    expect(missingAcIds('// See other/AC-3 and AC-30.\n', ['AC-3'])).toEqual(['AC-3']);
  });

  test('english-conversion-comments/AC-14: a kept class outside D9 and a short base are shape problems', () => {
    const fixture: Fixture = {
      base: 'eed26b9',
      files: [file],
      acIds: { [file]: [] },
      kept: [{ file, text: 'x', class: 'translated-later' }],
    };
    expect(shapeProblems(fixture)).toHaveLength(2);
  });
});
