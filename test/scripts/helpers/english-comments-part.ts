// Shared helper for the part tests of the English conversion of comments (spec english-conversion-comments, D5, D9,
// D10; PR #1261 finding 7). One place for
//  1. the extractor and detector of part A, bound to the parser keywords of the repo, and the small readers and
//     guards every part test needs,
//  2. `readPart` and `registerPartSuite`: the standard part suite over a fixture
//     `test/scripts/fixtures/english-conversion/comments/<part>.json` with `part`, `area`, `base`, `files`, `acIds`
//     (each id stored split as `{ ns, ac }`) and `kept`. For each listed file the head holds:
//       a. no Dutch `comment` unit outside the kept list of the fixture,
//       b. every kept entry still as a Dutch `comment` unit in its file (no stale entry), with a class of the closed set,
//       c. every AC id the file named at the base (stored in the fixture) still named as a whole word, as the AC
//          coverage reads it (rails/hooks/lib/ac-dekking.mjs). The fixture stores each id split so that, being a file
//          under `test/`, it never counts as AC coverage itself; the suite joins it back to `<ns>/AC-<n>`.
//     A listed file that no longer exists fails: removing it goes with a fixture change and its reason (D5, R-TEST-02),
//     an entry `{ file, reason }` in the list `removed` (spec schaduwmodus-weg): not listed, gone at the head.
// Every test name carries the AC id of its part (`english-conversion-comments/AC-n`). The AC coverage reads the source
// text of test files (rails/hooks/lib/ac-dekking.mjs), not the names at run time, so each part file passes its whole
// id as a literal to `registerPartSuite`; the type `PartAc` refuses a bare number.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { AC_ID, heelWoord } from '../../../rails/hooks/lib/ac-dekking.mjs';
import { extractUnits } from '../../../scripts/kit/check-language.mjs';
import { isDutch, readParserKeywords } from '../../../scripts/kit/language-detector.mjs';
import { inTemplate } from '../../../scripts/kit/template-release.mjs';
import { unsafeCast } from '../../../src/core/shared/unsafe-cast.ts';

// --- 1. Extractor, detector, readers and guards ----------------------------------------------------------------------

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const FIXTURES = path.join(ROOT, 'test/scripts/fixtures/english-conversion');
/** The closed set of kept classes (D9). */
export const CLASSES: readonly string[] = ['ui-text', 'quote', 'dutch-on-purpose', 'commented-code'];

export interface Unit {
  kind: string;
  text: string;
  line: number;
}
export interface Kept {
  file: string;
  text: string;
  class: string;
}
/**
 * An AC id stored split (`ns`, number), so the fixture under `test/` never spells a whole id that the AC coverage would
 * count as covered; the suite joins it back to `<ns>/AC-<n>`.
 */
export interface AcId {
  ns: string;
  ac: number;
}

export const units = unsafeCast<(file: string, text: string) => Unit[]>(extractUnits, 'JS module without types');
export const dutch = unsafeCast<(text: string, keywords: readonly string[]) => boolean>(
  isDutch,
  'JS module without types',
);
const keywordsOf = unsafeCast<(root: string) => string[]>(readParserKeywords, 'JS module without types');
export const wholeWord = unsafeCast<(name: string) => RegExp>(heelWoord, 'JS module without types');
const AC_PATTERN = unsafeCast<RegExp>(AC_ID, 'JS module without types');
const templateCheck = unsafeCast<(root: string) => boolean>(inTemplate, 'JS module without types');
export const KEYWORDS: readonly string[] = keywordsOf(ROOT);

/** Byte order of two strings, as `LC_ALL=C` sorts. */
export const byteOrder = (a: string, b: string): number => Buffer.compare(Buffer.from(a), Buffer.from(b));
export const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The text of a repo file. */
export const headText = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');

