// Part test of part O (`test/rails` without `test/rails/fixtures/`, the first half in byte order) of the English
// conversion of comments (spec english-conversion-comments, AC-20, D5, D6, D9, D10). The fixture fixes the file list at
// the part's base: the tracked files of `test/rails` at any depth, never under `test/rails/fixtures/`, sorted in byte
// order (`LC_ALL=C`), up to and including the boundary of D6, with at least one Dutch `comment` unit by the same
// extractor and detector used here. For each listed file the head holds:
//   a. no Dutch `comment` unit outside the kept list of the fixture,
//   b. every kept entry still as a Dutch `comment` unit in its file (no stale entry), with a class of the closed set,
//   c. every AC id the file named at the base (stored in the fixture) still named as a whole word, as the AC coverage
//      reads it (rails/hooks/lib/ac-dekking.mjs). The fixture stores each id split (`{ ns, ac }`) so that, being a file
//      under `test/`, it never counts as AC coverage itself. Only ids with a namespace are pinned; a bare `AC-n`
//      without one (also a pair such as `AC-2/AC-3`) is not.
// The boundary of D6 (AC-18, AC-20): the fixture holds `boundary` (the last file of part O, the first file at which the
// cumulative Dutch comment units of the area at the base reach half of `areaTotal`), `areaTotal` and `baseUnits` (per
// listed file its Dutch comment units at the base). The arithmetic is checked on the fixture alone, and a recompute
// from the base commit with git checks every number and the file list. The recompute needs the base commit: CI checks
// out with fetch-depth 0, and the check:new-resource copy links the source's objects through alternates
// (scripts/kit/proef-kopie.mjs, koppelGeschiedenis), so the base is there too. Without it (a shallow clone) the
// recompute fails with its reason instead of skipping: the boundary must stay provable.
// No template gate, unlike part B: neither `pnpm app:init` nor `pnpm new:resource` (the CI job check:new-resource runs
// this suite in a copy after both) writes or removes a listed file; app:init writes package.json, README.md,
// CHANGELOG.md, docs/app.md, src/shared/app.ts, src/web/index.html, .claude/gates.json and .github/CODEOWNERS, the
// generator writes under src/, db/, test/security/ and docs/specs/. So the head checks hold in the template and in an
// app alike.
// A listed file that no longer exists fails: removing it goes with a fixture change and its reason (D5, R-TEST-02).
// The area has no `.css` or `.html` file, so the fixture has no `awaitingExtractor` list.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { heelWoord } from '../../rails/hooks/lib/ac-dekking.mjs';
import { extractUnits } from '../../scripts/kit/check-language.mjs';
import { isDutch, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURE = path.join(ROOT, 'test/scripts/fixtures/english-conversion/comments/o.json');
const AREA = 'test/rails/';
const EXCLUDED = 'test/rails/fixtures/';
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
/** What the recompute from the base commit yields, in the fixture's terms. */
interface Recomputed {
  areaTotal: number;
  files: string[];
  baseUnits: Record<string, number>;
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
const inArea = (file: string): boolean => file.startsWith(AREA) && !file.startsWith(EXCLUDED);

/** The fixture as parsed JSON; the first block checks its shape, the rest reads it through the narrowed views below. */
const raw: unknown = JSON.parse(readFileSync(FIXTURE, 'utf8'));
const fixture: Partial<Record<keyof Fixture, unknown>> = isRecord(raw) ? raw : {};
const FILES: readonly string[] = isStringArray(fixture.files) ? fixture.files : [];
const KEPT: readonly Kept[] = Array.isArray(fixture.kept)
  ? unsafeCast<Kept[]>(fixture.kept, 'each entry is checked in the first block')
  : [];
const AC_IDS: Readonly<Record<string, unknown>> = isRecord(fixture.acIds) ? fixture.acIds : {};
const BASE = typeof fixture.base === 'string' ? fixture.base : '';
const BOUNDARY = typeof fixture.boundary === 'string' ? fixture.boundary : '';
const AREA_TOTAL = typeof fixture.areaTotal === 'number' ? fixture.areaTotal : Number.NaN;
const BASE_UNITS: Readonly<Record<string, unknown>> = isRecord(fixture.baseUnits) ? fixture.baseUnits : {};
const isAcId = (value: unknown): value is AcId =>
  isRecord(value) &&
  Object.keys(value).sort(byteOrder).join(',') === 'ac,ns' &&
  typeof value.ns === 'string' &&
  /^[\w.-]+$/.test(value.ns) &&
  !/^AC-\d+$/.test(value.ns) &&
  Number.isInteger(value.ac) &&
  Number(value.ac) > 0;
const isAcIdArray = (value: unknown): value is AcId[] => Array.isArray(value) && value.every(isAcId);
/** The stored AC ids of a file, joined back to `<ns>/AC-<n>`. */
const acIdsOf = (file: string): string[] => {
  const ids = AC_IDS[file];
  return isAcIdArray(ids) ? ids.map((id) => `${id.ns}/AC-${String(id.ac)}`) : [];
};
/** The base units of a listed file, or 0 when the entry is missing or not a number. */
const baseUnitsOf = (file: string): number => {
  const value = BASE_UNITS[file];
  return typeof value === 'number' ? value : 0;
};

const missing = (file: string): string =>
  `${file}: listed in the part O fixture but missing; remove it from the fixture with the reason (D5)`;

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

/** Runs git in the repo root; the output of `git show` for a large file needs a wide buffer. */
const git = (args: string[]): { status: number | null; stdout: string; stderr: string } =>
  spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

/** The base commit is in the repository (not so in a shallow clone without it). */
const hasCommit = (sha: string): boolean => git(['cat-file', '-e', `${sha}^{commit}`]).status === 0;

/** The Dutch comment units of one file at the base commit. */
function unitsAtBase(base: string, file: string): number {
  const shown = git(['show', `${base}:${file}`]);
  if (shown.status !== 0) throw new Error(`git show ${base}:${file} failed: ${shown.stderr}`);
  return dutchComments(file, shown.stdout).length;
}

/**
 * D6 recomputed from the base: the area files in byte order, the total of their Dutch comment units, and the files
 * with at least one unit up to the first file at which the cumulative count reaches half of the total.
 */
function recompute(base: string): Recomputed {
  const listed = git(['ls-tree', '-r', '--name-only', base, AREA]);
  if (listed.status !== 0) throw new Error(`git ls-tree ${base} ${AREA} failed: ${listed.stderr}`);
  const area = listed.stdout.split('\n').filter(inArea).sort(byteOrder);
  const counts = area.map((file) => ({ file, count: unitsAtBase(base, file) }));
  const areaTotal = counts.reduce((sum, entry) => sum + entry.count, 0);
  const files: string[] = [];
  const baseUnits: Record<string, number> = {};
  let cumulative = 0;
  for (const { file, count } of counts) {
    if (count === 0) continue;
    files.push(file);
    baseUnits[file] = count;
    cumulative += count;
    if (cumulative * 2 >= areaTotal) break;
  }
  return { areaTotal, files, baseUnits };
}

describe('english-conversion-comments/AC-20: the part O fixture', () => {
  test('english-conversion-comments/AC-20: the fixture has its base, area, sorted file list, AC ids and kept list', () => {
    expect(fixture.part).toBe('o');
    expect(fixture.area).toBe('test/rails');
    expect(fixture.base).toMatch(/^[0-9a-f]{40}$/);
    expect(isStringArray(fixture.files), 'files is a string array').toBe(true);
    expect(FILES.length).toBeGreaterThan(0);
    expect([...FILES].sort(byteOrder), 'files sorted in byte order (LC_ALL=C)').toEqual(FILES);
    expect(new Set(FILES).size, 'no duplicate file').toBe(FILES.length);
    for (const file of FILES) {
      expect(inArea(file), `${file} is under ${AREA} and not under ${EXCLUDED}`).toBe(true);
    }
    expect(Array.isArray(fixture.kept), 'kept is an array').toBe(true);
    expect(fixture.awaitingExtractor, 'the area has no file the extractor does not read').toBeUndefined();
  });

  test('english-conversion-comments/AC-20: every AC id entry belongs to a listed file and is stored split', () => {
    expect(isRecord(fixture.acIds), 'acIds is an object of file to ids').toBe(true);
    for (const [file, ids] of Object.entries(AC_IDS)) {
      expect(FILES, `${file}: AC ids stored for a file that is not listed`).toContain(file);
      const label = `${file}: AC ids are a non-empty array of { ns, ac } with a namespace and a positive integer ac`;
      expect(isAcIdArray(ids) && ids.length > 0, label).toBe(true);
    }
  });

  test('english-conversion-comments/AC-20: every kept entry has a listed file, a text and a class of the closed set', () => {
    for (const entry of KEPT) {
      const label = JSON.stringify(entry);
      expect(Object.keys(entry).sort(byteOrder), label).toEqual(['class', 'file', 'text']);
      expect(FILES, `${label}: kept entry for a file that is not listed`).toContain(entry.file);
      expect(typeof entry.text === 'string' && entry.text.length > 0, `${label}: text`).toBe(true);
      expect(CLASSES, `${label}: class outside ${CLASSES.join(', ')}`).toContain(entry.class);
    }
  });
});

describe('english-conversion-comments/AC-20: the boundary of D6 in the part O fixture', () => {
  test('english-conversion-comments/AC-20: every listed file sorts at or before the boundary, the last listed file', () => {
    expect(BOUNDARY.length > 0 && inArea(BOUNDARY), `boundary ${BOUNDARY} is a file under ${AREA}`).toBe(true);
    for (const file of FILES) {
      expect(byteOrder(file, BOUNDARY) <= 0, `${file} sorts at or before ${BOUNDARY}`).toBe(true);
    }
    expect(FILES.at(-1), 'the boundary is the last listed file').toBe(BOUNDARY);
  });

  test('english-conversion-comments/AC-20: baseUnits holds a positive count for exactly the listed files', () => {
    expect(isRecord(fixture.baseUnits), 'baseUnits is an object of file to count').toBe(true);
    expect(Object.keys(BASE_UNITS).sort(byteOrder), 'baseUnits has a key for each listed file and no other').toEqual(
      [...FILES].sort(byteOrder),
    );
    for (const file of FILES) {
      const value = BASE_UNITS[file];
      expect(Number.isInteger(value) && Number(value) > 0, `${file}: baseUnits is a positive integer`).toBe(true);
    }
  });

  test('english-conversion-comments/AC-20: the listed files reach half of areaTotal at the boundary and not before', () => {
    expect(Number.isInteger(AREA_TOTAL) && AREA_TOTAL > 0, 'areaTotal is a positive integer').toBe(true);
    const sum = FILES.reduce((total, file) => total + baseUnitsOf(file), 0);
    const withoutBoundary = sum - baseUnitsOf(BOUNDARY);
    expect(sum * 2 >= AREA_TOTAL, `the listed files hold ${String(sum)} of ${String(AREA_TOTAL)}, at least half`).toBe(
      true,
    );
    const label = `without the boundary the listed files hold ${String(withoutBoundary)}, less than half`;
    expect(withoutBoundary * 2 < AREA_TOTAL, label).toBe(true);
  });

  test('english-conversion-comments/AC-20: a recompute from the base commit gives areaTotal, the files and baseUnits', () => {
    const reason = `base commit ${BASE} is not in this repository (shallow clone?); fetch it (fetch-depth 0)`;
    expect(hasCommit(BASE), reason).toBe(true);
    const recomputed = recompute(BASE);
    expect(recomputed.areaTotal, 'areaTotal at the base').toBe(AREA_TOTAL);
    expect(recomputed.files, 'the files with a Dutch comment up to the boundary at the base').toEqual(FILES);
    expect(recomputed.baseUnits, 'the Dutch comment units per listed file at the base').toEqual(BASE_UNITS);
  }, 120_000);
});

describe('english-conversion-comments/AC-20: the head against the part O fixture', () => {
  test.each(FILES)('english-conversion-comments/AC-20: %s has no Dutch comment outside the kept list', (file) => {
    expect(unkeptIn(file)).toEqual([]);
  });

  test('english-conversion-comments/AC-20: every kept entry is still a Dutch comment in its file (no stale entry)', () => {
    expect(stale()).toEqual([]);
  });

  test.each(Object.keys(AC_IDS))('english-conversion-comments/AC-20: %s still names its AC ids of the base', (file) => {
    expect(lostIn(file), `${file}: AC ids named at the base but no longer named`).toEqual([]);
  });
});
