// Part test of part K (the role gate in `rails/hooks/lib`) of the English conversion of comments (spec
// english-conversion-comments, AC-16, D5, D9, D10). The fixture fixes the file list at the part's base: the role gate
// files of the part table (`rolhek*.mjs`, `shell.mjs`, `zelfladend.mjs`, `verse-main.mjs`) with at least one Dutch
// `comment` unit by the same extractor and detector used here, and per file its count of Dutch comment units at the
// base. For each listed file the head holds:
//   a. no Dutch `comment` unit outside the kept list of the fixture,
//   b. every kept entry still as a Dutch `comment` unit in its file (no stale entry), with a class of the closed set,
//   c. every AC id the file named at the base (stored in the fixture) still named as a whole word, as the AC coverage
//      reads it (rails/hooks/lib/ac-dekking.mjs). The fixture stores each id split (`{ ns, ac }`) so that, being a file
//      under `test/`, it never counts as AC coverage itself. Only ids with a namespace are pinned; a bare `AC-n`
//      without one is not.
// Unlike part B, the head checks are not gated on the template: `rails/hooks/lib` is template code that an app keeps
// and does not change, and no generator writes into it.
// A listed file that no longer exists fails: removing it goes with a fixture change and its reason (D5, R-TEST-02).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { heelWoord } from '../../rails/hooks/lib/ac-dekking.mjs';
import { extractUnits } from '../../scripts/kit/check-language.mjs';
import { isDutch, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURE = path.join(ROOT, 'test/scripts/fixtures/english-conversion/comments/k.json');
const AREA = 'rails/hooks/lib/';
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
/**
 * An AC id stored split (`ns`, number), so the fixture under `test/` never spells a whole id that the AC coverage would
 * count as covered; the test joins it back to `<ns>/AC-<n>`.
 */
interface AcId {
  ns: string;
  ac: number;
}
interface Fixture {
  part: string;
  area: string;
  base: string;
  files: string[];
  dutchUnits: Record<string, number>;
  acIds: Record<string, AcId[]>;
  kept: Kept[];
}

const units = unsafeCast<(file: string, text: string) => Unit[]>(extractUnits, 'JS module without types');
const dutch = unsafeCast<(text: string, keywords: readonly string[]) => boolean>(isDutch, 'JS module without types');
const keywordsOf = unsafeCast<(root: string) => string[]>(readParserKeywords, 'JS module without types');
const wholeWord = unsafeCast<(name: string) => RegExp>(heelWoord, 'JS module without types');
const KEYWORDS: readonly string[] = keywordsOf(ROOT);

const byteOrder = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isPositiveInteger = (value: unknown): boolean => Number.isInteger(value) && Number(value) > 0;

/** The fixture as parsed JSON; the first block checks its shape, the rest reads it through the narrowed views below. */
const raw: unknown = JSON.parse(readFileSync(FIXTURE, 'utf8'));
const fixture: Partial<Record<keyof Fixture, unknown>> = isRecord(raw) ? raw : {};
const FILES: readonly string[] = isStringArray(fixture.files) ? fixture.files : [];
const KEPT: readonly Kept[] = Array.isArray(fixture.kept)
  ? unsafeCast<Kept[]>(fixture.kept, 'each entry is checked in the first block')
  : [];
const DUTCH_UNITS: Readonly<Record<string, unknown>> = isRecord(fixture.dutchUnits) ? fixture.dutchUnits : {};
const AC_IDS: Readonly<Record<string, unknown>> = isRecord(fixture.acIds) ? fixture.acIds : {};
const isAcId = (value: unknown): value is AcId =>
  isRecord(value) &&
  Object.keys(value).sort(byteOrder).join(',') === 'ac,ns' &&
  typeof value.ns === 'string' &&
  /^[\w.-]+$/.test(value.ns) &&
  isPositiveInteger(value.ac);
const isAcIdArray = (value: unknown): value is AcId[] => Array.isArray(value) && value.every(isAcId);
/** The stored AC ids of a file, joined back to `<ns>/AC-<n>`. */
const acIdsOf = (file: string): string[] => {
  const ids = AC_IDS[file];
  return isAcIdArray(ids) ? ids.map((id) => `${id.ns}/AC-${String(id.ac)}`) : [];
};

const missing = (file: string): string =>
  `${file}: listed in the part K fixture but missing; remove it from the fixture with the reason (D5)`;

/** The head text of a file under `root`, or null when it is missing. */
const headOf = (root: string, file: string): string | null => {
  const full = path.join(root, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : null;
};

/** The Dutch `comment` units of a file text. */
const dutchComments = (file: string, text: string): Unit[] =>
  units(file, text).filter((unit) => unit.kind === 'comment' && dutch(unit.text, KEYWORDS));

/** Check (a) for one file under `root`: its Dutch comments outside the kept list, as `file:line: text`. */
function unkeptIn(root: string, file: string): string[] {
  const text = headOf(root, file);
  if (text === null) return [missing(file)];
  const kept = new Set(KEPT.filter((entry) => entry.file === file).map((entry) => entry.text));
  return dutchComments(file, text)
    .filter((unit) => !kept.has(unit.text))
    .map((unit) => `${file}:${String(unit.line)}: ${unit.text}`);
}

/** Check (b) under `root`: the kept entries no longer found as a Dutch comment in their file. */
function staleIn(root: string): string[] {
  return KEPT.filter((entry) => {
    const text = headOf(root, entry.file);
    return text === null || !dutchComments(entry.file, text).some((unit) => unit.text === entry.text);
  }).map((entry) => `${entry.file}: ${entry.text}`);
}

/** Check (c) for one file under `root`: the AC ids of the base no longer named. */
function lostIn(root: string, file: string): string[] {
  const text = headOf(root, file);
  if (text === null) return [missing(file)];
  return acIdsOf(file).filter((id) => !wholeWord(id).test(text));
}

describe('english-conversion-comments/AC-16: the part K fixture', () => {
  test('english-conversion-comments/AC-16: the fixture has its base, area, sorted file list, AC ids and kept list', () => {
    expect(fixture.part).toBe('k');
    expect(fixture.area).toBe('rails/hooks/lib');
    expect(fixture.base).toMatch(/^[0-9a-f]{40}$/);
    expect(isStringArray(fixture.files), 'files is a string array').toBe(true);
    expect(FILES.length).toBeGreaterThan(0);
    expect([...FILES].sort(byteOrder), 'files sorted in byte order (LC_ALL=C)').toEqual(FILES);
    expect(new Set(FILES).size, 'no duplicate file').toBe(FILES.length);
    for (const file of FILES) expect(file.startsWith(AREA), `${file} is under ${AREA}`).toBe(true);
    expect(Array.isArray(fixture.kept), 'kept is an array').toBe(true);
  });

  test('english-conversion-comments/AC-16: every listed file has a positive count of Dutch comment units at the base', () => {
    expect(isRecord(fixture.dutchUnits), 'dutchUnits is an object of file to count').toBe(true);
    expect(Object.keys(DUTCH_UNITS).sort(byteOrder), 'dutchUnits has exactly the listed files').toEqual(FILES);
    for (const [file, count] of Object.entries(DUTCH_UNITS)) {
      expect(isPositiveInteger(count), `${file}: count is a positive integer`).toBe(true);
    }
  });

  test('english-conversion-comments/AC-16: every AC id entry belongs to a listed file and is stored split', () => {
    expect(isRecord(fixture.acIds), 'acIds is an object of file to ids').toBe(true);
    for (const [file, ids] of Object.entries(AC_IDS)) {
      expect(FILES, `${file}: AC ids stored for a file that is not listed`).toContain(file);
      const label = `${file}: AC ids are a non-empty array of { ns, ac } with a positive integer ac`;
      expect(isAcIdArray(ids) && ids.length > 0, label).toBe(true);
    }
  });

  test('english-conversion-comments/AC-16: every kept entry has a listed file, a text and a class of the closed set', () => {
    for (const entry of KEPT) {
      const label = JSON.stringify(entry);
      expect(Object.keys(entry).sort(byteOrder), label).toEqual(['class', 'file', 'text']);
      expect(FILES, `${label}: kept entry for a file that is not listed`).toContain(entry.file);
      expect(typeof entry.text === 'string' && entry.text.length > 0, `${label}: text`).toBe(true);
      expect(CLASSES, `${label}: class outside ${CLASSES.join(', ')}`).toContain(entry.class);
    }
  });
});

describe('english-conversion-comments/AC-16: the head against the part K fixture', () => {
  test.each(FILES)('english-conversion-comments/AC-16: %s has no Dutch comment outside the kept list', (file) => {
    expect(unkeptIn(ROOT, file)).toEqual([]);
  });

  test('english-conversion-comments/AC-16: every kept entry is still a Dutch comment in its file (no stale entry)', () => {
    expect(staleIn(ROOT)).toEqual([]);
  });

  test.each(Object.keys(AC_IDS))('english-conversion-comments/AC-16: %s still names its AC ids of the base', (file) => {
    expect(lostIn(ROOT, file), `${file}: AC ids named at the base but no longer named`).toEqual([]);
  });
});
