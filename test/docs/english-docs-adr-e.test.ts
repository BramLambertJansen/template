// Table-driven guard for the ADR head of part E of the English conversion (spec english-conversion-docs, AC-4, AC-6, D7,
// D9, D11, D16).
//
// The fixed list of 24 ADRs (D7, from 0093 to 0116) is held to six things on its head:
//   a. the ADR has its verbatim file (shape `{ "units": string[] }`),
//   b. line 1 starts with `# NNNN — ` (the number prefix of the file),
//   c. the status line holds an English status word (`accepted`, `proposed`, `withdrawn`, `superseded by NNNN`),
//   d. exactly one translation revision line, except the ADR that was English from the start (zero),
//   e. every base revision text is still a full `Revised: <text>` line, byte for byte and in the base order, and the
//      translation line comes after all of them,
//   f. no line starts with the old label.
// The base data (title, status line and revision texts at the part's base) lives in the fixture, which is an exception
// of the language check. The red cases rebuild the Dutch base head from it, so no Dutch prose is quoted here.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const ADR_DIR = path.join(ROOT, 'docs/template/adr');
const FIXTURES = path.join(ROOT, 'test/scripts/fixtures/english-conversion');
const VERBATIM = path.join(FIXTURES, 'rulebook/verbatim');

interface Base {
  file: string;
  title: string;
  status: string;
  revisions: string[];
}
interface Fixture {
  alreadyEnglish: string[];
  // ADDED (spec schaduwmodus-weg): an ADR of the list deleted after the base, with its reason.
  removed?: { file: string; reason: string }[];
  adrs: Base[];
}

const read = (file: string): string => readFileSync(file, 'utf8');
const FIXTURE = unsafeCast<Fixture>(
  JSON.parse(read(path.join(FIXTURES, 'docs/deel-e/fixture.json'))),
  'fixture is written for this test',
);
const BASES: readonly Base[] = FIXTURE.adrs;
// CHANGED (spec schaduwmodus-weg): the head checks run over the list without the removed ADRs.
const REMOVED = FIXTURE.removed ?? [];
const FILES: readonly string[] = BASES.map((base) => base.file).filter(
  (file) => !REMOVED.some((entry) => entry.file === file),
);
const ALREADY_ENGLISH: readonly string[] = FIXTURE.alreadyEnglish;

