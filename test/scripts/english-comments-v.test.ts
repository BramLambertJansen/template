// Part test of part V of phase 5 (spec english-conversion-comments, AC-27, D5, D9, D10): config, CI and shell.
//
// The fixture `fixtures/english-conversion/comments/v.json` fixes the part at its base (D5):
//   base   the base SHA of the part,
//   files  the files of the area at the base with at least one Dutch `comment` unit, in byte order (`LC_ALL=C`),
//   acIds  per file, the namespaced AC ids (`<namespace>/AC-<n>`) the file names at the base; a file without one is
//          left out,
//   kept   the Dutch comment units that stay, one entry per unit: `{ file, text, class }` with a class of D9.
//   removed  files deleted after the base, each with its reason (spec leerpunt-bewijs-weg); not in `files`.
// The checks: no listed file has a Dutch comment unit outside the kept list; every kept entry is still a comment unit of
// its file with a class of the closed set; every AC id of the fixture is still named in its file; and the file list and
// AC ids equal what the base yields, read from git so the check holds after the translation.
// The shape is meant for the other parts: only `PART`, the fixture path and `inArea` are specific to part V.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { extractUnits } from '../../scripts/kit/check-language.mjs';
import { isDutch, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { readPart, removedProblems } from './helpers/english-comments-part.ts';

const AC = 'english-conversion-comments/AC-27';
const PART = 'v';
const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURE = path.join(ROOT, 'test/scripts/fixtures/english-conversion/comments', `${PART}.json`);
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
interface PartFixture {
  base: string;
  files: string[];
  acIds: Record<string, string[]>;
  kept: Kept[];
}

const units = unsafeCast<(file: string, text: string) => Unit[]>(extractUnits, 'JS module without types');
const dutch = unsafeCast<(text: string, keywords: readonly string[]) => boolean>(isDutch, 'JS module without types');
const keywordsOf = unsafeCast<(root: string) => string[]>(readParserKeywords, 'JS module without types');
const KEYWORDS: readonly string[] = keywordsOf(ROOT);

const AREA_PREFIXES: readonly string[] = ['scripts/db/', 'db/init/', 'db/docker/', '.github/workflows/'];
const AREA_FILES: readonly string[] = ['.github/ISSUE_TEMPLATE/leerpunt.yml'];
// Deferred to a follow-up PR: `.env.example` is protected (R-SEC-05) and the main session could not read it in this
// environment; the owner translates its comments in its own PR, which adds it back here.
const DEFERRED: readonly string[] = ['.env.example'];

/** Whether a tracked path is in the area of part V: a root file, a top-level script, or one of the listed trees. */
const inArea = (file: string): boolean =>
  !DEFERRED.includes(file) &&
  (!file.includes('/') ||
    /^scripts\/[^/]+\.(?:sh|mjs)$/.test(file) ||
    AREA_PREFIXES.some((prefix) => file.startsWith(prefix)) ||
    AREA_FILES.includes(file));

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The fixture, with its shape checked. */
function readFixture(): PartFixture {
  const raw = unsafeCast<Partial<Record<keyof PartFixture, unknown>>>(
    JSON.parse(readFileSync(FIXTURE, 'utf8')),
    'fixture is a JSON object; fields are checked below',
  );
  expect(typeof raw.base === 'string' && /^[0-9a-f]{40}$/.test(raw.base), 'fixture base is a full SHA').toBe(true);
  expect(isStringArray(raw.files), 'fixture files is a string array').toBe(true);
  expect(Array.isArray(raw.kept), 'fixture kept is an array').toBe(true);
  const acIds: unknown = raw.acIds;
  expect(isRecord(acIds), 'fixture acIds is an object').toBe(true);
  expect(Object.values(isRecord(acIds) ? acIds : {}).every(isStringArray), 'fixture acIds maps to string arrays').toBe(
    true,
  );
  return unsafeCast<PartFixture>(raw, 'shape checked above');
}

const FIXTURE_DATA = readFixture();

/** The comment units of a file text. */
const commentUnits = (file: string, text: string): string[] =>
  units(file, text)
    .filter((unit) => unit.kind === 'comment')
    .map((unit) => unit.text);

/** The Dutch comment units of a file text. */
const dutchComments = (file: string, text: string): string[] =>
  commentUnits(file, text).filter((unit) => dutch(unit, KEYWORDS));

/** The texts of `found` left after each kept text consumes one equal occurrence (one kept entry per unit). */
function outsideKept(found: readonly string[], kept: readonly string[]): string[] {
  const budget = new Map<string, number>();
  for (const text of kept) budget.set(text, (budget.get(text) ?? 0) + 1);
  return found.filter((text) => {
    const left = budget.get(text) ?? 0;
    if (left > 0) budget.set(text, left - 1);
    return left === 0;
  });
}

/** The problems of the kept entries of one file against its comment units; empty when every entry holds. */
function keptProblems(file: string, entries: readonly Kept[], comments: readonly string[]): string[] {
  const badClass = entries
    .filter((entry) => !CLASSES.includes(entry.class))
    .map((entry) => `${file}: kept entry has class "${entry.class}", not one of ${CLASSES.join(', ')}: ${entry.text}`);
  const stale = outsideKept(
    entries.map((entry) => entry.text),
    comments,
  ).map((text) => `${file}: stale kept entry, no such comment unit in the file: ${text}`);
  return [...badClass, ...stale];
}

const NAMED_AC = /(?<![\w/.-])([\w.-]+\/AC-\d+)(?![\w-])/g;
const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The namespaced AC ids a text names, unique and sorted. */
const acIdsIn = (text: string): string[] =>
  [...new Set([...text.matchAll(NAMED_AC)].map((match) => match[1] ?? ''))].sort();

/** Whether a text names an AC id as a whole word, as the AC coverage reads it. */
const names = (text: string, id: string): boolean => new RegExp(`(?<![\\w/.-])${escapeRegex(id)}(?![\\w-])`).test(text);

function git(args: readonly string[]): { ok: boolean; out: string } {
  const result = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return { ok: result.status === 0, out: result.stdout };
}

const BASE_AVAILABLE = git(['cat-file', '-e', `${FIXTURE_DATA.base}^{commit}`]).ok;

/** Per file of the area at the base with at least one Dutch comment unit: the AC ids it names there. */
function areaAtBase(base: string): Map<string, string[]> {
  const tracked = git(['ls-tree', '-r', '--name-only', '-z', base]).out.split('\u0000').filter(Boolean);
  const found = new Map<string, string[]>();
  for (const file of tracked.filter(inArea)) {
    const blob = git(['show', `${base}:${file}`]);
    if (!blob.ok || blob.out.includes('\u0000')) continue;
    if (dutchComments(file, blob.out).length > 0) found.set(file, acIdsIn(blob.out));
  }
  return found;
}

const byteOrder = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const readWorkingTree = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');
const keptOf = (file: string): Kept[] => FIXTURE_DATA.kept.filter((entry) => entry.file === file);

describe(`${AC}: part ${PART} against its fixture`, () => {
  test(`${AC}: the fixture lists files in byte order, kept and acIds only for listed files`, () => {
    const { files, kept, acIds } = FIXTURE_DATA;
    expect(files.length, 'the fixture lists at least one file').toBeGreaterThan(0);
    expect(files, 'files in LC_ALL=C byte order without duplicates').toEqual([...new Set(files)].sort(byteOrder));
    expect(kept.map((entry) => entry.file).filter((file) => !files.includes(file))).toEqual([]);
    expect(Object.keys(acIds).filter((file) => !files.includes(file))).toEqual([]);
  });

  // ADDED (spec leerpunt-bewijs-weg): a file deleted after the base leaves the list only through `removed`.
  test.skipIf(!BASE_AVAILABLE)(`${AC}: every removed file has a reason, is not listed and is gone at the head`, () => {
    expect(removedProblems(ROOT, readPart(PART))).toEqual([]);
  });

  test.each(FIXTURE_DATA.files)(`${AC}: %s has no Dutch comment unit outside the kept list`, (file) => {
    expect(existsSync(path.join(ROOT, file)), `${file}: listed file is gone; remove it from the fixture (D5)`).toBe(
      true,
    );
    const left = outsideKept(
      dutchComments(file, readWorkingTree(file)),
      keptOf(file).map((entry) => entry.text),
    );
    expect(left.map((text) => `${file}: Dutch comment unit: ${text}`)).toEqual([]);
  });

  test(`${AC}: every kept entry is a comment unit of its file and has a class of D9`, () => {
    const problems = FIXTURE_DATA.files.flatMap((file) => {
      const entries = keptOf(file);
      return entries.length === 0 ? [] : keptProblems(file, entries, commentUnits(file, readWorkingTree(file)));
    });
    expect(problems).toEqual([]);
  });

  test(`${AC}: every AC id a listed file named at the base is still named in it`, () => {
    const missing = Object.entries(FIXTURE_DATA.acIds).flatMap(([file, ids]) => {
      const text = readWorkingTree(file);
      return ids.filter((id) => !names(text, id)).map((id) => `${file}: no longer names ${id}`);
    });
    expect(missing).toEqual([]);
  });

  test.skipIf(!BASE_AVAILABLE)(`${AC}: files and acIds equal what the area yields at the base`, () => {
    const atBase = areaAtBase(FIXTURE_DATA.base);
    // CHANGED (spec leerpunt-bewijs-weg): a removed file still had a Dutch comment at the base (checked above), not here.
    for (const entry of readPart(PART).removed) atBase.delete(entry.file);
    expect(FIXTURE_DATA.files, 'files = area files at the base with a Dutch comment unit').toEqual(
      [...atBase.keys()].sort(byteOrder),
    );
    const expectedIds = Object.fromEntries([...atBase].filter(([, ids]) => ids.length > 0));
    expect(FIXTURE_DATA.acIds, 'acIds = the namespaced AC ids each listed file names at the base').toEqual(expectedIds);
  });
});

describe(`${AC}: red cases of the helpers`, () => {
  test(`${AC}: a kept text covers one occurrence, not every equal unit`, () => {
    expect(outsideKept(['one', 'one', 'two'], ['one'])).toEqual(['one', 'two']);
    expect(outsideKept(['one'], ['one', 'one'])).toEqual([]);
  });

  test(`${AC}: a stale kept entry and an unknown class are reported`, () => {
    const entries: Kept[] = [
      { file: 'f.sh', text: 'present', class: 'quote' },
      { file: 'f.sh', text: 'gone', class: 'commented-code' },
      { file: 'f.sh', text: 'present', class: 'other' },
    ];
    const problems = keptProblems('f.sh', entries, ['present']);
    expect(problems).toHaveLength(3);
    expect(problems.filter((problem) => problem.includes('stale kept entry'))).toHaveLength(2);
    expect(problems.filter((problem) => problem.includes('class "other"'))).toHaveLength(1);
  });

  test(`${AC}: AC ids are read as whole namespaced words`, () => {
    expect(acIdsIn('see spec-a/AC-2 and spec-a/AC-10, not x/spec-b/AC-3 or AC-4')).toEqual([
      'spec-a/AC-10',
      'spec-a/AC-2',
    ]);
    expect(names('covers spec-a/AC-1.', 'spec-a/AC-1')).toBe(true);
    expect(names('covers spec-a/AC-12', 'spec-a/AC-1')).toBe(false);
  });

  test(`${AC}: the area holds root files and the listed trees only`, () => {
    for (const file of ['Dockerfile', 'scripts/runner.sh', 'scripts/db/x.mjs', 'db/init/01.sql'])
      expect(inArea(file), file).toBe(true);
    for (const file of ['scripts/kit/gates.mjs', 'scripts/x.ts', 'db/tests/a.sql', '.github/CODEOWNERS', 'src/a.ts'])
      expect(inArea(file), file).toBe(false);
    expect(inArea('.env.example'), 'deferred file').toBe(false);
  });
});
