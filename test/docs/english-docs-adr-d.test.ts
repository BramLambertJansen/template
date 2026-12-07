// Guard for deel D of the spec english-conversion-docs (AC-5, decisions D7, D11, D15, D16): the 28 ADRs 0064 to 0092
// (0066 does not exist), translated to English as a revision of the Dutch base commit 1b1df40.
//
// Per ADR the head must hold: (a) an English ADR status word on the `Status:` line, (b) exactly one translation
// revision line, (c) every revision line of the base with its text byte for byte behind the English label, (d) no line
// that starts with the Dutch label, (e) the title shape `# NNNN — `, (f) a verbatim file, (g) the English section
// headings at the base levels, none Dutch by the detector, (h) the English ADR header word (the frozen glossary terms)
// where the base had one. The base fixture test/scripts/fixtures/english-conversion/docs/deel-d/base.json holds, per
// ADR at the base, the title, status line, the sha256 of the text after the label of each revision line (not the text),
// header words and headings. The red cases run the same check
// on a text rebuilt from that fixture (the Dutch base) and on synthetic breaks of a green text. No Dutch prose is quoted
// here: Dutch words come from the fixture and from the bilingual word table (see english-docs-ui.test.ts).
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { isDutch, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { conceptOf } from '../../rails/hooks/lib/bilingual.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const ADR_DIR = 'docs/template/adr';
const BASE_FIXTURE = path.join(ROOT, 'test/scripts/fixtures/english-conversion/docs/deel-d/base.json');
const VERBATIM = path.join(ROOT, 'test/scripts/fixtures/english-conversion/rulebook/verbatim');


type Heading = readonly [level: number, text: string];
interface BaseAdr {
  name: string;
  title: string;
  status: string;
  revisionHashes: string[];
  headerWords: string[];
  headings: Heading[];
}
interface BaseFixture {
  headerWords: Record<string, string>;
  adrs: BaseAdr[];
}
interface Concept {
  pairs: readonly (readonly [string, string])[];
}

const dutch = unsafeCast<(text: string, keywords: readonly string[]) => boolean>(isDutch, 'JS module without types');
const keywordsOf = unsafeCast<(root: string) => string[]>(readParserKeywords, 'JS module without types');
const concept = unsafeCast<(name: string) => Concept>(conceptOf, 'JS module without types');
const KEYWORDS: readonly string[] = keywordsOf(ROOT);

const read = (file: string): string => readFileSync(file, 'utf8');
const FIXTURE = unsafeCast<BaseFixture>(JSON.parse(read(BASE_FIXTURE)), 'base.json is { headerWords, adrs }');
const BASES: readonly BaseAdr[] = FIXTURE.adrs;
/**
 * The file list of deel D (D7): every ADR from 0064 to 0092 at the base, in byte order (0066 does not exist). The names
 * are pinned in the fixture, outside this file, because the Dutch file names count as Dutch units (D19).
 */
const NAMES: readonly string[] = BASES.map((base) => base.name);
const [FIRST_NUMBER, LAST_NUMBER] = ['0064', '0092'];
const [DUTCH_LABEL = '', ENGLISH_LABEL = ''] = concept('revisionLabel').pairs[0] ?? [];
const REVISED_RE = /^Revised: \d{4}-\d{2}-\d{2}: translated to English \(ADR 0116, phase 4\); no change in decision$/;
const NEW_LINE = 'Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision';
const STATUS_RE = /^Status: (accepted|proposed|superseded by \d{4}|withdrawn)$/;
const ENGLISH_WORDS = ['Changes', 'Revises', 'Supersedes'];
const STANDARD: readonly string[] = ['Context', 'Decision', 'Alternatives', 'Consequences'];
const WITH_RISK: readonly string[] = ['Context', 'Decision', 'Residual risk, accepted', 'Alternatives', 'Consequences'];

const adrPath = (name: string): string => `${ADR_DIR}/${name}`;
const verbatimPath = (name: string): string => path.join(VERBATIM, `docs__template__adr__${name}.json`);
const numberOf = (name: string): string => name.slice(0, 4);
const expectedHeadings = (name: string): readonly string[] => (name.startsWith('0084-') ? WITH_RISK : STANDARD);
const cutLabel = (line: string): string => line.slice(DUTCH_LABEL.length);
const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
const isTranslation = (line: string): boolean => REVISED_RE.test(line);

/** The old revision lines (English label, not the translation line) of an ADR text, in order. */
const oldRevisions = (lines: readonly string[]): string[] =>
  lines.filter((line) => line.startsWith(ENGLISH_LABEL) && !isTranslation(line));

/** The English status line for a base status line: the English word of the same ADR status concept. */
function englishStatus(base: BaseAdr): string {
  const word = base.status.slice('Status: '.length);
  const english = concept('adrStatus').pairs.find(([from]) => from === word)?.[1];
  return `Status: ${english ?? '?'}`;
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

/** The lines before the first level-2 heading: the ADR header. */
function headerOf(lines: readonly string[]): string[] {
  const end = lines.findIndex((line) => line.startsWith('## '));
  return lines.slice(0, end < 0 ? lines.length : end);
}

const leadWords = (header: readonly string[], words: readonly string[]): string[] =>
  header.flatMap((line) => words.filter((word) => new RegExp(`^${word}\\b`).test(line)));

function statusProblems(base: BaseAdr, lines: readonly string[]): string[] {
  const status = lines.find((line) => line.startsWith('Status:')) ?? '';
  const found = STATUS_RE.test(status) ? [] : [`status is not an English ADR status: ${status}`];
  return status === englishStatus(base) ? found : [...found, `status differs from ${englishStatus(base)}: ${status}`];
}

function revisionProblems(base: BaseAdr, lines: readonly string[]): string[] {
  const translated = lines.filter(isTranslation).length;
  const found = translated === 1 ? [] : [`${String(translated)} translation revision lines, expected 1`];
  const kept = new Set(
    lines.filter((line) => line.startsWith(ENGLISH_LABEL)).map((line) => sha(line.slice(ENGLISH_LABEL.length))),
  );
  for (const hash of base.revisionHashes) {
    if (!kept.has(hash)) found.push(`base revision line not kept behind the English label: sha256 ${hash}`);
  }
  for (const line of lines.filter((line) => line.startsWith(DUTCH_LABEL))) found.push(`Dutch label left: ${line}`);
  return found;
}

function titleProblems(base: BaseAdr, lines: readonly string[]): string[] {
  const prefix = `# ${numberOf(base.name)} — `;
  const title = lines[0] ?? '';
  return title.startsWith(prefix) && title.length > prefix.length ? [] : [`title does not keep ${prefix}: ${title}`];
}

function headingProblems(base: BaseAdr, text: string): string[] {
  const actual = headingsOf(text);
  const levels = (list: readonly Heading[]): string => list.map(([level]) => level).join(',');
  const found = levels(actual) === levels(base.headings) ? [] : [`heading levels differ: ${levels(actual)}`];
  const sections = actual.filter(([level]) => level === 2).map(([, title]) => title);
  if (JSON.stringify(sections) !== JSON.stringify(expectedHeadings(base.name))) {
    found.push(`section headings differ: ${JSON.stringify(sections)}`);
  }
  for (const title of sections) if (dutch(title, KEYWORDS)) found.push(`Dutch heading: ${title}`);
  return found;
}

function headerWordProblems(base: BaseAdr, lines: readonly string[]): string[] {
  const header = headerOf(lines);
  const expected = base.headerWords.map((word) => FIXTURE.headerWords[word] ?? '?');
  const actual = leadWords(header, ENGLISH_WORDS);
  const found = JSON.stringify(actual) === JSON.stringify(expected) ? [] : [`header words ${actual.join('+')} differ from ${expected.join('+')}`];
  for (const word of leadWords(header, Object.keys(FIXTURE.headerWords))) found.push(`Dutch header word left: ${word}`);
  return found;
}

/** All problems of an ADR text against its base; empty when AC-5 holds for it (file existence is checked apart). */
function problems(base: BaseAdr, text: string): string[] {
  const lines = text.split('\n');
  return [
    ...statusProblems(base, lines),
    ...revisionProblems(base, lines),
    ...titleProblems(base, lines),
    ...headingProblems(base, text),
    ...headerWordProblems(base, lines),
  ];
}

/** The head's own old revision lines of an ADR, read from its file. */
const headRevisions = (name: string): string[] => oldRevisions(read(path.join(ROOT, adrPath(name))).split('\n'));

/** The Dutch base revision lines: the head's old revision lines relabelled with the Dutch label. */
const baseRevisions = (name: string): string[] =>
  headRevisions(name).map((line) => `${DUTCH_LABEL}${line.slice(ENGLISH_LABEL.length)}`);

/** The head of an ADR as the base is reconstructed (the Dutch base): same checks, nothing translated. */
function baseText(base: BaseAdr): string {
  const revisions = baseRevisions(base.name);
  const words = base.headerWords.map((word) => `${word} [0001](0001.md) point 1.`);
  const sections = base.headings.filter(([level]) => level === 2).flatMap(([, title]) => [`## ${title}`, '', 'Text.', '']);
  return [base.title, '', base.status, ...revisions, '', ...words, '', ...sections].join('\n');
}

/** A green text: the base with the English status, labels, one translation line, header words and headings. */
function greenText(base: BaseAdr): string {
  const words = base.headerWords.map((word) => `${FIXTURE.headerWords[word] ?? '?'} [0001](0001.md) point 1.`);
  const sections = expectedHeadings(base.name).flatMap((title) => [`## ${title}`, '', 'Text.', '']);
  const revisions = headRevisions(base.name);
  const title = `# ${numberOf(base.name)} — English title`;
  return [title, '', englishStatus(base), ...revisions, NEW_LINE, '', ...words, '', ...sections].join('\n');
}

const listed = (file: string): unknown => unsafeCast<{ units?: unknown }>(JSON.parse(read(file)), 'a JSON object').units;

/** The base entry of a pinned name; a missing entry fails the test that asks for it. */
function baseOf(name: string): BaseAdr {
  const found = BASES.find((base) => base.name === name);
  expect(found, `${name} is in the base fixture`).toBeDefined();
  return unsafeCast<BaseAdr>(found, 'checked above');
}
const FIRST = baseOf(NAMES[0] ?? '');

describe('english-conversion-docs/AC-5 (D7): the file list and the base fixture', () => {
  test('english-conversion-docs/AC-5: the pinned list holds the 28 ADRs 0064 to 0092 without 0066, in byte order', () => {
    expect(NAMES).toHaveLength(28);
    expect([...NAMES].sort()).toEqual([...NAMES]);
    expect(NAMES.map(numberOf)).not.toContain('0066');
    expect(NAMES.map(numberOf).at(0)).toBe(FIRST_NUMBER);
    expect(NAMES.map(numberOf).at(-1)).toBe(LAST_NUMBER);
    const inRange = (name: string): boolean =>
      name.endsWith('.md') && numberOf(name) >= FIRST_NUMBER && numberOf(name) <= LAST_NUMBER;
    expect(readdirSync(path.join(ROOT, ADR_DIR)).filter(inRange).sort()).toEqual([...NAMES]);
  });

  test('english-conversion-docs/AC-5: the base fixture holds exactly the pinned names, each with its base header parts', () => {
    expect(BASES.map((base) => base.name)).toEqual([...NAMES]);
    for (const base of BASES) {
      expect(base.status, base.name).toMatch(/^Status: \S+/);
      expect(base.headings.length, base.name).toBe(expectedHeadings(base.name).length + 1);
      expect(base.headings[0]?.[0], base.name).toBe(1);
    }
    expect(BASES.filter((base) => base.revisionHashes.length === 0).map((base) => numberOf(base.name))).toEqual([
      '0075',
      '0092',
    ]);
  });

  test('english-conversion-docs/AC-5: every base status word has an English pair', () => {
    for (const base of BASES) expect(englishStatus(base), base.name).toMatch(STATUS_RE);
  });
});

describe('english-conversion-docs/AC-5 (D11): each listed ADR at the head', () => {
  test.each(NAMES)('english-conversion-docs/AC-5: %s holds the English status, headings, header words and revision lines', (name) => {
    expect(problems(baseOf(name), read(path.join(ROOT, adrPath(name))))).toEqual([]);
  });

  test.each(NAMES)('english-conversion-docs/AC-5: %s has its verbatim file', (name) => {
    expect(existsSync(verbatimPath(name)), `${name}: verbatim file missing`).toBe(true);
    expect(Array.isArray(listed(verbatimPath(name))), `${name}: holds { "units": string[] }`).toBe(true);
  });

  test.each(NAMES)('english-conversion-docs/AC-5: %s has no line that starts with the Dutch revision label', (name) => {
    const lines = read(path.join(ROOT, adrPath(name))).split('\n');
    expect(lines.filter((line) => line.startsWith(DUTCH_LABEL))).toEqual([]);
  });
});

describe('english-conversion-docs/AC-5: red on the Dutch base of each listed ADR', () => {
  test.each(NAMES)('english-conversion-docs/AC-5: the base of %s is red on status, revisions and headings', (name) => {
    const base = baseOf(name);
    const found = problems(base, baseText(base)).join('\n');
    expect(baseRevisions(name).map((line) => sha(cutLabel(line)))).toEqual(base.revisionHashes);
    expect(found).toContain('status is not an English ADR status');
    expect(found).toContain('translation revision lines, expected 1');
    expect(found).toContain('section headings differ');
    if (base.revisionHashes.length > 0) expect(found).toContain('Dutch label left');
    if (base.headerWords.length > 0) expect(found).toContain('Dutch header word left');
  });

  test.each(NAMES)('english-conversion-docs/AC-5: a green text rebuilt for %s passes the same check', (name) => {
    const base = baseOf(name);
    expect(problems(base, greenText(base))).toEqual([]);
  });
});

describe('english-conversion-docs/AC-5: synthetic red cases', () => {
  const green = greenText(FIRST);

  test('english-conversion-docs/AC-5: two translation lines are red', () => {
    const found = problems(FIRST, green.replace(NEW_LINE, `${NEW_LINE}\n${NEW_LINE}`));
    expect(found).toEqual(['2 translation revision lines, expected 1']);
  });

  test('english-conversion-docs/AC-5: no translation line is red', () => {
    expect(problems(FIRST, green.replace(`${NEW_LINE}\n`, ''))).toEqual(['0 translation revision lines, expected 1']);
  });

  test('english-conversion-docs/AC-5: a translation line with another phrase is red', () => {
    const found = problems(FIRST, green.replace('phase 4', 'phase 5'));
    expect(found).toEqual(['0 translation revision lines, expected 1']);
  });

  test('english-conversion-docs/AC-5: a changed byte in an old revision line is red', () => {
    const old = headRevisions(FIRST.name)[0] ?? '';
    const found = problems(FIRST, green.replace(old, old.replace('2026', '2025')));
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('base revision line not kept');
  });

  test('english-conversion-docs/AC-5: a leftover line with the Dutch label is red', () => {
    const found = problems(FIRST, `${green}\n${DUTCH_LABEL} 2026-01-01: left over`);
    expect(found).toEqual([`Dutch label left: ${DUTCH_LABEL} 2026-01-01: left over`]);
  });

  test('english-conversion-docs/AC-5: a Dutch status is red', () => {
    const found = problems(FIRST, green.replace(englishStatus(FIRST), FIRST.status));
    expect(found).toHaveLength(2);
    expect(found[0]).toContain('status is not an English ADR status');
  });

  test('english-conversion-docs/AC-5: an unknown English status word is red', () => {
    const found = problems(FIRST, green.replace(englishStatus(FIRST), 'Status: done'));
    expect(found.join('\n')).toContain('status is not an English ADR status');
  });

  test('english-conversion-docs/AC-5: a title without the number prefix is red', () => {
    const found = problems(FIRST, green.replace(/^# \d{4} — /, '# '));
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('title does not keep');
  });

  test('english-conversion-docs/AC-5: a Dutch section heading is red', () => {
    const dutchTitle = FIRST.headings[1]?.[1] ?? '';
    const found = problems(FIRST, green.replace('## Decision', `## ${dutchTitle}`));
    expect(found.join('\n')).toContain('section headings differ');
  });

  test('english-conversion-docs/AC-5: a changed heading level is red', () => {
    const found = problems(FIRST, green.replace('## Decision', '### Decision'));
    expect(found.join('\n')).toContain('heading levels differ');
  });

  test('english-conversion-docs/AC-5: a heading in a code fence is not a heading', () => {
    expect(headingsOf('```\n## Not a heading\n```\n\n## A heading\n')).toEqual([[2, 'A heading']]);
  });

  test('english-conversion-docs/AC-5: a Dutch header word left behind is red', () => {
    const [dutchWord = ''] = FIRST.headerWords;
    const english = FIXTURE.headerWords[dutchWord] ?? '?';
    const found = problems(FIRST, green.replace(`${english} [`, `${dutchWord} [`));
    expect(found.join('\n')).toContain('Dutch header word left');
  });

  test('english-conversion-docs/AC-5: a missing English header word is red', () => {
    const english = FIXTURE.headerWords[FIRST.headerWords[0] ?? ''] ?? '?';
    const found = problems(FIRST, green.replace(`${english} [0001](0001.md) point 1.\n`, ''));
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('header words');
  });

  test('english-conversion-docs/AC-5: the detector flags a Dutch heading and passes an English one', () => {
    const sentence = FIRST.title.slice(`# ${numberOf(FIRST.name)} — `.length);
    expect(dutch(sentence, KEYWORDS), 'the base title is Dutch').toBe(true);
    expect(dutch('Residual risk, accepted', KEYWORDS)).toBe(false);
  });
});