const TRANSLATED_TEXT = '2026-12-07: translated to English (ADR 0116, phase 4); no change in decision';
const TRANSLATED_LINE = `Revised: ${TRANSLATED_TEXT}`;
const TRANSLATED_PATTERN = /^Revised: \d{4}-\d{2}-\d{2}: translated to English \(ADR 0116, phase 4\); no change in decision$/;
const STATUS_PATTERN = /^Status: (accepted|proposed|withdrawn|superseded by \d{4})(?=$|[\s.,;:([])/;
const ENGLISH_STATUS = 'Status: accepted';

const numberOf = (file: string): string => file.slice(0, 4);
const verbatimPath = (file: string): string => path.join(VERBATIM, `docs__template__adr__${file}.json`);
const baseOf = (file: string): Base => {
  const found = BASES.find((base) => base.file === file);
  expect(found, `${file}: not in the fixture`).toBeDefined();
  return unsafeCast<Base>(found, 'checked above');
};
const translatedCount = (lines: readonly string[]): number => lines.filter((line) => TRANSLATED_PATTERN.test(line)).length;

/** The reasons the verbatim file of an ADR is missing or malformed; empty when it is fine. */
function verbatimProblems(file: string): string[] {
  const target = verbatimPath(file);
  if (!existsSync(target)) return [`${file}: verbatim file missing`];
  const parsed = unsafeCast<{ units?: unknown }>(JSON.parse(read(target)), 'verbatim file is a JSON object');
  const valid = Array.isArray(parsed.units) && parsed.units.every((unit) => typeof unit === 'string');
  return valid ? [] : [`${file}: verbatim file does not hold { "units": string[] }`];
}

const titleProblems = (file: string, lines: readonly string[]): string[] =>
  (lines[0] ?? '').startsWith(`# ${numberOf(file)} — `) ? [] : [`${file}: line 1 does not start with "# ${numberOf(file)} — "`];

function statusProblems(file: string, lines: readonly string[]): string[] {
  const statuses = lines.filter((line) => line.startsWith('Status: '));
  if (statuses.length !== 1) return [`${file}: ${String(statuses.length)} status lines`];
  const status = statuses[0] ?? '';
  return STATUS_PATTERN.test(status) ? [] : [`${file}: status is not English: ${status}`];
}

function translatedProblems(file: string, lines: readonly string[]): string[] {
  const expected = ALREADY_ENGLISH.includes(file) ? 0 : 1;
  const found = translatedCount(lines);
  return found === expected ? [] : [`${file}: ${String(found)} translation revision lines, expected ${String(expected)}`];
}

/** Every base revision is a full `Revised:` line in the base order, and the translation line follows them all. */
function revisionProblems(file: string, lines: readonly string[]): string[] {
  const problems: string[] = [];
  let previous = -1;
  for (const text of baseOf(file).revisions) {
    const index = lines.indexOf(`Revised: ${text}`, previous + 1);
    if (index < 0) problems.push(`${file}: base revision missing or out of order: ${text}`);
    else previous = index;
  }
  const translated = lines.findIndex((line) => TRANSLATED_PATTERN.test(line));
  if (translated >= 0 && translated < previous) problems.push(`${file}: translation line above a base revision line`);
  return problems;
}

const labelProblems = (file: string, lines: readonly string[]): string[] =>
  lines.some((line) => line.startsWith('Herzien:')) ? [`${file}: a line still starts with the old label`] : [];

const linesOf = (file: string): string[] => read(path.join(ADR_DIR, file)).split('\n');

/** The Dutch base head of an ADR, rebuilt from the fixture. */
function dutchHead(file: string): string[] {
  const base = baseOf(file);
  return [base.title, '', base.status, '', ...base.revisions.map((text) => `Herzien: ${text}`)];
}

/** The English head of an ADR as the translation should leave it, rebuilt from the fixture. */
function englishHead(file: string): string[] {
  const base = baseOf(file);
  const old = base.revisions.map((text) => `Revised: ${text}`);
  const translated = ALREADY_ENGLISH.includes(file) ? [] : [TRANSLATED_LINE];
  return [base.title, '', ENGLISH_STATUS, '', ...old, ...translated];
}

/** All head problems of one ADR, over the five line-based assertions. */
const headProblems = (file: string, lines: readonly string[]): string[] => [
  ...titleProblems(file, lines),
  ...statusProblems(file, lines),
  ...translatedProblems(file, lines),
  ...revisionProblems(file, lines),
  ...labelProblems(file, lines),
];

/** An ADR with a revision line to mutate. */
const WITH_REVISIONS = FILES.find((file) => baseOf(file).revisions.length > 0) ?? '';

describe('english-conversion-docs/AC-6: the ADR heads of part E', () => {
  test('english-conversion-docs/AC-6: the fixed list holds exactly the 24 ADRs of D7, 0093 to 0116', () => {
    // CHANGED (spec schaduwmodus-weg): the 24 base entries stay; a removed one has a reason and is gone at the head.
    const all = BASES.map((base) => base.file);
    expect(all).toHaveLength(24);
    expect(all[0]?.slice(0, 5)).toBe('0093-');
    expect(all[23]).toBe('0116-english-as-repository-language.md');
    expect(ALREADY_ENGLISH).toEqual(['0116-english-as-repository-language.md']);
    expect(REMOVED.map((entry) => entry.file)).toEqual(['0106-schaduwmodus-met-tijdgrens.md']);
    for (const entry of REMOVED) {
      expect(all, entry.file).toContain(entry.file);
      expect(entry.reason.trim(), entry.file).not.toBe('');
      expect(existsSync(path.join(ADR_DIR, entry.file)), `${entry.file} is gone`).toBe(false);
    }
    for (const file of FILES) expect(existsSync(path.join(ADR_DIR, file)), file).toBe(true);
  });

  test.each(FILES)('english-conversion-docs/AC-6: %s has its verbatim file', (file) => {
    expect(verbatimProblems(file)).toEqual([]);
  });

  test.each(FILES)('english-conversion-docs/AC-6: %s starts with "# NNNN — "', (file) => {
    expect(titleProblems(file, linesOf(file))).toEqual([]);
  });

  test.each(FILES)('english-conversion-docs/AC-6: %s has an English status word', (file) => {
    expect(statusProblems(file, linesOf(file))).toEqual([]);
  });

  test.each(FILES)('english-conversion-docs/AC-6: %s has the translation revision line once', (file) => {
    expect(translatedProblems(file, linesOf(file))).toEqual([]);
  });

  test.each(FILES)('english-conversion-docs/AC-6: %s keeps its base revisions above the translation line', (file) => {
    expect(revisionProblems(file, linesOf(file))).toEqual([]);
  });

  test.each(FILES)('english-conversion-docs/AC-6: %s has no line with the old label', (file) => {
    expect(labelProblems(file, linesOf(file))).toEqual([]);
  });
});

describe('english-conversion-docs/AC-6: red cases', () => {
  test('english-conversion-docs/AC-6: the English head rebuilt from the fixture is green for every ADR', () => {
    for (const file of FILES) expect(headProblems(file, englishHead(file)), file).toEqual([]);
  });

  test.each(FILES)('english-conversion-docs/AC-6: the Dutch base head of %s fails the status check', (file) => {
    expect(statusProblems(file, dutchHead(file))).toHaveLength(1);
  });

  test.each(FILES)('english-conversion-docs/AC-6: the Dutch base head of %s fails the translation line check', (file) => {
    const problems = translatedProblems(file, dutchHead(file));
    expect(problems).toHaveLength(ALREADY_ENGLISH.includes(file) ? 0 : 1);
  });

  test.each(FILES)('english-conversion-docs/AC-6: the Dutch base head of %s fails the old-label check when it had one', (file) => {
    const hasRevisions = baseOf(file).revisions.length > 0;
    expect(labelProblems(file, dutchHead(file))).toHaveLength(hasRevisions ? 1 : 0);
  });

  test('english-conversion-docs/AC-6: a head with two translation lines fails', () => {
    const file = WITH_REVISIONS;
    expect(translatedProblems(file, [...englishHead(file), TRANSLATED_LINE])).toHaveLength(1);
  });

  test('english-conversion-docs/AC-6: a head with an old revision text changed by one character fails', () => {
    const file = WITH_REVISIONS;
    const lines = englishHead(file);
    const index = lines.findIndex((line) => line.startsWith('Revised: ') && !TRANSLATED_PATTERN.test(line));
    lines[index] = `${(lines[index] ?? '').slice(0, -1)}X`;
    expect(revisionProblems(file, lines)).toHaveLength(1);
  });

  test('english-conversion-docs/AC-6: a head with the translation line above an old revision line fails', () => {
    const file = WITH_REVISIONS;
    const lines = englishHead(file).filter((line) => line !== TRANSLATED_LINE);
    const first = lines.findIndex((line) => line.startsWith('Revised: '));
    lines.splice(first, 0, TRANSLATED_LINE);
    expect(revisionProblems(file, lines)).toHaveLength(1);
  });

  test('english-conversion-docs/AC-6: the ADR that was English from the start fails with a translation line added', () => {
    const file = '0116-english-as-repository-language.md';
    expect(translatedProblems(file, [...englishHead(file), TRANSLATED_LINE])).toHaveLength(1);
  });

  test('english-conversion-docs/AC-6: a title without the em dash shape fails', () => {
    const file = FILES[0] ?? '';
    const flat = baseOf(file).title.replace(' — ', ' - ');
    expect(titleProblems(file, [flat])).toHaveLength(1);
    expect(titleProblems(file, [`# 9999 — ${baseOf(file).title}`])).toHaveLength(1);
  });

  test('english-conversion-docs/AC-6: the English status words are accepted, a reply without one is not', () => {
    for (const word of ['accepted', 'proposed', 'withdrawn', 'superseded by 0117', 'accepted (see note)']) {
      expect(statusProblems('0093-x.md', [`Status: ${word}`]), word).toEqual([]);
    }
    expect(statusProblems('0093-x.md', ['Status: acceptedly'])).toHaveLength(1);
    expect(statusProblems('0093-x.md', ['Status: superseded by'])).toHaveLength(1);
  });
});
