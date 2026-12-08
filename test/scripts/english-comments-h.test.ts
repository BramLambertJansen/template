// Part test of part H of the comments conversion (spec english-conversion-comments, AC-13, D5, D9, D10).
//
// Part H is the tracked files of `scripts/kit` (not `scripts/kit/templates/`) whose basename sorts, in byte order, from
// `ac-dekking.mjs` to `conflictmarkers.mjs` inclusive, filtered to the files with at least one Dutch `comment` unit at
// the base. The fixture `test/scripts/fixtures/english-conversion/comments/h.json` pins that list, its base SHA, the AC
// ids each file named at the base and the kept list. For every listed file the head is held to four things:
//   a. no Dutch `comment` unit outside the kept list (matched by file and exact unit text),
//   b. every kept entry has a class of D9 and is still a `comment` unit of its file (no stale entry),
//   c. every AC id stored for a file is still named in it (the AC coverage reads any word, comments included),
//   d. the listed files equal the area computed at the base, when the base commit is in the clone.
// The red cases take their Dutch sentence from an existing fixture, so this file holds no Dutch prose.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { AC_ID } from '../../rails/hooks/lib/ac-dekking.mjs';
import { extractUnits } from '../../scripts/kit/check-language.mjs';
import { isDutch, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURE = path.join(ROOT, 'test/scripts/fixtures/english-conversion/comments/h.json');
const DUTCH_SAMPLE = path.join(ROOT, 'test/scripts/fixtures/english-conversion/language/dutch/comments.txt');
const AREA = 'scripts/kit';
const EXCLUDED = 'scripts/kit/templates/';
const FIRST = 'ac-dekking.mjs';
const LAST = 'conflictmarkers.mjs';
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
  part: string;
  base: string;
  files: string[];
  acIds: Record<string, string[]>;
  kept: Kept[];
}

const units = unsafeCast<(file: string, text: string) => Unit[]>(extractUnits, 'JS module without types');
const dutch = unsafeCast<(text: string, keywords: readonly string[]) => boolean>(isDutch, 'JS module without types');
const keywordsOf = unsafeCast<(root: string) => string[]>(readParserKeywords, 'JS module without types');
const KEYWORDS: readonly string[] = keywordsOf(ROOT);

const read = (file: string): string => readFileSync(file, 'utf8');
const fixture = unsafeCast<PartFixture>(JSON.parse(read(FIXTURE)), 'part fixture shape is fixed (D9)');
const head = (file: string): string => read(path.join(ROOT, file));

const byteOrder = (a: string, b: string): number => Buffer.compare(Buffer.from(a), Buffer.from(b));

const commentUnits = (file: string, text: string): Unit[] =>
  units(file, text).filter((unit) => unit.kind === 'comment');

// D10 keeps JSDoc tags with their type and name verbatim (identifiers move in phase 7), so those parts are no prose:
// the tag word, an optional balanced `{...}` type and, for the named tags, the name are removed before the detector
// judges a unit. Description text after the name stays and is still judged.
const JSDOC_TAG = /@(param|property|prop|typedef|template|callback|type|returns|return|throws|satisfies|see)(?![\w-])/g;
const NAMED_TAGS: readonly string[] = ['param', 'property', 'prop', 'typedef', 'template', 'callback'];
const JSDOC_NAME = /^\s*(\[[^\]]*\]|[\w$]+(?:\.[\w$]+)*(?:\s*,\s*[\w$]+)*)/;

