// Part test of part M (`test/hooks`, the first half in byte order) of the English conversion of comments (spec
// english-conversion-comments, AC-18, D5, D6, D9, D10). The fixture fixes the file list at the part's base: the tracked
// files of `test/hooks` (`LC_ALL=C`) that sort at or before the D6 boundary, with at least one Dutch `comment` unit by
// the same extractor and detector used here. The area is the whole directory, subdirectories included (D6 says "the
// directory"); at the base `test/hooks` has no subdirectory with tracked files, so that choice changes no list.
// For each listed file the head holds:
//   a. no Dutch `comment` unit outside the kept list of the fixture,
//   b. every kept entry still as a Dutch `comment` unit in its file (no stale entry), with a class of the closed set,
//   c. every AC id the file named at the base (stored in the fixture) still named as a whole word, as the AC coverage
//      reads it (rails/hooks/lib/ac-dekking.mjs). The fixture stores each id split (`{ ns, ac }`) so that, being a file
//      under `test/`, it never counts as AC coverage itself. Only ids with a namespace are pinned; a bare `AC-n`
//      without one (also a pair such as `AC-2/AC-3`) is not.
// The boundary (D6): the first file at which the cumulative Dutch comment units of `test/hooks` at the base reach half
// of the directory's total; it is the last listed file, and part N lists the files after it. The head of a translation
// PR no longer holds the base's Dutch units, so the rule is pinned against counts stored in the fixture: `areaTotal`
// (all Dutch comment units of the area at the base) and `baseUnits` (per listed file its count at the base). Because
// every file before the boundary with a Dutch unit is listed, the sum of `baseUnits` is the cumulative count at the
// boundary; the test checks it reaches half of `areaTotal` and that the count before the boundary file does not. The
// counts are not recomputed from `git show <base>:<file>`: the base commit can be absent (the CI job
// check:new-resource runs this suite in a copy, other jobs check out shallow), and a later change of the extractor or
// the detector would move a recount without the base having changed.
// No template gate, unlike part B: `test/hooks` tests template tooling that stays in an app, and neither
// `pnpm app:init` (it writes package.json, README.md, CHANGELOG.md, docs/app.md, src/shared/app.ts, src/web/index.html,
// .claude/gates.json and .github/CODEOWNERS) nor `pnpm new:resource` (it writes under src/, db/, test/security/ and
// docs/specs/) writes a file under `test/hooks`. So the head checks hold in the template and in an app alike.
// A listed file that no longer exists fails: removing it goes with a fixture change and its reason (D5, R-TEST-02).
// The area has no `.css` or `.html` file, so the fixture has no `awaitingExtractor` list.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { heelWoord } from '../../rails/hooks/lib/ac-dekking.mjs';
import { extractUnits } from '../../scripts/kit/check-language.mjs';
import { isDutch, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURE = path.join(ROOT, 'test/scripts/fixtures/english-conversion/comments/m.json');
const AREA = 'test/hooks/';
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
  areaTotal: number;
  baseUnits: Record<string, number>;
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
const BASE_UNITS: Readonly<Record<string, unknown>> = isRecord(fixture.baseUnits) ? fixture.baseUnits : {};
const BOUNDARY: string = typeof fixture.boundary === 'string' ? fixture.boundary : '';
const AREA_TOTAL: number = isPositiveInteger(fixture.areaTotal) ? fixture.areaTotal : 0;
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
/** The stored base count of a listed file, or 0 when it is missing or not a positive integer. */
const baseUnitsOf = (file: string): number => {
  const count = BASE_UNITS[file];
  return isPositiveInteger(count) ? count : 0;
};

const missing = (file: string): string =>
  `${file}: listed in the part M fixture but missing; remove it from the fixture with the reason (D5)`;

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

describe('english-conversion-comments/AC-18: the part M fixture', () => {
  test('english-conversion-comments/AC-18: the fixture has its base, area, sorted file list, AC ids and kept list', () => {
    expect(fixture.part).toBe('m');
    expect(fixture.area).toBe('test/hooks');
    expect(fixture.base).toMatch(/^[0-9a-f]{40}$/);
    expect(isStringArray(fixture.files), 'files is a string array').toBe(true);
    expect(FILES.length).toBeGreaterThan(0);
    expect([...FILES].sort(byteOrder), 'files sorted in byte order (LC_ALL=C)').toEqual(FILES);
    expect(new Set(FILES).size, 'no duplicate file').toBe(FILES.length);
    for (const file of FILES) expect(file.startsWith(AREA), `${file} is under ${AREA}`).toBe(true);
    expect(Array.isArray(fixture.kept), 'kept is an array').toBe(true);
    expect(fixture.awaitingExtractor, 'the area has no file the extractor does not read').toBeUndefined();
  });

  test('english-conversion-comments/AC-18: every AC id entry belongs to a listed file and is stored split', () => {
    expect(isRecord(fixture.acIds), 'acIds is an object of file to ids').toBe(true);
    for (const [file, ids] of Object.entries(AC_IDS)) {
      expect(FILES, `${file}: AC ids stored for a file that is not listed`).toContain(file);
      const label = `${file}: AC ids are a non-empty array of { ns, ac } with a namespace and a positive integer ac`;
      expect(isAcIdArray(ids) && ids.length > 0, label).toBe(true);
    }
  });

  test('english-conversion-comments/AC-18: every kept entry has a listed file, a text and a class of the closed set', () => {
    for (const entry of KEPT) {
      const label = JSON.stringify(entry);
      expect(Object.keys(entry).sort(byteOrder), label).toEqual(['class', 'file', 'text']);
      expect(FILES, `${label}: kept entry for a file that is not listed`).toContain(entry.file);
      expect(typeof entry.text === 'string' && entry.text.length > 0, `${label}: text`).toBe(true);
      expect(CLASSES, `${label}: class outside ${CLASSES.join(', ')}`).toContain(entry.class);
    }
  });
});

describe('english-conversion-comments/AC-18: the D6 boundary of the part M fixture', () => {
  test('english-conversion-comments/AC-18: the boundary is listed and every listed file sorts at or before it', () => {
    expect(BOUNDARY.startsWith(AREA), `boundary ${JSON.stringify(fixture.boundary)} is a file under ${AREA}`).toBe(
      true,
    );
    expect(FILES, 'the boundary file is listed').toContain(BOUNDARY);
    for (const file of FILES) {
      expect(byteOrder(file, BOUNDARY) <= 0, `${file} sorts at or before the boundary ${BOUNDARY}`).toBe(true);
    }
  });

  test('english-conversion-comments/AC-18: the base counts cover exactly the listed files, each positive', () => {
    expect(isPositiveInteger(fixture.areaTotal), 'areaTotal is a positive integer').toBe(true);
    expect(isRecord(fixture.baseUnits), 'baseUnits is an object of file to count').toBe(true);
    expect(Object.keys(BASE_UNITS).sort(byteOrder), 'baseUnits has one count per listed file').toEqual([...FILES]);
    for (const file of FILES) {
      expect(isPositiveInteger(BASE_UNITS[file]), `${file}: base count is a positive integer`).toBe(true);
    }
  });

  test('english-conversion-comments/AC-18: the boundary is the first file whose cumulative base count reaches half', () => {
    const cumulative = FILES.reduce((sum, file) => sum + baseUnitsOf(file), 0);
    const before = cumulative - baseUnitsOf(BOUNDARY);
    expect(cumulative, 'the listed files hold no more units than the area').toBeLessThanOrEqual(AREA_TOTAL);
    expect(AREA_TOTAL, 'areaTotal is set').toBeGreaterThan(0);
    expect(
      2 * cumulative,
      `cumulative ${String(cumulative)} at the boundary reaches half of ${String(AREA_TOTAL)}`,
    ).toBeGreaterThanOrEqual(AREA_TOTAL);
    expect(
      2 * before,
      `cumulative ${String(before)} before the boundary is below half of ${String(AREA_TOTAL)}`,
    ).toBeLessThan(AREA_TOTAL);
  });
});

describe('english-conversion-comments/AC-18: the head against the part M fixture', () => {
  test.each(FILES)('english-conversion-comments/AC-18: %s has no Dutch comment outside the kept list', (file) => {
    expect(unkeptIn(file)).toEqual([]);
  });

  test('english-conversion-comments/AC-18: every kept entry is still a Dutch comment in its file (no stale entry)', () => {
    expect(stale()).toEqual([]);
  });

  test.each(Object.keys(AC_IDS))('english-conversion-comments/AC-18: %s still names its AC ids of the base', (file) => {
    expect(lostIn(file), `${file}: AC ids named at the base but no longer named`).toEqual([]);
  });
});
