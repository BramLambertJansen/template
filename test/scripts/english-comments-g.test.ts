// Part test of part G (the other `src/core/api` directories: `dev`, `integrations`, `jobs`, `mail`, `obs`, `outbound`,
// `privacy`, `storage`) of the English conversion of comments (spec english-conversion-comments, AC-12, D5, D9, D10).
// The fixture fixes the file list at the part's base: the tracked files under those eight directories with at least one
// Dutch `comment` unit by the same extractor and detector used here. For each listed file the head holds:
//   a. no Dutch `comment` unit outside the kept list of the fixture,
//   b. every kept entry still as a Dutch `comment` unit in its file (no stale entry), with a class of the closed set,
//   c. every AC id the file named at the base (stored in the fixture) still named as a whole word, as the AC coverage
//      reads it (rails/hooks/lib/ac-dekking.mjs). The fixture stores each id split (`{ ns, ac }`) so that, being a file
//      under `test/`, it never counts as AC coverage itself. Only ids with a namespace are pinned; a bare `AC-n`
//      without one (also a pair such as `AC-2/AC-3`) is not.
//   d. every spec namespace a comment of the file named at the base as `spec <ns>` or `Spec <ns>` (a spec file name or
//      `namespace:` value at the base) still named that way in a comment (D10: spec namespaces stay verbatim). A comment
//      here is a block of comment units on consecutive lines, so a mention wrapped over two lines counts. When the base
//      named a part right after the namespace (`deel B`, `deel B en C`, also after a parenthesis such as
//      `(namespace jobs), deel C`), the fixture stores each letter and a block of the head that names the namespace must
//      also name the letter in a part list (`part`, `parts`, `deel` or `delen`, as in `parts B and C`).
// No template gate, unlike part B: `src/core` is template code that stays in an app, and neither `pnpm app:init` nor
// `pnpm new:resource` (the CI job check:new-resource runs this suite in a copy after both) writes a listed file;
// app:init (scripts/kit/app-init.mjs) writes package.json, README.md, CHANGELOG.md, docs/app.md, src/shared/app.ts,
// src/web/index.html, .claude/gates.json and .github/CODEOWNERS, the generator (scripts/kit/new-resource.mjs) writes
// under src/shared, src/api, src/web, db/, test/security/ and docs/operations/privacyregister.md, never under
// src/core. So the head checks hold in the template and in an app alike.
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
const FIXTURE = path.join(ROOT, 'test/scripts/fixtures/english-conversion/comments/g.json');
const AREA = 'src/core/api/';
const DIRECTORIES: readonly string[] = ['dev', 'integrations', 'jobs', 'mail', 'obs', 'outbound', 'privacy', 'storage'];
const AREA_NAME = 'src/core/api (dev, integrations, jobs, mail, obs, outbound, privacy, storage)';
const CLASSES: readonly string[] = ['ui-text', 'quote', 'dutch-on-purpose', 'commented-code'];
/** A spec namespace as the fixture stores it: a spec file name or `namespace:` value. */
const NAMESPACE = /^[a-z0-9][\w.-]*\w$/;
/** A part list: `part B`, `parts B and C`, `deel B en C`, `delen B, C`; group 1 holds the letters. */
const PART_LIST = /\b(?:parts?|deel|delen)\s+([A-Z](?:(?:,\s*|\s+(?:and|en|or|of)\s+)[A-Z])*)(?![\w-])/g;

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
/** A `spec <ns>` mention of the base, with the part letter named right after it, if any. */
interface SpecRef {
  ns: string;
  part?: string;
}
interface Fixture {
  part: string;
  area: string;
  base: string;
  files: string[];
  baseUnits?: number;
  acIds: Record<string, AcId[]>;
  specRefs: Record<string, SpecRef[]>;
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
const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The fixture as parsed JSON; the first block checks its shape, the rest reads it through the narrowed views below. */
const raw: unknown = JSON.parse(readFileSync(FIXTURE, 'utf8'));
const fixture: Partial<Record<keyof Fixture, unknown>> = isRecord(raw) ? raw : {};
const FILES: readonly string[] = isStringArray(fixture.files) ? fixture.files : [];
const KEPT: readonly Kept[] = Array.isArray(fixture.kept)
  ? unsafeCast<Kept[]>(fixture.kept, 'each entry is checked in the first block')
  : [];
const AC_IDS: Readonly<Record<string, unknown>> = isRecord(fixture.acIds) ? fixture.acIds : {};
const SPEC_REFS: Readonly<Record<string, unknown>> = isRecord(fixture.specRefs) ? fixture.specRefs : {};
const isAcId = (value: unknown): value is AcId =>
  isRecord(value) &&
  Object.keys(value).sort(byteOrder).join(',') === 'ac,ns' &&
  typeof value.ns === 'string' &&
  /^[\w.-]+$/.test(value.ns) &&
  !/^AC-\d+$/.test(value.ns) &&
  Number.isInteger(value.ac) &&
  Number(value.ac) > 0;
const isAcIdArray = (value: unknown): value is AcId[] => Array.isArray(value) && value.every(isAcId);
const isSpecRef = (value: unknown): value is SpecRef => {
  if (!isRecord(value) || typeof value.ns !== 'string' || !NAMESPACE.test(value.ns)) return false;
  const keys = Object.keys(value).sort(byteOrder).join(',');
  if (keys === 'ns') return true;
  return keys === 'ns,part' && typeof value.part === 'string' && /^[A-Z]$/.test(value.part);
};
const isSpecRefArray = (value: unknown): value is SpecRef[] => Array.isArray(value) && value.every(isSpecRef);
/** The stored AC ids of a file, joined back to `<ns>/AC-<n>`. */
const acIdsOf = (file: string): string[] => {
  const ids = AC_IDS[file];
  return isAcIdArray(ids) ? ids.map((id) => `${id.ns}/AC-${String(id.ac)}`) : [];
};
const specRefsOf = (file: string): SpecRef[] => {
  const refs = SPEC_REFS[file];
  return isSpecRefArray(refs) ? refs : [];
};

const missing = (file: string): string =>
  `${file}: listed in the part G fixture but missing; remove it from the fixture with the reason (D5)`;

/** The head text of a file, or null when it is missing. */
const headOf = (file: string): string | null => {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : null;
};

/** The Dutch `comment` units of a file text. */
const dutchComments = (file: string, text: string): Unit[] =>
  units(file, text).filter((unit) => unit.kind === 'comment' && dutch(unit.text, KEYWORDS));

/** The comments of a file text as blocks: the `comment` units on consecutive lines, joined with a space. */
function commentBlocks(file: string, text: string): string[] {
  const blocks: string[][] = [];
  let current: string[] = [];
  let previous = Number.NaN;
  const comments = units(file, text).filter((item) => item.kind === 'comment');
  for (const unit of comments.sort((a, b) => a.line - b.line)) {
    if (unit.line !== previous + 1) {
      current = [];
      blocks.push(current);
    }
    current.push(unit.text);
    previous = unit.line;
  }
  return blocks.map((block) => block.join(' '));
}

/** The part letters a block names in its part lists. */
const partsIn = (block: string): Set<string> =>
  new Set([...block.matchAll(PART_LIST)].flatMap((match) => match[1]?.match(/[A-Z]/g) ?? []));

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

/** Check (d) for one file: the spec mentions of the base that no comment block names any more, as `spec <ns>[ part X]`. */
function lostSpecRefsIn(file: string): string[] {
  const text = headOf(file);
  if (text === null) return [missing(file)];
  const blocks = commentBlocks(file, text);
  return specRefsOf(file)
    .filter((ref) => {
      const named = new RegExp(`\\b[Ss]pec\\s+${escape(ref.ns)}(?![\\w-])`);
      const part = ref.part;
      return !blocks.some((block) => named.test(block) && (part === undefined || partsIn(block).has(part)));
    })
    .map((ref) => `spec ${ref.ns}${ref.part === undefined ? '' : ` part ${ref.part}`}`);
}

describe('english-conversion-comments/AC-12: the part G fixture', () => {
  test('english-conversion-comments/AC-12: the fixture has its base, area, sorted file list, AC ids and kept list', () => {
    expect(fixture.part).toBe('g');
    expect(fixture.area).toBe(AREA_NAME);
    expect(fixture.base).toMatch(/^[0-9a-f]{40}$/);
    expect(isStringArray(fixture.files), 'files is a string array').toBe(true);
    expect(FILES.length).toBeGreaterThan(0);
    expect([...FILES].sort(byteOrder), 'files sorted in byte order (LC_ALL=C)').toEqual(FILES);
    expect(new Set(FILES).size, 'no duplicate file').toBe(FILES.length);
    for (const file of FILES) {
      expect(file.startsWith(AREA), `${file} is under ${AREA}`).toBe(true);
      const directory = file.slice(AREA.length).split('/')[0];
      expect(DIRECTORIES, `${file} is under one of ${DIRECTORIES.join(', ')}`).toContain(directory);
      expect(file.slice(AREA.length).includes('/'), `${file} is in a directory, not at the ${AREA} root`).toBe(true);
    }
    if (fixture.baseUnits !== undefined) {
      expect(Number.isInteger(fixture.baseUnits) && Number(fixture.baseUnits) >= FILES.length, 'baseUnits').toBe(true);
    }
    expect(Array.isArray(fixture.kept), 'kept is an array').toBe(true);
    expect(fixture.awaitingExtractor, 'the area has no file the extractor does not read').toBeUndefined();
  });

  test('english-conversion-comments/AC-12: every AC id entry belongs to a listed file and is stored split', () => {
    expect(isRecord(fixture.acIds), 'acIds is an object of file to ids').toBe(true);
    for (const [file, ids] of Object.entries(AC_IDS)) {
      expect(FILES, `${file}: AC ids stored for a file that is not listed`).toContain(file);
      const label = `${file}: AC ids are a non-empty array of { ns, ac } with a namespace and a positive integer ac`;
      expect(isAcIdArray(ids) && ids.length > 0, label).toBe(true);
    }
  });

  test('english-conversion-comments/AC-12: every spec mention entry belongs to a listed file and has a namespace', () => {
    expect(isRecord(fixture.specRefs), 'specRefs is an object of file to mentions').toBe(true);
    for (const [file, refs] of Object.entries(SPEC_REFS)) {
      expect(FILES, `${file}: spec mentions stored for a file that is not listed`).toContain(file);
      const label = `${file}: spec mentions are a non-empty array of { ns } or { ns, part } with one capital part letter`;
      expect(isSpecRefArray(refs) && refs.length > 0, label).toBe(true);
    }
  });

  test('english-conversion-comments/AC-12: every kept entry has a listed file, a text and a class of the closed set', () => {
    for (const entry of KEPT) {
      const label = JSON.stringify(entry);
      expect(Object.keys(entry).sort(byteOrder), label).toEqual(['class', 'file', 'text']);
      expect(FILES, `${label}: kept entry for a file that is not listed`).toContain(entry.file);
      expect(typeof entry.text === 'string' && entry.text.length > 0, `${label}: text`).toBe(true);
      expect(CLASSES, `${label}: class outside ${CLASSES.join(', ')}`).toContain(entry.class);
    }
  });
});

describe('english-conversion-comments/AC-12: the head against the part G fixture', () => {
  test.each(FILES)('english-conversion-comments/AC-12: %s has no Dutch comment outside the kept list', (file) => {
    expect(unkeptIn(file)).toEqual([]);
  });

  test('english-conversion-comments/AC-12: every kept entry is still a Dutch comment in its file (no stale entry)', () => {
    expect(stale()).toEqual([]);
  });

  test.each(Object.keys(AC_IDS))('english-conversion-comments/AC-12: %s still names its AC ids of the base', (file) => {
    expect(lostIn(file), `${file}: AC ids named at the base but no longer named`).toEqual([]);
  });

  test.each(Object.keys(SPEC_REFS))(
    'english-conversion-comments/AC-12: %s still names its spec mentions of the base',
    (file) => {
      expect(lostSpecRefsIn(file), `${file}: spec mentions named at the base but no longer named`).toEqual([]);
    },
  );
});
