// Guard for deel S of the spec english-conversion-docs (AC-20, decision D17): the 15 files of docs/reviews/ and
// docs/roadmap-archief.md stay Dutch history and each gains one English summary block right after its title.
//
// Shape of a converted file: line 1 the title (unchanged), a blank line, `## Summary (English)`, a blank line, 1-15
// content lines of English prose or list, a blank line, then the original file from its line 3 onward byte for byte.
// The fixture test/scripts/fixtures/english-conversion/docs/deel-s/base.json holds, per file at base b5cfa15, the line
// count and the sha256 of the whole content. Removing the inserted block from the head must give back that sha256.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { extractUnits } from '../../scripts/kit/check-language.mjs';
import { isDutch, readParserKeywords } from '../../scripts/kit/language-detector.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const BASE_FIXTURE = path.join(ROOT, 'test/scripts/fixtures/english-conversion/docs/deel-s/base.json');
const HEADING = '## Summary (English)';
const ARCHIVE = 'docs/roadmap-archief.md';

interface Base {
  path: string;
  lines: number;
  sha256: string;
}
interface Unit {
  kind: string;
  text: string;
  line: number;
}
const units = unsafeCast<(file: string, text: string) => Unit[]>(extractUnits, 'JS module without types');
const dutch = unsafeCast<(text: string, keywords: readonly string[]) => boolean>(isDutch, 'JS module without types');
const keywordsOf = unsafeCast<(root: string) => string[]>(readParserKeywords, 'JS module without types');

const read = (file: string): string => readFileSync(file, 'utf8');
const BASES = unsafeCast<Base[]>(JSON.parse(read(BASE_FIXTURE)), 'base.json is an array of { path, lines, sha256 }');
const headLines = (file: string): string[] => read(path.join(ROOT, file)).split('\n');
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const inserted = (base: Base): number => headLines(base.path).length - base.lines;

/** The content lines of the summary block: after the heading and its blank line, before the closing blank line. */
function contentLines(base: Base): string[] {
  return headLines(base.path).slice(4, 2 + inserted(base) - 1);
}

describe('english-conversion-docs/AC-20 (D17): the base fixture', () => {
  test('english-conversion-docs/AC-20: the fixture names the 15 review files and the roadmap archive', () => {
    expect(BASES).toHaveLength(16);
    expect(BASES.map((base) => base.path)).toContain(ARCHIVE);
  });

  test('english-conversion-docs/AC-20: every fixture path exists', () => {
    expect(BASES.filter((base) => !existsSync(path.join(ROOT, base.path))).map((base) => base.path)).toEqual([]);
  });

  test('english-conversion-docs/AC-20: every file of docs/reviews/ is in the fixture', () => {
    const onDisk = readdirSync(path.join(ROOT, 'docs/reviews'))
      .filter((name) => name.endsWith('.md'))
      .map((name) => `docs/reviews/${name}`);
    const named = BASES.map((base) => base.path);
    expect(onDisk.filter((file) => !named.includes(file))).toEqual([]);
  });

  test('english-conversion-docs/AC-20: every file of docs/reviews/ holds the summary heading on line 3', () => {
    const missing = readdirSync(path.join(ROOT, 'docs/reviews'))
      .filter((name) => name.endsWith('.md'))
      .filter((name) => headLines(`docs/reviews/${name}`)[2] !== HEADING);
    expect(missing).toEqual([]);
  });
});

describe('english-conversion-docs/AC-20 (D17): the summary block of each file', () => {
  test.each(BASES.map((base) => base.path))('english-conversion-docs/AC-20: %s: title, blank line, then the summary heading', (file) => {
    const lines = headLines(file);
    expect(lines[0]).toMatch(/^# /);
    expect(lines[1]).toBe('');
    expect(lines[2]).toBe(HEADING);
  });

  test.each(BASES)('english-conversion-docs/AC-20: $path: the Dutch body is byte-equal to base', (base) => {
    const lines = headLines(base.path);
    const count = inserted(base);
    expect(count, 'the block is the heading, a blank line, content and a blank line').toBeGreaterThanOrEqual(4);
    const rebuilt = [lines[0], lines[1], ...lines.slice(2 + count)].join('\n');
    expect(sha256(rebuilt)).toBe(base.sha256);
  });

  test.each(BASES)('english-conversion-docs/AC-20: $path: the block has the heading, 1-15 content lines and blank edges', (base) => {
    const lines = headLines(base.path);
    const count = inserted(base);
    expect(lines[3], 'blank line after the heading').toBe('');
    expect(lines[2 + count - 1], 'blank line closing the block').toBe('');
    const content = contentLines(base).filter((line) => line.trim() !== '');
    expect(content.length).toBeGreaterThanOrEqual(1);
    expect(contentLines(base).length, 'the summary is at most 15 lines, blank lines included').toBeLessThanOrEqual(15);
    expect(content.filter((line) => line.startsWith('#')), 'no sub-headings').toEqual([]);
  });

  test.each(BASES)('english-conversion-docs/AC-20: $path: the summary holds no Dutch unit', (base) => {
    const text = contentLines(base).join('\n');
    const offending = units('x.md', text)
      .filter((unit) => dutch(unit.text, keywordsOf(ROOT)))
      .map((unit) => `${String(unit.line)}: ${unit.text}`);
    expect(offending).toEqual([]);
  });
});

describe('english-conversion-docs/AC-20 (D17): the roadmap archive summary', () => {
  const archive = BASES.find((base) => base.path === ARCHIVE);

  test('english-conversion-docs/AC-20: the summary copies no phase heading or herijking line', () => {
    expect(archive, 'the fixture holds docs/roadmap-archief.md').toBeDefined();
    const block = contentLines(unsafeCast<Base>(archive, 'checked above'));
    expect(block.length, 'the summary block exists').toBeGreaterThan(0);
    expect(block.filter((line) => /^### Fase/.test(line) || line.startsWith('Herijking fase'))).toEqual([]);
    expect(block.filter((line) => line.startsWith('###'))).toEqual([]);
  });
});
