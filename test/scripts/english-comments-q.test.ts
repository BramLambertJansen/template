// Part test of part Q (`test/scripts` with `test/scripts/helpers`, first half by D6) of the English conversion of
// comments (spec english-conversion-comments, AC-22 = AC-18 for part Q, D5, D6, D9, D10). The fixture fixes the file
// list at the part's base: the tracked files of `test/scripts` and `test/scripts/helpers` (`test/scripts/fixtures/` is
// out of scope) with at least one Dutch `comment` unit by the same extractor and detector used here, sorted in byte
// order (`LC_ALL=C`, full paths), up to and including the D6 boundary: the first file at which the cumulative Dutch
// comment units reach half of the directory's total. Part R lists the files after that boundary. For each listed file
// the head holds:
//   a. no Dutch `comment` unit outside the kept list of the fixture,
//   b. every kept entry still as a Dutch `comment` unit in its file (no stale entry), with a class of the closed set,
//   c. every AC id the file named at the base (stored in the fixture) still named as a whole word, as the AC coverage
//      reads it (rails/hooks/lib/ac-dekking.mjs). The fixture stores each id split (`{ ns, ac }`) so that, being a file
//      under `test/`, it never counts as AC coverage itself. Only ids with a namespace are pinned; a bare `AC-n`
//      without one is not.
// The boundary is checked from the stored counts (`units`, `directoryTotal`) at the base, not from git at test time.
// No template gate: neither `pnpm app:init` nor `pnpm new:resource` writes or deletes a file under `test/scripts`, so
// the head checks hold in the template and in an app alike.
// A listed file that no longer exists fails: removing it goes with a fixture change and its reason (D5, R-TEST-02).
// Such a file is an entry `{ file, reason }` in the list `removed` (spec leerpunt-bewijs-weg).
// The area has no `.css` or `.html` file, so the fixture has no `awaitingExtractor` list.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { heelWoord } from '../../rails/hooks/lib/ac-dekking.mjs';
import { extractUnits } from '../../scripts/kit/check-language.mjs';
import { isDutch, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { readPart, removedProblems } from './helpers/english-comments-part.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURE = path.join(ROOT, 'test/scripts/fixtures/english-conversion/comments/q.json');
const AREA = 'test/scripts/';
const EXCLUDED = 'test/scripts/fixtures/';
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
  boundary: string;
  directoryTotal: number;
  units: Record<string, number>;
  files: string[];
  acIds: Record<string, AcId[]>;
  kept: Kept[];
  awaitingExtractor?: string[];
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
const isPositiveInteger = (value: unknown): value is number => Number.isInteger(value) && Number(value) > 0;

/** The fixture as parsed JSON; the first block checks its shape, the rest reads it through the narrowed views below. */
const raw: unknown = JSON.parse(readFileSync(FIXTURE, 'utf8'));
const fixture: Partial<Record<keyof Fixture, unknown>> = isRecord(raw) ? raw : {};
const FILES: readonly string[] = isStringArray(fixture.files) ? fixture.files : [];
const KEPT: readonly Kept[] = Array.isArray(fixture.kept)
  ? unsafeCast<Kept[]>(fixture.kept, 'each entry is checked in the first block')
  : [];
const AC_IDS: Readonly<Record<string, unknown>> = isRecord(fixture.acIds) ? fixture.acIds : {};
const UNITS: Readonly<Record<string, unknown>> = isRecord(fixture.units) ? fixture.units : {};
const BOUNDARY = typeof fixture.boundary === 'string' ? fixture.boundary : '';
const TOTAL = isPositiveInteger(fixture.directoryTotal) ? fixture.directoryTotal : 0;
const isAcId = (value: unknown): value is AcId =>
  isRecord(value) &&
  Object.keys(value).sort(byteOrder).join(',') === 'ac,ns' &&
  typeof value.ns === 'string' &&
  /^[\w.-]+$/.test(value.ns) &&
  !/^AC-\d+$/.test(value.ns) &&
  isPositiveInteger(value.ac);
const isAcIdArray = (value: unknown): value is AcId[] => Array.isArray(value) && value.every(isAcId);
/** The stored AC ids of a file, joined back to `<ns>/AC-<n>`. */
const acIdsOf = (file: string): string[] => {
  const ids = AC_IDS[file];
  return isAcIdArray(ids) ? ids.map((id) => `${id.ns}/AC-${String(id.ac)}`) : [];
};
/** The stored unit count of a listed file, 0 when it is not a positive integer (the shape test then fails). */
const unitsOf = (file: string): number => {
  const count = UNITS[file];
  return isPositiveInteger(count) ? count : 0;
};
/** The cumulative unit counts of the listed files, in list order. */
const cumulative = (): number[] => {
  let sum = 0;
  return FILES.map((file) => (sum += unitsOf(file)));
};

const missing = (file: string): string =>
  `${file}: listed in the part Q fixture but missing; remove it from the fixture with the reason (D5)`;

/** The head text of a file, or null when it is missing. */
const headOf = (file: string): string | null => {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : null;
};

/** The Dutch `comment` units of a file text. */
const dutchComments = (file: string, text: string): Unit[] =>
  units(file, text).filter((unit) => unit.kind === 'comment' && dutch(unit.text, KEYWORDS));

/** Check (a) for one file: its Dutch comment units that the kept list does not hold, as `file:line: text`. */
function unkeptIn(file: string): string[] {
  const text = headOf(file);
  if (text === null) return [missing(file)];
  const kept = new Set(KEPT.filter((entry) => entry.file === file).map((entry) => entry.text));
  return dutchComments(file, text)
    .filter((unit) => !kept.has(unit.text))
    .map((unit) => `${file}:${String(unit.line)}: ${unit.text}`);
}

/** Check (b): the kept entries no longer found as a Dutch comment unit in their file. */
function stale(): string[] {
  return KEPT.filter((entry) => {
    const text = headOf(entry.file);
    return text === null || !dutchComments(entry.file, text).some((unit) => unit.text === entry.text);
  }).map((entry) => `${entry.file}: ${entry.text}`);
}

/** Check (c) for one file: the AC ids of the base no longer named as a whole word. */
function lostIn(file: string): string[] {
  const text = headOf(file);
  if (text === null) return [missing(file)];
  return acIdsOf(file).filter((id) => !wholeWord(id).test(text));
}

describe('english-conversion-comments/AC-22: the part Q fixture', () => {
  test('english-conversion-comments/AC-22: the fixture has its base, area, sorted file list, AC ids and kept list', () => {
    expect(fixture.part).toBe('q');
    expect(fixture.area).toBe('test/scripts');
    expect(fixture.base).toMatch(/^[0-9a-f]{40}$/);
    expect(isStringArray(fixture.files), 'files is a string array').toBe(true);
    expect(FILES.length).toBeGreaterThan(0);
    expect([...FILES].sort(byteOrder), 'files sorted in byte order (LC_ALL=C)').toEqual(FILES);
    expect(new Set(FILES).size, 'no duplicate file').toBe(FILES.length);
    for (const file of FILES) {
      expect(file.startsWith(AREA), `${file} is under ${AREA}`).toBe(true);
      expect(file.startsWith(EXCLUDED), `${file} is not under ${EXCLUDED}`).toBe(false);
    }
    expect(Array.isArray(fixture.kept), 'kept is an array').toBe(true);
    expect(fixture.awaitingExtractor, 'the area has no file the extractor does not read').toBeUndefined();
  });

  // ADDED (spec leerpunt-bewijs-weg): a file deleted after the base leaves the list only through `removed`, as in the
  // other parts.
  test('english-conversion-comments/AC-22: every removed file has a reason, is not listed and is gone at the head', () => {
    expect(removedProblems(ROOT, readPart('q'))).toEqual([]);
  });

  test('english-conversion-comments/AC-22: the boundary is the last listed file and every file sorts at or before it', () => {
    expect(typeof fixture.boundary === 'string' && BOUNDARY.length > 0, 'boundary is a file name').toBe(true);
    expect(FILES.at(-1), 'the boundary is the last file of part Q (D6)').toBe(BOUNDARY);
    for (const file of FILES) {
      expect(byteOrder(file, BOUNDARY) <= 0, `${file} sorts at or before ${BOUNDARY}`).toBe(true);
    }
  });

  test('english-conversion-comments/AC-22: units holds exactly the listed files, each with a positive integer', () => {
    expect(isRecord(fixture.units), 'units is an object of file to count').toBe(true);
    expect(Object.keys(UNITS).sort(byteOrder)).toEqual([...FILES]);
    for (const [file, count] of Object.entries(UNITS)) {
      expect(isPositiveInteger(count), `${file}: unit count ${String(count)} is a positive integer`).toBe(true);
    }
  });

  test('english-conversion-comments/AC-22: the cumulative units reach half of the directory total first at the boundary', () => {
    const sums = cumulative();
    const total = sums.at(-1) ?? 0;
    expect(isPositiveInteger(fixture.directoryTotal), 'directoryTotal is a positive integer').toBe(true);
    expect(TOTAL >= total, `directoryTotal ${String(TOTAL)} is at least the sum of units ${String(total)}`).toBe(true);
    expect(total * 2 >= TOTAL, `the sum at the boundary (${String(total)}) reaches half of ${String(TOTAL)}`).toBe(
      true,
    );
    const before = sums.at(-2) ?? 0;
    expect(
      before * 2 < TOTAL,
      `the sum before the boundary (${String(before)}) is below half of ${String(TOTAL)}`,
    ).toBe(true);
  });

  test('english-conversion-comments/AC-22: every AC id entry belongs to a listed file and is stored split', () => {
    expect(isRecord(fixture.acIds), 'acIds is an object of file to ids').toBe(true);
    for (const [file, ids] of Object.entries(AC_IDS)) {
      expect(FILES, `${file}: AC ids stored for a file that is not listed`).toContain(file);
      const label = `${file}: AC ids are a non-empty array of { ns, ac } with a namespace and a positive integer ac`;
      expect(isAcIdArray(ids) && ids.length > 0, label).toBe(true);
    }
  });

  test('english-conversion-comments/AC-22: every kept entry has a listed file, a text and a class of the closed set', () => {
    for (const entry of KEPT) {
      const label = JSON.stringify(entry);
      expect(Object.keys(entry).sort(byteOrder), label).toEqual(['class', 'file', 'text']);
      expect(FILES, `${label}: kept entry for a file that is not listed`).toContain(entry.file);
      expect(typeof entry.text === 'string' && entry.text.length > 0, `${label}: text`).toBe(true);
      expect(CLASSES, `${label}: class outside ${CLASSES.join(', ')}`).toContain(entry.class);
    }
  });
});

describe('english-conversion-comments/AC-22: the head against the part Q fixture', () => {
  test.each(FILES)('english-conversion-comments/AC-22: %s has no Dutch comment outside the kept list', (file) => {
    expect(unkeptIn(file)).toEqual([]);
  });

  test('english-conversion-comments/AC-22: every kept entry is still a Dutch comment in its file (no stale entry)', () => {
    expect(stale()).toEqual([]);
  });

  test.each(Object.keys(AC_IDS))('english-conversion-comments/AC-22: %s still names its AC ids of the base', (file) => {
    expect(lostIn(file), `${file}: AC ids named at the base but no longer named`).toEqual([]);
  });
});
