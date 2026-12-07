// Part test of deel C of the English conversion (spec english-conversion-docs, AC-4): ADRs 0039 to 0063 of
// docs/template/adr/. The base titles, status lines and revision lines are fixed in
// test/scripts/fixtures/english-conversion/docs/deel-c/adrs.json (D7); the verbatim files are the ones the generic
// guard of test/docs/rulebook-english.test.ts reads (D16).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURES = path.join(ROOT, 'test/scripts/fixtures/english-conversion');
const VERBATIM = path.join(FIXTURES, 'rulebook/verbatim');
const ADR_DIR = 'docs/template/adr';
const AC = 'english-conversion-docs/AC-4';

interface BaseEntry {
  file: string;
  title: string;
  status: string;
  revisions: string[];
}

// The Dutch base text lives in a fixture under the language-check exception of test/scripts/fixtures/english-conversion/.
const ENTRIES = unsafeCast<BaseEntry[]>(
  JSON.parse(readFileSync(path.join(FIXTURES, 'docs/deel-c/adrs.json'), 'utf8')),
  'fixture is a JSON array of this shape',
);

// The file list of deel C (D7), fixed at the part's base: ADRs 0039 to 0063 of docs/template/adr/ in byte order. The
// Dutch file names live in the fixture, so this test file holds no Dutch unit (D19).
const FILES: readonly string[] = ENTRIES.map((entry) => entry.file);

const STATUS = /^Status: (accepted|proposed|withdrawn|superseded by \d{4})$/;
const TRANSLATED = /^Revised: \d{4}-\d{2}-\d{2}: translated to English \(ADR 0116, phase 4\); no change in decision$/;

const verbatimFile = (name: string): string => path.join(VERBATIM, `${`${ADR_DIR}/${name}`.replaceAll('/', '__')}.json`);

/** The problems of one ADR text against its base entry; empty means it satisfies AC-4 (the verbatim file is checked apart). */
function problems(name: string, text: string, entry: BaseEntry): string[] {
  const lines = text.split('\n');
  const found: string[] = [];
  if (!(lines[0] ?? '').startsWith(`# ${name.slice(0, 4)} — `)) found.push('title: first line is not `# NNNN — `');
  const status = lines.filter((line) => line.startsWith('Status: '));
  if (status.length !== 1 || !STATUS.test(status[0] ?? '')) found.push('status: not exactly one English status line');
  if (lines.filter((line) => TRANSLATED.test(line)).length !== 1) found.push('translated: not exactly one translated line');
  for (const revision of entry.revisions) {
    if (!lines.includes(`Revised: ${revision}`)) found.push(`revision: missing line Revised: ${revision.slice(0, 40)}`);
  }
  if (lines.some((line) => line.startsWith('Herzien:'))) found.push('label: a line still starts with the Dutch label');
  return found;
}

const adrText = (name: string): string => readFileSync(path.join(ROOT, ADR_DIR, name), 'utf8');

describe(`${AC}: the fixture`, () => {
  test(`${AC}: the fixture names exactly the 24 files from 0039 to 0063, in byte order`, () => {
    expect(FILES).toHaveLength(24);
    expect(FILES[0]?.startsWith('0039-')).toBe(true);
    expect(FILES.at(-1)?.startsWith('0063-')).toBe(true);
    expect(FILES.some((name) => name.startsWith('0055-'))).toBe(false);
    expect(FILES.every((name) => name.endsWith('.md'))).toBe(true);
    expect(FILES.every((name, index) => index === 0 || (FILES[index - 1] ?? '') < name)).toBe(true);
  });
});

describe(`${AC}: the listed ADRs at the head`, () => {
  test.each(FILES)(`${AC}: %s exists`, (name) => {
    expect(existsSync(path.join(ROOT, ADR_DIR, name))).toBe(true);
  });

  test.each(FILES)(`${AC}: %s has the English status, the translated line, the kept revisions and a Revised label`, (name) => {
    const entry = ENTRIES.find((candidate) => candidate.file === name);
    expect(entry, name).toBeDefined();
    if (entry === undefined) return;
    expect(problems(name, adrText(name), entry)).toEqual([]);
  });

  test.each(FILES)(`${AC}: %s has its verbatim file`, (name) => {
    expect(existsSync(verbatimFile(name)), verbatimFile(name)).toBe(true);
  });
});

describe(`${AC}: the test is red on the Dutch base of each listed ADR`, () => {
  const base = (entry: BaseEntry): string =>
    `${entry.title}\n\n${entry.status}\n\n${entry.revisions.map((revision) => `Herzien: ${revision}`).join('\n')}\n`;

  test.each(FILES)(`${AC}: %s fails on its base header`, (name) => {
    const entry = ENTRIES.find((candidate) => candidate.file === name);
    expect(entry, name).toBeDefined();
    if (entry === undefined) return;
    const found = problems(name, base(entry), entry);
    expect(found.length).toBeGreaterThan(0);
    expect(found.some((problem) => problem.startsWith('status:'))).toBe(true);
    expect(found.some((problem) => problem.startsWith('translated:'))).toBe(true);
  });

  test(`${AC}: an English header that satisfies every assertion yields no problem`, () => {
    const entry: BaseEntry = { file: '0041-x.md', title: '# 0041 — Title', status: 'Status: accepted', revisions: ['2026-01-01: kept'] };
    const text = [
      entry.title,
      '',
      'Status: accepted',
      '',
      'Revised: 2026-01-01: kept',
      'Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision',
      '',
    ].join('\n');
    expect(problems('0041-x.md', text, entry)).toEqual([]);
  });
});
