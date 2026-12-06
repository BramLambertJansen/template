// Table-driven guard for the UI docs of the English conversion (spec english-conversion-docs, AC-18, D13, D15, D16).
//
// The fixed list of 12 sources (D7) is held to four things:
//   a. each source has its verbatim file (source path with `/` as `__` plus `.json`, shape `{ "units": string[] }`),
//   b. its ATX headings (level and text, in order) equal the pinned list below (D16: the English headings of the
//      translation, the levels of the base),
//   c. no heading is Dutch by the detector,
//   d. a verbatim file lists only UI strings and quoted names: with each double-quoted segment and code span blanked, no
//      listed unit is Dutch, and each listed unit holds at least one such segment.
// The red cases are built from the expected headings and from a Dutch sentence read from an existing fixture, so no Dutch
// prose is quoted here (it would raise `pnpm check:language` for test/docs; see rulebook-english.test.ts, AC-19).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { extractUnits } from '../../scripts/kit/check-language.mjs';
import { isDutch, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURES = path.join(ROOT, 'test/scripts/fixtures/english-conversion/rulebook');
const VERBATIM = path.join(FIXTURES, 'verbatim');

interface Unit {
  kind: string;
  text: string;
  line: number;
}
const units = unsafeCast<(file: string, text: string) => Unit[]>(extractUnits, 'JS module without types');
const dutch = unsafeCast<(text: string, keywords: readonly string[]) => boolean>(isDutch, 'JS module without types');
const keywordsOf = unsafeCast<(root: string) => string[]>(readParserKeywords, 'JS module without types');
const KEYWORDS: readonly string[] = keywordsOf(ROOT);

type Heading = readonly [level: number, text: string];

/** Expected headings per source: the level of the base and the English text of the translation. */
const EXPECTED: Readonly<Record<string, readonly Heading[]>> = {
  'docs/design-system-catalogue.md': [
    [1, 'Using the UI catalogue'],
    [2, 'Example states'],
    [2, 'Extending and checking'],
  ],
  'docs/offline-en-print.md': [
    [1, 'Offline notice and printing'],
    [2, 'Offline notice'],
    [2, 'Printing'],
    [2, 'Acceptance criteria and tests'],
  ],
  'docs/ui-collections.md': [
    [1, 'Collections and searchable select fields'],
    [2, 'Combobox'],
    [2, 'Accordion'],
    [2, 'Lists and metadata'],
    [2, 'Verification per criterion'],
  ],
  'docs/ui-data-display.md': [
    [1, 'Data display and navigation'],
    [2, 'IDs and input'],
    [2, 'DataTable'],
    [2, 'CSV export'],
    [2, 'Tabs'],
    [2, 'Gallery'],
    [2, 'ListToolbar'],
    [2, 'Carousel'],
    [2, 'Acceptance evidence'],
  ],
  'docs/ui-error-reference.md': [
    [1, 'Error reference'],
    [2, 'Where it appears'],
    [2, 'When to use it and when not'],
    [2, 'Acceptance evidence'],
  ],
  'docs/ui-input-utilities.md': [
    [1, 'PasswordInput, Breadcrumbs, CopyButton and DateInput'],
    [2, 'Showing the password at sign-in'],
  ],
  'docs/ui-kit-basics.md': [
    [1, 'Using the UI basics'],
    [2, 'Input fields'],
    [2, 'Status and empty states'],
    [2, 'Busy actions'],
    [2, 'Links'],
    [2, 'Acceptance evidence'],
    [2, 'Typography and layout'],
    [2, 'Theme and tokens'],
    [3, 'Component tokens'],
    [3, 'Rail on the kit'],
    [3, 'App themes'],
  ],
  'docs/ui-kit-correctheid.md': [
    [1, 'One main, errors in a confirmation and a failed next page'],
    [2, 'One main inside a shell'],
    [2, 'Error in a confirmation'],
    [2, 'A next page that fails'],
    [2, 'Default texts'],
  ],
  'docs/ui-relative-time.md': [
    [1, 'Relative time: `format.relative` and `RelativeTime`'],
    [2, 'Usage'],
    [2, 'Limits'],
    [2, 'Tests per criterion'],
  ],
  'docs/ui-stappenformulier.md': [
    [1, 'Step form (Wizard)'],
    [2, 'Contract'],
    [2, 'Guard and completion'],
    [2, 'Acceptance criteria and tests'],
  ],
  'docs/ui-ux-patterns.md': [
    [1, 'Forms, refreshing, detail view and bulk actions'],
    [2, 'Behaviour and reuse'],
    [2, 'Validation'],
  ],
  'docs/ui-weergave-basis.md': [
    [1, 'Avatar, Image and StatTile'],
    [2, 'Avatar'],
    [2, 'Image'],
    [2, 'StatTile'],
    [2, 'Acceptance criteria and tests'],
  ],
};
const SOURCES = Object.keys(EXPECTED);

const read = (file: string): string => readFileSync(file, 'utf8');
const verbatimPath = (source: string): string => path.join(VERBATIM, `${source.replaceAll('/', '__')}.json`);

function listed(verbatimText: string): string[] {
  const parsed = unsafeCast<{ units?: unknown }>(JSON.parse(verbatimText), 'verbatim file is a JSON object');
  expect(Array.isArray(parsed.units), 'a verbatim file holds { "units": string[] }').toBe(true);
  return unsafeCast<string[]>(parsed.units, 'checked above');
}

/** The ATX headings of a Markdown text outside fenced code, in order, as [level, text]. */
function headingsOf(text: string): Heading[] {
  const found: Heading[] = [];
  let fenced = false;
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const match = fenced ? null : /^(#{1,6}) (.*?)\s*#*\s*$/.exec(line);
    if (match) found.push([match[1]?.length ?? 0, match[2] ?? '']);
  }
  return found;
}

/** The Markdown of a heading list, with one line of text under each. */
const render = (headings: readonly Heading[]): string =>
  headings.map(([level, title]) => `${'#'.repeat(level)} ${title}\n\nText.\n`).join('\n');

/** A unit with each double-quoted segment and code span blanked. */
const unquoted = (unit: string): string =>
  unit.replace(/"[^"]*"/g, ' ').replace(/“[^”]*”/g, ' ').replace(/`[^`]*`/g, ' ');
const holdsQuote = (unit: string): boolean => unquoted(unit) !== unit;

/** The reasons a listed unit is not a UI string or quoted name; empty when it is. */
function unitProblems(unit: string): string[] {
  return [
    ...(dutch(unquoted(unit), KEYWORDS) ? [`Dutch outside quotes: ${unit}`] : []),
    ...(holdsQuote(unit) ? [] : [`no quoted segment or code span: ${unit}`]),
  ];
}

/** The path units of a source (a Dutch file name such as `offline-en-print.md`; file names move in phase 8). */
const pathUnits = (source: string, text: string): string[] =>
  units(source, text)
    .filter((unit) => unit.kind === 'path')
    .map((unit) => unit.text);

/** The reasons a source's headings differ from the pinned list; empty when they match. */
function headingProblems(source: string, text: string): string[] {
  const actual = JSON.stringify(headingsOf(text));
  return actual === JSON.stringify(EXPECTED[source]) ? [] : [`${source}: headings differ: ${actual}`];
}

const dutchHeadings = (text: string): string[] =>
  headingsOf(text)
    .map(([, title]) => title)
    .filter((title) => dutch(title, KEYWORDS));

/** A Dutch sentence taken from an existing fixture, so this test file holds none. */
const dutchSentence = (): string => {
  const first = listed(read(path.join(FIXTURES, 'deel-a', 'source.md.json')))[0];
  expect(first, 'the deel-a fixture lists a Dutch unit').toBeTruthy();
  return first ?? '';
};

describe('english-conversion-docs/AC-18: the UI docs against the pinned list', () => {
  test('english-conversion-docs/AC-18: the fixed list holds exactly the 12 sources of D7', () => {
    expect(SOURCES).toHaveLength(12);
    for (const source of SOURCES) expect(existsSync(path.join(ROOT, source)), source).toBe(true);
  });

  test.each(SOURCES)('english-conversion-docs/AC-18: %s has its verbatim file', (source) => {
    expect(existsSync(verbatimPath(source)), `${source}: verbatim file missing`).toBe(true);
    expect(listed(read(verbatimPath(source)))).toBeInstanceOf(Array);
  });

  test.each(SOURCES)('english-conversion-docs/AC-18: %s holds the English headings at the base levels', (source) => {
    expect(headingProblems(source, read(path.join(ROOT, source)))).toEqual([]);
  });

  test.each(SOURCES)('english-conversion-docs/AC-18: %s has no Dutch heading', (source) => {
    expect(dutchHeadings(read(path.join(ROOT, source)))).toEqual([]);
  });

  test.each(SOURCES)('english-conversion-docs/AC-18: %s lists only UI strings and quoted names', (source) => {
    const names = pathUnits(source, read(path.join(ROOT, source)));
    const found = listed(read(verbatimPath(source)))
      .filter((unit) => !names.includes(unit))
      .flatMap(unitProblems);
    expect(found).toEqual([]);
  });

  test('english-conversion-docs/AC-18: every listed unit is a unit the extractor returns for its source', () => {
    for (const source of SOURCES) {
      const texts = units(source, read(path.join(ROOT, source))).map((unit) => unit.text);
      for (const unit of listed(read(verbatimPath(source)))) expect(texts, `${source}: ${unit}`).toContain(unit);
    }
  });
});

describe('english-conversion-docs/AC-18: red cases', () => {
  test('english-conversion-docs/AC-18: a source built from its expected headings is green', () => {
    for (const source of SOURCES) expect(headingProblems(source, render(EXPECTED[source] ?? [])), source).toEqual([]);
  });

  test('english-conversion-docs/AC-18: a source with its first heading replaced by "Renamed" is red', () => {
    for (const source of SOURCES) {
      const renamed = render(EXPECTED[source] ?? []).replace(/^# .*$/m, '# Renamed');
      expect(headingProblems(source, renamed), source).toHaveLength(1);
    }
  });

  test('english-conversion-docs/AC-18: a changed heading level is red', () => {
    const source = 'docs/ui-kit-basics.md';
    const flat = render(EXPECTED[source] ?? []).replace(/^### /gm, '## ');
    expect(headingProblems(source, flat)).toHaveLength(1);
  });

  test('english-conversion-docs/AC-18: a heading in a code fence is not a heading', () => {
    expect(headingsOf('```\n# Not a heading\n```\n\n# A heading\n')).toEqual([[1, 'A heading']]);
  });

  test('english-conversion-docs/AC-18: a Dutch heading is flagged', () => {
    const heading = headingsOf(`# ${dutchSentence()}\n`)[0]?.[1] ?? '';
    expect(dutchHeadings(`# ${heading}\n`)).toEqual([heading]);
  });

  test('english-conversion-docs/AC-18: a listed unit with a Dutch sentence outside its quotes is red', () => {
    const unit = `${dutchSentence()} The button says "Save".`;
    const found = unitProblems(unit);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('Dutch outside quotes');
  });

  test('english-conversion-docs/AC-18: a listed unit with a quoted UI string and English text is green', () => {
    expect(unitProblems('The button says "Save" and the code is `ok`.')).toEqual([]);
    expect(unitProblems('The button says “Save”.')).toEqual([]);
  });

  test('english-conversion-docs/AC-18: the path unit of a source is its own file name, never a prose unit', () => {
    const names = pathUnits('docs/offline-en-print.md', '# Title\n\nThe button says "Save".\n');
    expect(names).toHaveLength(1);
    expect(names).not.toContain('The button says "Save".');
  });

  test('english-conversion-docs/AC-18: a quoted Dutch UI string alone is green, an unquoted English unit is red', () => {
    expect(unitProblems(`"${dutchSentence()}"`)).toEqual([]);
    const found = unitProblems('The button saves the form.');
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('no quoted segment');
  });
});
