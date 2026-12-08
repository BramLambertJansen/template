// Part test of part L of phase 5 (spec english-conversion-comments, D5, D9, D10, AC-17): the comments of the hook
// libraries outside the role gate (`rails/hooks/lib`), the hook entries (`rails/hooks`, `.claude/hooks`) and the
// ESLint rails (`rails/eslint`).
//
// The fixture `fixtures/english-conversion/comments/l.json` fixes the part at its base (D5): `base` (the merge-base
// SHA), `files` (the area's files with at least one Dutch comment unit at that base, in byte order), `acIds` (per file,
// every `<namespace>/AC-n` the file named at the base) and `kept` (the comment units that stay Dutch on purpose, each
// with a class of D9). This test holds the working tree to it:
//   a. no listed file has a Dutch `comment` unit outside the kept list,
//   b. every kept entry has a class of the closed set and is still a comment unit of its file (no stale entry),
//   c. every AC id stored for a file is still named in it as a whole word (as the AC coverage reads it),
//   d. the fixture is sane: a 40-hex base, sorted unique files that exist, acIds only for listed files.
// Red on the base (case a), green once the main session translates the part.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { heelWoord } from '../../rails/hooks/lib/ac-dekking.mjs';
import { extractUnits } from '../../scripts/kit/check-language.mjs';
import { isDutch, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const AC = 'english-conversion-comments/AC-17';
const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURE = path.join(import.meta.dirname, 'fixtures/english-conversion/comments/l.json');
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
  acIds: Record<string, string[]>;
  kept: Kept[];
}

const units = unsafeCast<(file: string, text: string) => Unit[]>(extractUnits, 'JS module without types');
const dutch = unsafeCast<(text: string, keywords: readonly string[]) => boolean>(isDutch, 'JS module without types');
const keywordsOf = unsafeCast<(root: string) => string[]>(readParserKeywords, 'JS module without types');
const wholeWord = unsafeCast<(name: string) => RegExp>(heelWoord, 'JS module without types');
const KEYWORDS: readonly string[] = keywordsOf(ROOT);

const isStringArray = (value: unknown): boolean =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

/** The reasons the parsed fixture does not have the shape of `Fixture`; empty when it does. */
function shapeProblems(value: unknown): string[] {
  const raw = unsafeCast<Record<string, unknown>>(value ?? {}, 'probed field by field below');
  const acIds = unsafeCast<Record<string, unknown>>(raw.acIds ?? {}, 'probed per value below');
  const kept = Array.isArray(raw.kept) ? raw.kept : [];
  return [
    ...(typeof raw.base === 'string' ? [] : ['base is not a string']),
    ...(isStringArray(raw.files) ? [] : ['files is not a string array']),
    ...(typeof raw.acIds === 'object' && raw.acIds !== null ? [] : ['acIds is not an object']),
    ...Object.entries(acIds).flatMap(([file, ids]) => (isStringArray(ids) ? [] : [`acIds of ${file}: not a list`])),
    ...(Array.isArray(raw.kept) ? [] : ['kept is not an array']),
    ...kept.flatMap((entry: unknown, index) => keptShapeProblems(entry, index)),
  ];
}

function keptShapeProblems(entry: unknown, index: number): string[] {
  const raw = unsafeCast<Record<string, unknown>>(entry ?? {}, 'probed field by field below');
  return ['file', 'text', 'class'].flatMap((key) =>
    typeof raw[key] === 'string' ? [] : [`kept[${String(index)}].${key} is not a string`],
  );
}

const RAW: unknown = JSON.parse(readFileSync(FIXTURE, 'utf8'));
const FIX = unsafeCast<Fixture>(RAW, 'shape asserted by the fixture shape test');
const FILES: readonly string[] = isStringArray(FIX.files) ? FIX.files : [];
const KEPT: readonly Kept[] = Array.isArray(FIX.kept) ? FIX.kept : [];

const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');
const commentTexts = (file: string, text: string): string[] =>
  units(file, text)
    .filter((unit) => unit.kind === 'comment')
    .map((unit) => unit.text);

/** The Dutch comment units of a file's text that no kept entry for that file names. */
function dutchOutsideKept(file: string, text: string): string[] {
  const kept = new Set(KEPT.filter((entry) => entry.file === file).map((entry) => entry.text));
  return commentTexts(file, text).filter((comment) => dutch(comment, KEYWORDS) && !kept.has(comment));
}

/** The reasons a kept entry is invalid against the working tree; empty when it holds. */
function keptProblems(entry: Kept): string[] {
  const label = `${entry.file}: ${entry.text.slice(0, 60)}`;
  const listed = FILES.includes(entry.file);
  const present = listed && existsSync(path.join(ROOT, entry.file));
  return [
    ...(CLASSES.includes(entry.class) ? [] : [`${label}: class ${entry.class} is not one of D9`]),
    ...(listed ? [] : [`${label}: file is not in the part's file list`]),
    ...(present && !commentTexts(entry.file, read(entry.file)).includes(entry.text) ? [`${label}: stale entry`] : []),
  ];
}