/** The end index of a balanced `{...}` that starts at `start` (after leading spaces), or `start` when there is none. */
function skipType(text: string, start: number): number {
  const open = /^\s*\{/.exec(text.slice(start));
  if (open === null) return start;
  let depth = 0;
  for (let index = start + open[0].length - 1; index < text.length; index += 1) {
    if (text[index] === '{') depth += 1;
    if (text[index] === '}') depth -= 1;
    if (depth === 0) return index + 1;
  }
  return text.length;
}

/** A unit text without its verbatim JSDoc tag parts (D10). */
function withoutJsdocTags(text: string): string {
  let result = '';
  let last = 0;
  for (const match of text.matchAll(JSDOC_TAG)) {
    const start = match.index;
    if (start < last) continue;
    let end = skipType(text, start + match[0].length);
    if (NAMED_TAGS.includes(match[1] ?? '')) end += JSDOC_NAME.exec(text.slice(end))?.[0].length ?? 0;
    result += `${text.slice(last, start)} `;
    last = end;
  }
  return result + text.slice(last);
}

/** The Dutch comment units of a file that no kept entry covers, as `file:line: text`. */
function offenders(file: string, text: string, kept: readonly Kept[]): string[] {
  const exempt = new Set(kept.filter((entry) => entry.file === file).map((entry) => entry.text));
  return commentUnits(file, text)
    .filter((unit) => !exempt.has(unit.text) && dutch(withoutJsdocTags(unit.text), KEYWORDS))
    .map((unit) => `${file}:${String(unit.line)}: ${unit.text}`);
}

/** The reasons a kept entry is invalid against the head text of its file; empty when it is valid. */
function keptProblems(entry: Kept, files: readonly string[], text: string): string[] {
  const where = `${entry.file}: ${entry.text}`;
  return [
    ...(CLASSES.includes(entry.class) ? [] : [`class "${entry.class}" is not a class of D9: ${where}`]),
    ...(files.includes(entry.file) ? [] : [`file is not listed in the part: ${where}`]),
    ...(commentUnits(entry.file, text).some((unit) => unit.text === entry.text)
      ? []
      : [`stale entry, no longer a comment unit of its file: ${where}`]),
  ];
}

/** The AC ids, as the AC coverage matches them, that a text names. */
const namedAcIds = (text: string): Set<string> => new Set([...text.matchAll(AC_ID)].map((match) => match[0]));

/** The stored AC ids that a text no longer names. */
const missingAcIds = (text: string, ids: readonly string[]): string[] => {
  const named = namedAcIds(text);
  return ids.filter((id) => !named.has(id));
};

function git(args: readonly string[]): { status: number | null; stdout: string } {
  const result = spawnSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { status: result.status, stdout: result.stdout };
}

const baseAvailable = (base: string): boolean => git(['cat-file', '-e', `${base}^{commit}`]).status === 0;

/** The basename window of part H, in byte order, without the templates directory. */
const inWindow = (file: string): boolean => {
  const name = path.posix.basename(file);
  return !file.startsWith(EXCLUDED) && byteOrder(name, FIRST) >= 0 && byteOrder(name, LAST) <= 0;
};

/** The part's file list computed at a base: the area filtered to files with a Dutch comment unit (D5). */
function filesAtBase(base: string): string[] {
  const tree = git(['ls-tree', '-r', '--name-only', base, '--', AREA]);
  expect(tree.status, `git ls-tree ${base} ${AREA}`).toBe(0);
  return tree.stdout
    .split('\n')
    .filter((file) => file !== '' && inWindow(file))
    .filter((file) => {
      const blob = git(['show', `${base}:${file}`]);
      expect(blob.status, `git show ${base}:${file}`).toBe(0);
      return commentUnits(file, blob.stdout).some((unit) => dutch(unit.text, KEYWORDS));
    })
    .sort(byteOrder);
}

/** A Dutch sentence taken from an existing fixture, so this test file holds none. */
const dutchSentence = (): string => {
  const first = read(DUTCH_SAMPLE).split('\n')[0] ?? '';
  expect(dutch(first, KEYWORDS), 'the Dutch sample fixture starts with a Dutch sentence').toBe(true);
  return first;
};

describe('english-conversion-comments/AC-13: part H against its fixture', () => {
  test('english-conversion-comments/AC-13: the fixture names part H, a base SHA and a sorted, non-empty file list', () => {
    expect(fixture.part).toBe('h');
    expect(fixture.base).toMatch(/^[0-9a-f]{40}$/);
    expect(fixture.files.length).toBeGreaterThan(0);
    expect([...fixture.files].sort(byteOrder)).toEqual(fixture.files);
    expect(fixture.files.filter((file) => !inWindow(file))).toEqual([]);
    expect(Object.keys(fixture.acIds).filter((file) => !fixture.files.includes(file))).toEqual([]);
    expect(Array.isArray(fixture.kept)).toBe(true);
  });

  test('english-conversion-comments/AC-13: no listed file has a Dutch comment unit outside the kept list', () => {
    const found = fixture.files.flatMap((file) => offenders(file, head(file), fixture.kept));
    expect(found, `${String(found.length)} Dutch comment units:\n${found.join('\n')}`).toEqual([]);
  });

  test('english-conversion-comments/AC-13: every kept entry has a class of D9 and is still a comment unit', () => {
    const found = fixture.kept.flatMap((entry) =>
      keptProblems(entry, fixture.files, fixture.files.includes(entry.file) ? head(entry.file) : ''),
    );
    expect(found).toEqual([]);
  });

  test('english-conversion-comments/AC-13: every AC id a listed file named at the base is still named in it', () => {
    const found = Object.entries(fixture.acIds).flatMap(([file, ids]) =>
      missingAcIds(head(file), ids).map((id) => `${file}: ${id}`),
    );
    expect(found).toEqual([]);
  });

  test.skipIf(!baseAvailable(fixture.base))(
    'english-conversion-comments/AC-13: the listed files equal the area computed at the base',
    () => {
      expect(fixture.files).toEqual(filesAtBase(fixture.base));
    },
  );
});

describe('english-conversion-comments/AC-13: red cases', () => {
  const file = 'scripts/kit/example.mjs';

  test('english-conversion-comments/AC-13: a Dutch line comment is reported with file and line', () => {
    const sentence = dutchSentence();
    const found = offenders(file, `const a = 1;\n// ${sentence}\n`, []);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain(`${file}:2:`);
    expect(found[0]).toContain(sentence);
  });

  test('english-conversion-comments/AC-13: an English comment is green', () => {
    expect(offenders(file, '// Read the base first, then compare the files.\nconst a = 1;\n', [])).toEqual([]);
  });

  test('english-conversion-comments/AC-13: a kept entry exempts exactly its own unit text', () => {
    const sentence = dutchSentence();
    const text = `// ${sentence}\nconst a = 1;\n`;
    const unit = commentUnits(file, text)[0]?.text ?? '';
    expect(offenders(file, text, [{ file, text: unit, class: 'quote' }])).toEqual([]);
    expect(offenders(file, text, [{ file: 'scripts/kit/other.mjs', text: unit, class: 'quote' }])).toHaveLength(1);
    expect(offenders(file, text, [{ file, text: `${unit} extra`, class: 'quote' }])).toHaveLength(1);
  });

  test('english-conversion-comments/AC-13: a kept entry with an unknown class or a removed unit is red', () => {
    const text = '// Kept text.\nconst a = 1;\n';
    const unit = commentUnits(file, text)[0]?.text ?? '';
    expect(keptProblems({ file, text: unit, class: 'commented-code' }, [file], text)).toEqual([]);
    const badClass = keptProblems({ file, text: unit, class: 'translated-later' }, [file], text);
    expect(badClass).toHaveLength(1);
    expect(badClass[0]).toContain('is not a class of D9');
    const stale = keptProblems({ file, text: unit, class: 'quote' }, [file], 'const a = 1;\n');
    expect(stale).toHaveLength(1);
    expect(stale[0]).toContain('stale entry');
  });

  test('english-conversion-comments/AC-13: an AC id that a translation dropped is red, a kept one is green', () => {
    const text = '// Covers part-x/AC-4 and AC-9.\n';
    expect(missingAcIds(text, ['part-x/AC-4', 'AC-9'])).toEqual([]);
    expect(missingAcIds('// Covers AC-4.\n', ['part-x/AC-4'])).toEqual(['part-x/AC-4']);
    expect(missingAcIds('// Covers AC-90.\n', ['AC-9'])).toEqual(['AC-9']);
  });

  test('english-conversion-comments/AC-13: a tag-only JSDoc unit with Dutch in its types and names passes (D10)', () => {
    const sentence = dutchSentence().replaceAll("'", ' ');
    const text = `/**\n * @typedef {{ note: '${sentence}', nested: { a: import('./x.mjs').Y } }} AcItem\n * @param {Array<{ b: '${sentence}' }>} [stap=1]\n * @template T, U\n * @returns {{ c: '${sentence}' }}\n */\nconst a = 1;\n`;
    const unit = commentUnits(file, text)[0]?.text ?? '';
    expect(dutch(unit, KEYWORDS), 'the raw unit is Dutch, so the stripping is what makes it pass').toBe(true);
    expect(offenders(file, text, [])).toEqual([]);
  });

  test('english-conversion-comments/AC-13: a JSDoc tag with a Dutch description is still reported', () => {
    const sentence = dutchSentence();
    const found = offenders(file, `/**\n * @param {string} pad ${sentence}\n */\nconst a = 1;\n`, []);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain(sentence);
  });

  test('english-conversion-comments/AC-13: Dutch prose before a JSDoc tag is still reported', () => {
    const sentence = dutchSentence();
    const found = offenders(file, `/**\n * ${sentence}\n * @param {{ a: string }} item\n */\nconst a = 1;\n`, []);
    expect(found).toHaveLength(1);
  });

  test('english-conversion-comments/AC-13: the window holds its bounds and excludes templates', () => {
    expect(inWindow('scripts/kit/ac-dekking.mjs')).toBe(true);
    expect(inWindow('scripts/kit/conflictmarkers.mjs')).toBe(true);
    expect(inWindow('scripts/kit/ab.mjs')).toBe(false);
    expect(inWindow('scripts/kit/conflictmarkers.mjs.bak')).toBe(false);
    expect(inWindow('scripts/kit/templates/basis.mjs')).toBe(false);
  });
});