/** The text of a file under `root`, or null when it is missing. */
export const headOf = (root: string, file: string): string | null => {
  const full = path.join(root, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : null;
};

/** The `comment` units of a file text. */
export const commentUnits = (file: string, text: string): Unit[] =>
  units(file, text).filter((unit) => unit.kind === 'comment');

/** The Dutch `comment` units of a file text. */
export const dutchComments = (file: string, text: string): Unit[] =>
  commentUnits(file, text).filter((unit) => dutch(unit.text, KEYWORDS));

/** The AC ids a text names, in the form the AC coverage reads them (`rails/hooks/lib/ac-dekking.mjs`). */
export const namedAcIds = (text: string): Set<string> =>
  new Set([...text.matchAll(AC_PATTERN)].map((match) => match[0]));

/** The first line of the Dutch comment sample of the language corpus, so a part test quotes no Dutch prose. */
export const dutchSample = (): string =>
  readFileSync(path.join(FIXTURES, 'language/dutch/comments.txt'), 'utf8').split('\n')[0] ?? '';

/** `git -C <ROOT> <args>`, with its exit status and stdout. */
export function git(args: readonly string[]): { status: number | null; stdout: string } {
  const result = spawnSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { status: result.status, stdout: result.stdout };
}

// --- 2. The standard part suite --------------------------------------------------------------------------------------

/** A part fixture as parsed JSON and the narrowed views the suite reads; the shape test checks the raw fields. */
export interface Part {
  /** The part letter, lower case, as in the fixture name and its `part` field. */
  letter: string;
  fixture: Readonly<Record<string, unknown>>;
  files: readonly string[];
  kept: readonly Kept[];
  acIds: Readonly<Record<string, unknown>>;
  /** Files with a Dutch comment at the base that were deleted after it, each with its reason (spec schaduwmodus-weg). */
  removed: readonly Removed[];
}
export interface Removed {
  file: string;
  reason: string;
}

const removedOf = (value: unknown): Removed[] =>
  (Array.isArray(value) ? value : []).map((entry) => ({
    file: isRecord(entry) && typeof entry.file === 'string' ? entry.file : '',
    reason: isRecord(entry) && typeof entry.reason === 'string' ? entry.reason : '',
  }));

/** Whether a file held a Dutch `comment` unit at the base commit of a part (read with `git show` in the repo). */
const dutchAtBase = (base: string, file: string): boolean => {
  if (base === '' || file === '') return false;
  const shown = git(['show', `${base}:${file}`]);
  return shown.status === 0 && dutchComments(file, shown.stdout).length > 0;
};

/**
 * The reasons the removed list of a part does not hold under `root` (spec schaduwmodus-weg, AC-9): each entry has a file
 * and a reason, held a Dutch comment at the base, is not listed, has no kept entry or AC ids, and is gone at the head.
 * Empty when it holds.
 */
export function removedProblems(root: string, part: Part): string[] {
  const base = typeof part.fixture.base === 'string' ? part.fixture.base : '';
  return part.removed.flatMap((entry) => {
    const label = entry.file === '' ? 'a removed entry without a file' : entry.file;
    return [
      ...(entry.reason.trim() === '' ? [`${label}: removed without a reason`] : []),
      ...(dutchAtBase(base, entry.file) ? [] : [`${label}: removed but had no Dutch comment at the base`]),
      ...(part.files.includes(entry.file) ? [`${label}: removed and listed`] : []),
      ...(part.kept.some((kept) => kept.file === entry.file) ? [`${label}: removed but has a kept entry`] : []),
      ...(entry.file in part.acIds ? [`${label}: removed but has AC ids`] : []),
      ...(entry.file !== '' && existsSync(path.join(root, entry.file))
        ? [`${label}: marked removed but still present at the head`]
        : []),
    ];
  });
}

/** Read the fixture of a part (`comments/<letter>.json`). */
export function readPart(letter: string): Part {
  const raw: unknown = JSON.parse(readFileSync(path.join(FIXTURES, `comments/${letter}.json`), 'utf8'));
  const fixture = isRecord(raw) ? raw : {};
  return {
    letter,
    fixture,
    files: isStringArray(fixture.files) ? fixture.files : [],
    kept: Array.isArray(fixture.kept)
      ? unsafeCast<Kept[]>(fixture.kept, 'each entry is checked in the first block')
      : [],
    acIds: isRecord(fixture.acIds) ? fixture.acIds : {},
    removed: removedOf(fixture.removed),
  };
}

/** The whole AC id of a part, written as a literal in the part file so the AC coverage finds it there. */
export type PartAc = `english-conversion-comments/AC-${number}`;

export interface PartSuiteOptions {
  /** The AC id that every test name of the part carries. */
  ac: PartAc;
  /** The expected `area` field of the fixture. */
  area: string;
  /**
   * Hold the head checks only in the template (`inTemplate`): for app code that an app replaces, where the CI job
   * check:new-resource runs the suite in a copy after `pnpm app:init` and `pnpm new:resource`. Outside the template the
   * head checks read no file and report nothing; they are not skipped, so no skipped test shows up in CI.
   */
  templateGate: boolean;
  /** Refuse a stored `ns` that is itself a bare `AC-n` (a pair such as `AC-2/AC-3` is not pinned). */
  namespaceRequired: boolean;
  /** The part's own assertions in the shape test (area, range, list fields of its own). */
  checkShape: () => void;
  /** Tests of the part's own fixture fields, registered in the fixture block after the shape test. */
  fixtureTests?: () => void;
}

interface Suite {
  part: Part;
  options: PartSuiteOptions;
  /** `english-conversion-comments/AC-n` of the part. */
  ac: string;
  /** The part letter in upper case, as test names spell it. */
  name: string;
}

const isAcIdOf =
  (namespaceRequired: boolean) =>
  (value: unknown): value is AcId =>
    isRecord(value) &&
    Object.keys(value).sort(byteOrder).join(',') === 'ac,ns' &&
    typeof value.ns === 'string' &&
    /^[\w.-]+$/.test(value.ns) &&
    !(namespaceRequired && /^AC-\d+$/.test(value.ns)) &&
    Number.isInteger(value.ac) &&
    Number(value.ac) > 0;

const isAcIdArrayOf =
  (namespaceRequired: boolean) =>
  (value: unknown): value is AcId[] =>
    Array.isArray(value) && value.every(isAcIdOf(namespaceRequired));

/** The head checks under a root; outside the template they read nothing when the suite has a template gate. */
interface HeadChecks {
  /** Check (a) for one file: its Dutch comment units outside the kept list, as `file:line: text`. */
  unkeptIn: (root: string, file: string) => string[];
  /** Check (b): the kept entries no longer found as a Dutch comment unit in their file. */
  staleIn: (root: string) => string[];
  /** Check (c) for one file: the AC ids of the base no longer named as a whole word. */
  lostIn: (root: string, file: string) => string[];
}

/** The head checks of a suite. */
function headChecks(suite: Suite): HeadChecks {
  const { part, options } = suite;
  const gated = (root: string): boolean => options.templateGate && !templateCheck(root);
  const missing = (file: string): string =>
    `${file}: listed in the part ${suite.name} fixture but missing; remove it from the fixture with the reason (D5)`;
  const isAcIdArray = isAcIdArrayOf(options.namespaceRequired);
  const unkeptIn = (root: string, file: string): string[] => {
    if (gated(root)) return [];
    const text = headOf(root, file);
    if (text === null) return [missing(file)];
    const kept = new Set(part.kept.filter((entry) => entry.file === file).map((entry) => entry.text));
    return dutchComments(file, text)
      .filter((unit) => !kept.has(unit.text))
      .map((unit) => `${file}:${String(unit.line)}: ${unit.text}`);
  };
  const staleIn = (root: string): string[] => {
    if (gated(root)) return [];
    return part.kept
      .filter((entry) => {
        const text = headOf(root, entry.file);
        return text === null || !dutchComments(entry.file, text).some((unit) => unit.text === entry.text);
      })
      .map((entry) => `${entry.file}: ${entry.text}`);
  };
  const lostIn = (root: string, file: string): string[] => {
    if (gated(root)) return [];
    const text = headOf(root, file);
    if (text === null) return [missing(file)];
    const ids = part.acIds[file];
    const joined = isAcIdArray(ids) ? ids.map((id) => `${id.ns}/AC-${String(id.ac)}`) : [];
    return joined.filter((id) => !wholeWord(id).test(text));
  };
  return { unkeptIn, staleIn, lostIn };
}

function registerFixtureBlock(suite: Suite): void {
  const { part, options, ac } = suite;
  const { fixture, files } = part;
  const isAcIdArray = isAcIdArrayOf(options.namespaceRequired);
  const acLabel = options.namespaceRequired
    ? 'with a namespace and a positive integer ac'
    : 'with a positive integer ac';
  describe(`${ac}: the part ${suite.name} fixture`, () => {
    test(`${ac}: the fixture has its base, area, sorted file list, AC ids and kept list`, () => {
      expect(fixture.part).toBe(part.letter);
      expect(fixture.area).toBe(options.area);
      expect(fixture.base).toMatch(/^[0-9a-f]{40}$/);
      expect(isStringArray(fixture.files), 'files is a string array').toBe(true);
      expect(files.length).toBeGreaterThan(0);
      expect([...files].sort(byteOrder), 'files sorted in byte order (LC_ALL=C)').toEqual(files);
      expect(new Set(files).size, 'no duplicate file').toBe(files.length);
      expect(Array.isArray(fixture.kept), 'kept is an array').toBe(true);
      options.checkShape();
    });

    options.fixtureTests?.();

    test(`${ac}: every AC id entry belongs to a listed file and is stored split`, () => {
      expect(isRecord(fixture.acIds), 'acIds is an object of file to ids').toBe(true);
      for (const [file, ids] of Object.entries(part.acIds)) {
        expect(files, `${file}: AC ids stored for a file that is not listed`).toContain(file);
        const label = `${file}: AC ids are a non-empty array of { ns, ac } ${acLabel}`;
        expect(isAcIdArray(ids) && ids.length > 0, label).toBe(true);
      }
    });

    test(`${ac}: every kept entry has a listed file, a text and a class of the closed set`, () => {
      for (const entry of part.kept) {
        const label = JSON.stringify(entry);
        expect(Object.keys(entry).sort(byteOrder), label).toEqual(['class', 'file', 'text']);
        expect(files, `${label}: kept entry for a file that is not listed`).toContain(entry.file);
        expect(typeof entry.text === 'string' && entry.text.length > 0, `${label}: text`).toBe(true);
        expect(CLASSES, `${label}: class outside ${CLASSES.join(', ')}`).toContain(entry.class);
      }
    });

    // ADDED (spec schaduwmodus-weg, AC-9): a file deleted after the base leaves the list only through `removed`.
    test(`${ac}: every removed file has a reason, is not listed and is gone at the head`, () => {
      expect(removedProblems(ROOT, part)).toEqual([]);
    });
  });
}

function registerHeadBlock(suite: Suite): void {
  const { part, ac } = suite;
  const { unkeptIn, staleIn, lostIn } = headChecks(suite);
  describe(`${ac}: the head against the part ${suite.name} fixture`, () => {
    test.each(part.files)(`${ac}: %s has no Dutch comment outside the kept list`, (file) => {
      expect(unkeptIn(ROOT, file)).toEqual([]);
    });

    test(`${ac}: every kept entry is still a Dutch comment in its file (no stale entry)`, () => {
      expect(staleIn(ROOT)).toEqual([]);
    });

    test.each(Object.keys(part.acIds))(`${ac}: %s still names its AC ids of the base`, (file) => {
      expect(lostIn(ROOT, file), `${file}: AC ids named at the base but no longer named`).toEqual([]);
    });
  });
}

function registerOutsideTemplateBlock(suite: Suite): void {
  const { part, ac } = suite;
  const { unkeptIn, staleIn, lostIn } = headChecks(suite);
  describe(`${ac}: not the template`, () => {
    test(`${ac}: outside the template the head checks read nothing and report nothing`, () => {
      const app = mkdtempSync(path.join(tmpdir(), `english-comments-${part.letter}-`));
      try {
        expect(templateCheck(app)).toBe(false);
        expect(part.files.flatMap((file) => unkeptIn(app, file))).toEqual([]);
        expect(staleIn(app)).toEqual([]);
        expect(Object.keys(part.acIds).flatMap((file) => lostIn(app, file))).toEqual([]);
      } finally {
        rmSync(app, { recursive: true, force: true });
      }
    });
  });
}

/** Register the standard part suite: the fixture block, the head block and, with a template gate, the app block. */
export function registerPartSuite(part: Part, options: PartSuiteOptions): void {
  const suite: Suite = {
    part,
    options,
    ac: options.ac,
    name: part.letter.toUpperCase(),
  };
  registerFixtureBlock(suite);
  registerHeadBlock(suite);
  if (options.templateGate) registerOutsideTemplateBlock(suite);
}