/** The stored AC ids of a file that its text no longer names as a whole word. */
const missingIds = (ids: readonly string[], text: string): string[] => ids.filter((id) => !wholeWord(id).test(text));

const byteSorted = (list: readonly string[]): string[] =>
  [...list].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));

const FILES_WITH_IDS = FILES.filter((file) => (FIX.acIds[file] ?? []).length > 0);

describe(`${AC}: the fixture of part L`, () => {
  test(`${AC}: the fixture has the shape { base, files, acIds, kept }`, () => {
    expect(shapeProblems(RAW)).toEqual([]);
  });

  test(`${AC}: base is a 40-hex SHA`, () => {
    expect(FIX.base).toMatch(/^[0-9a-f]{40}$/);
  });

  test(`${AC}: files is non-empty, unique and in byte order`, () => {
    expect(FILES.length).toBeGreaterThan(0);
    expect(new Set(FILES).size).toBe(FILES.length);
    expect([...FILES]).toEqual(byteSorted(FILES));
  });

  test(`${AC}: every listed file exists in the working tree`, () => {
    expect(FILES.filter((file) => !existsSync(path.join(ROOT, file)))).toEqual([]);
  });

  test(`${AC}: acIds names only listed files and holds well-formed ids`, () => {
    expect(Object.keys(FIX.acIds).filter((file) => !FILES.includes(file))).toEqual([]);
    const ids = Object.values(FIX.acIds).flat();
    expect(ids.filter((id) => !/^[\w.-]+\/AC-\d+$/.test(id))).toEqual([]);
  });
});

describe(`${AC}: no Dutch comment outside the kept list`, () => {
  test.each(FILES)(`${AC}: %s has no Dutch comment unit outside the kept list`, (file) => {
    expect(dutchOutsideKept(file, read(file))).toEqual([]);
  });
});

describe(`${AC}: the kept list`, () => {
  test(`${AC}: every kept entry has a class of D9, a listed file and is still a comment unit of it`, () => {
    expect(KEPT.flatMap(keptProblems)).toEqual([]);
  });
});

describe(`${AC}: AC ids named at the base are still named`, () => {
  test.each(FILES_WITH_IDS)(`${AC}: %s still names every AC id it named at the base`, (file) => {
    expect(missingIds(FIX.acIds[file] ?? [], read(file))).toEqual([]);
  });
});

describe(`${AC}: red cases of the checks`, () => {
  const file = 'rails/hooks/lib/example.mjs';

  test(`${AC}: a Dutch comment is flagged, an English comment is not`, () => {
    // The Dutch sample comes from the language corpus, so this file quotes no Dutch prose (`pnpm check:language`).
    const corpus = path.join(import.meta.dirname, 'fixtures/english-conversion/language/dutch/comments.txt');
    const sample = readFileSync(corpus, 'utf8').split('\n')[0] ?? '';
    expect(dutch(sample, KEYWORDS), 'the corpus sample is Dutch').toBe(true);
    const english = '// Reads the path table and returns the write level of a path.\nexport const x = 1;\n';
    expect(dutchOutsideKept(file, english)).toEqual([]);
    expect(dutchOutsideKept(file, `/* ${sample} */\nexport const x = 1;\n`)).toHaveLength(1);
  });

  test(`${AC}: a Dutch comment named by a kept entry of its file is not flagged`, () => {
    const listed = FILES[0] ?? '';
    const kept = KEPT.find((entry) => entry.file === listed);
    expect(kept === undefined || !dutchOutsideKept(listed, `// ${kept.text}\n`).includes(kept.text)).toBe(true);
  });

  test(`${AC}: a kept entry with an unknown class or a text that is not a comment is red`, () => {
    const listed = FILES[0] ?? '';
    expect(keptProblems({ file: listed, text: 'no such comment text', class: 'ui-text' })).toHaveLength(1);
    expect(keptProblems({ file: listed, text: 'no such comment text', class: 'other' })).toHaveLength(2);
    expect(keptProblems({ file: 'not/listed.mjs', text: 'x', class: 'quote' })).toHaveLength(1);
  });

  test(`${AC}: an AC id only as part of a longer name is missing`, () => {
    expect(missingIds(['spec-x/AC-1'], '// see spec-x/AC-1.\n')).toEqual([]);
    expect(missingIds(['spec-x/AC-1'], '// see other/spec-x/AC-1 and spec-x/AC-10\n')).toEqual(['spec-x/AC-1']);
  });
});
